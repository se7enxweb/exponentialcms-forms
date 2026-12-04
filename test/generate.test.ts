import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { generate as codegenGenerate, type SchemaDescription } from '@exponentialcms/codegen';
import { DEFAULT_SCHEMA, createMockServer } from '@exponentialcms/mock';
import { validateForm, type FormValues } from '../src/index.js';
import { BASIC_DESCRIPTION_QUERY, FORMS_DESCRIPTION_QUERY, descriptionFromJson, fetchFormsDescription, generateForms, runCli } from '../src/generate.js';
import { DESCRIPTION, SIGNUP, SIGNUP_VALID, STOCK_DESCRIPTION } from './fixtures.js';
import { READ_KEY, SKIP_WITHOUT_PIECE } from './helpers.js';

const ROOT = process.cwd();
const OUT = join(ROOT, 'build-test', 'generated');

/** Type-checks files strictly (the package's own compiler options), with @exponentialcms/forms mapped to its source. */
function typeCheck(files: string[]): string[] {
  const program = ts.createProgram(files, {
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    types: [],
    baseUrl: ROOT,
    paths: { '@exponentialcms/forms': ['src/index.ts'] },
  });
  return ts.getPreEmitDiagnostics(program).map((d) => `${d.file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
}

/** Writes generated TypeScript as JavaScript next to the compiled tests and imports it. */
async function load(name: string, source: string): Promise<Record<string, unknown>> {
  await mkdir(OUT, { recursive: true });
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  const file = join(OUT, `${name}.mjs`);
  await writeFile(file, js.replace(/from "\.\/forms\.js"/g, 'from "./forms.mjs"'));
  return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
}

test('generateForms: definitions, value types, Zod and Valibot schemas that type-check strictly', async () => {
  const { files, forms, warnings } = generateForms(DESCRIPTION);
  assert.deepEqual(Object.keys(files), ['forms.ts', 'forms.zod.ts', 'forms.valibot.ts']);
  assert.deepEqual(forms.map((f) => f.classIdentifier), ['event_signup']);
  assert.equal(warnings.length, 1);
  assert.match(files['forms.ts'] ?? '', /^\/\/ Forms of https:\/\/www\.example\.com\/api\/graphql \(schema abc123\)/);
  assert.match(files['forms.ts'] ?? '', /export const eventSignupForm = \{/);
  assert.match(files['forms.ts'] ?? '', /export type EventSignupValues = \{/);
  assert.match(files['forms.ts'] ?? '', /"seats": number \| null;/);
  assert.match(files['forms.zod.ts'] ?? '', /export const eventSignupSchema = z\.object\(\{/);
  assert.match(files['forms.valibot.ts'] ?? '', /export const eventSignupSchema = v\.object\(\{/);
  const dir = join(ROOT, 'build-test', 'generated-ts');
  await mkdir(dir, { recursive: true });
  const usage = `import { eventSignupForm, FORMS, type EventSignupValues, type FormValuesByClass } from './forms.js';
import { eventSignupSchema as zodSchema, type EventSignupInput as ZodInput } from './forms.zod.js';
import { eventSignupSchema as valibotSchema, type EventSignupInput as ValibotInput } from './forms.valibot.js';
import { validateForm, type FormDefinition } from '@exponentialcms/forms';
const definition: FormDefinition = FORMS.event_signup;
const values: EventSignupValues = { full_name: '', email: '', notes: '', seats: null, age: null, consent: false, newsletter: false, session: [], topics: [], day: '', arrival: '', leaving: '', country: [], answer: '' };
const same: FormValuesByClass['event_signup'] = values;
const fromZod: ZodInput = values;
const fromValibot: ValibotInput = values;
const back: EventSignupValues = fromZod;
export const checked = [validateForm(eventSignupForm, values), definition, same, fromValibot, back, zodSchema, valibotSchema];
`;
  for (const [name, source] of Object.entries(files)) await writeFile(join(dir, name), source);
  await writeFile(join(dir, 'usage.ts'), usage);
  assert.deepEqual(typeCheck([join(dir, 'usage.ts')]), []);
});

test('generated schemas agree with validateForm on valid and invalid values (Zod and Valibot run)', async () => {
  const { files } = generateForms(DESCRIPTION, { formsModule: '../src/index.js' });
  const zod = await load('forms.zod', files['forms.zod.ts'] ?? '');
  const valibot = await import('valibot');
  const vmod = await load('forms.valibot', files['forms.valibot.ts'] ?? '');
  const forms = await load('forms', files['forms.ts'] ?? '');
  assert.deepEqual(forms['eventSignupForm'], SIGNUP);
  const zodSchema = zod['eventSignupSchema'] as { safeParse(v: unknown): { success: boolean; error?: { issues: { path: (string | number)[]; message: string }[] } } };
  const valibotSchema = vmod['eventSignupSchema'] as Parameters<typeof valibot.safeParse>[0];
  const cases: [string, FormValues][] = [
    ['valid', SIGNUP_VALID],
    ['empty', { full_name: ' ', email: '', notes: '', seats: null, age: null, consent: false, newsletter: false, session: [], topics: [], day: '', arrival: '', leaving: '', country: [], answer: '' }],
    ['limits', { ...SIGNUP_VALID, full_name: 'x'.repeat(21), seats: 5, age: 17, session: [0, 1], topics: [9], country: ['de'], day: '2026-02-30', arrival: '25:00', email: 'a@b' }],
    ['more', { ...SIGNUP_VALID, seats: 1.5, leaving: '2026-01-01', country: ['DE', 'FR'] }],
  ];
  for (const [name, values] of cases) {
    const expected = Object.keys(validateForm(SIGNUP, values)).sort();
    const z = zodSchema.safeParse(values);
    const zodFields = [...new Set((z.error?.issues ?? []).map((i) => String(i.path[0])))].sort();
    assert.deepEqual(zodFields, expected, `zod, ${name}`);
    const vr = valibot.safeParse(valibotSchema, values);
    const valibotFields = [...new Set((vr.issues ?? []).map((i) => String(i.path?.[0]?.key)))].sort();
    assert.deepEqual(valibotFields, expected, `valibot, ${name}`);
    assert.equal(z.success, expected.length === 0);
  }
  const tooLong = zodSchema.safeParse({ ...SIGNUP_VALID, full_name: 'x'.repeat(21) });
  assert.equal(tooLong.error?.issues[0]?.message, 'The input text is too long. The maximum number of characters allowed is 20.');
});

test('generateForms: stock collectors, names, switched-off files, an empty description, comments that cannot break out', () => {
  const stock = generateForms(STOCK_DESCRIPTION, { zod: false, valibot: false, formsModule: '@acme/forms', banner: 'Forms */ alert(1) /*' });
  assert.deepEqual(Object.keys(stock.files), ['forms.ts']);
  assert.match(stock.files['forms.ts'] ?? '', /import type \{ FormDefinition \} from "@acme\/forms";/);
  assert.doesNotMatch(stock.files['forms.ts'] ?? '', /\*\/ alert/);
  const odd = generateForms({ classes: [
    { identifier: '2fa-form', fields: [{ identifier: 'code', datatype: 'ezstring', informationCollector: true }] },
    { identifier: 'two_fa_form', fields: [{ identifier: 'x', datatype: 'ezstring', informationCollector: true }] },
    { identifier: 'two-fa-form', fields: [{ identifier: 'y', datatype: 'ezstring', informationCollector: true }] },
  ] });
  assert.match(odd.files['forms.ts'] ?? '', /export const _2faFormForm =/);
  assert.match(odd.files['forms.ts'] ?? '', /export const twoFaFormForm =/);
  assert.match(odd.files['forms.ts'] ?? '', /export const twoFaForm2Form =/);
  assert.match(odd.files['forms.ts'] ?? '', /export type _2faFormValues = /);
  const none = generateForms({ classes: [] });
  assert.deepEqual(none.forms, []);
  assert.match(none.warnings.join('\n'), /no class collects information/);
});

test('codegen fits: its SchemaDescription goes into generateForms as it is', () => {
  const description: SchemaDescription = {
    classes: [{ identifier: 'feedback_form', typeName: 'feedback_form', name: 'Feedback form', description: '', container: false, fields: [
      { identifier: 'sender_name', fieldName: 'sender_name', datatype: 'ezstring', required: true },
      { identifier: 'email', fieldName: 'email', datatype: 'ezemail', required: true },
    ] }],
  };
  const { forms } = generateForms(description, { collectors: { feedback_form: ['sender_name', 'email'] } });
  assert.deepEqual(forms[0]?.fields.map((f) => f.kind), ['text', 'email']);
  assert.equal(typeof codegenGenerate, 'function');
});

test('descriptionFromJson: contentClasses (also in data), the summary of exp:graphql:schema, a codegen description', () => {
  assert.equal(descriptionFromJson({ data: { contentClasses: [{ identifier: 'a', fields: [] }] } }).classes[0]?.identifier, 'a');
  const summary = descriptionFromJson({ schemaHash: 'h1', classes: [{ identifier: 'b', type: 'b', fields: [{ attribute: 'email', field: 'email', datatype: 'ezemail', information_collector: true }] }] });
  assert.equal(summary.schemaHash, 'h1');
  assert.deepEqual(summary.classes[0]?.fields[0]?.identifier, 'email');
  assert.equal(summary.classes[0]?.fields[0]?.informationCollector, true);
  assert.throws(() => descriptionFromJson(null), /not an object/);
  assert.throws(() => descriptionFromJson({ nothing: [] }), /no contentClasses/);
  assert.throws(() => descriptionFromJson({ classes: [{ name: 'x' }] }), /no identifier/);
});

test('fetchFormsDescription: the proposed fields first, the basic query on VALIDATION, introspection refused with a hint', async () => {
  const sent: { url: string; body: string; headers: Record<string, string> }[] = [];
  const answers = [
    { errors: [{ message: 'Cannot query field "informationCollector" on type "ContentClassField".', extensions: { code: 'VALIDATION' } }] },
    { data: { siteaccess: { schemaHash: 'h2' }, contentClasses: [{ identifier: 'feedback_form', name: 'Feedback form', fields: [{ identifier: 'email', datatype: 'ezemail', required: true }] }] } },
  ];
  const fetch = async (url: string, init: RequestInit) => {
    sent.push({ url, body: String(init.body), headers: init.headers as Record<string, string> });
    return new Response(JSON.stringify(answers.shift()));
  };
  const description = await fetchFormsDescription({ url: 'https://www.example.com/', siteaccess: 'site', apiKey: 'expk_x', fetch });
  assert.deepEqual([...description.pieces], []);
  assert.equal(description.schemaHash, 'h2');
  assert.equal(description.source, 'https://www.example.com/api/graphql');
  assert.deepEqual(sent.map((s) => JSON.parse(s.body).query), [FORMS_DESCRIPTION_QUERY, BASIC_DESCRIPTION_QUERY]);
  assert.equal(sent[0]?.headers['Authorization'], 'Bearer expk_x');
  assert.equal(sent[0]?.headers['X-Siteaccess'], 'site');
  const refused = async () => new Response(JSON.stringify({ errors: [{ message: 'no', extensions: { code: 'INTROSPECTION_DISABLED' } }] }));
  await assert.rejects(fetchFormsDescription({ url: 'https://www.example.com/api/graphql', fetch: refused }), /INTROSPECTION_DISABLED no \(contentClasses needs a key/);
  await assert.rejects(fetchFormsDescription({ url: 'https://x.example', fetch: async () => new Response('<html>', { status: 502 }) }), /answered 502 without JSON/);
});

test('end to end: fetchFormsDescription and generateForms against the mock', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const mock = createMockServer({ keys: [{ key: READ_KEY }] });
  const description = await fetchFormsDescription({ url: 'https://www.example.com', apiKey: READ_KEY, fetch: mock.fetch });
  assert.deepEqual([...description.pieces].sort(), ['classCollectors', 'fieldConstraints']);
  const { forms } = generateForms(description, { stockCollectors: false });
  assert.deepEqual(forms.map((f) => [f.classIdentifier, f.fields.map((x) => x.identifier)]), [['feedback_form', ['sender_name', 'subject', 'message', 'email']]]);
  assert.ok(DEFAULT_SCHEMA.includes('informationCollector'));
});

test('the CLI: --input, collectors and constraints, --check, usage errors', async () => {
  const dir = join(ROOT, 'build-test', 'cli');
  await mkdir(dir, { recursive: true });
  const input = join(dir, 'classes.json');
  await writeFile(input, JSON.stringify({ contentClasses: STOCK_DESCRIPTION.classes }));
  const out: string[] = [];
  const err: string[] = [];
  const io = { stdout: (t: string) => out.push(t), stderr: (t: string) => err.push(t), env: {} };
  const code = await runCli(['--input', input, '--out', join(dir, 'forms'), '--collector', 'ng_contact_form:sender_email,gdpr_consent', '--constraint', 'ng_contact_form/sender_email:{"maxLength":50}', '--no-valibot'], io);
  assert.equal(code, 0, err.join(''));
  const written = await readFile(join(dir, 'forms', 'forms.ts'), 'utf8');
  assert.match(written, /ngContactFormForm/);
  assert.match(written, /feedbackFormForm/);
  await assert.rejects(readFile(join(dir, 'forms', 'forms.valibot.ts'), 'utf8'));
  assert.equal(await runCli(['--input', input, '--out', join(dir, 'forms'), '--collector', 'ng_contact_form:sender_email,gdpr_consent', '--constraint', 'ng_contact_form/sender_email:{"maxLength":50}', '--no-valibot', '--check'], io), 0);
  assert.equal(await runCli(['--input', input, '--out', join(dir, 'forms'), '--check', '--no-valibot'], io), 1);
  assert.equal(await runCli(['--input', input, '--out', join(dir, 'only'), '--class', 'feedback_form'], io), 0);
  assert.doesNotMatch(await readFile(join(dir, 'only', 'forms.ts'), 'utf8'), /ngContactForm/);
  assert.equal(await runCli([], io), 2);
  assert.equal(await runCli(['--help'], io), 0);
  assert.match(out.join(''), /Usage: exponential-forms/);
  assert.equal(await runCli(['--input', input, '--out', dir, '--collector', 'bad'], io), 2);
  assert.equal(await runCli(['--input', input, '--out', dir, '--constraint', 'a/b:{nope'], io), 2);
  assert.equal(await runCli(['--input', join(dir, 'missing.json'), '--out', dir], io), 2);
  assert.equal(await runCli(['--url', 'https://www.example.com', '--out', dir], { ...io, fetch: async () => new Response('{"errors":[{"message":"no","extensions":{"code":"INTROSPECTION_DISABLED"}}]}') }), 2);
  assert.match(err.join(''), /--collector bad: write class:field,field/);
  assert.match(err.join(''), /INTROSPECTION_DISABLED/);
  assert.equal(resolve(dir).startsWith(ROOT), true);
});
