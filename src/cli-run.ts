/**
 * The command line of exponential-forms, as a function (the bin calls it; tests call it with their own streams).
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { FieldConstraintsInput } from './definition.js';
import { descriptionFromJson, fetchFormsDescription, generateForms, type FetchFormsDescriptionOptions } from './generate.js';

const USAGE = `Usage: exponential-forms (--url <site> | --input <file.json>) --out <dir> [options]

  --url <site>               the site or its /api/graphql end point (contentClasses: needs a key with graphql:read)
  --siteaccess <name>        the siteaccess to read (header X-Siteaccess)
  --api-key-env <name>       the environment variable holding the key (default EXPONENTIAL_API_KEY)
  --input <file.json>        a contentClasses answer, exp:graphql:schema --format=summary, or a codegen description
  --out <dir>                where forms.ts, forms.zod.ts and forms.valibot.ts are written
  --collector <class:a,b>    the collector fields of a class (repeat it); needed until the kernel names collectors
  --constraint <class/field:json>  constraints of a field, e.g. 'contact/name:{"maxLength":100}' (repeat it)
  --class <identifier>       only this class (repeat it)
  --captcha-class <id>       a class that needs a captcha token (repeat it)
  --no-stock-collectors      do not use the collectors of the stock classes (feedback_form)
  --no-zod, --no-valibot     leave out forms.zod.ts or forms.valibot.ts
  --forms-module <module>    the module the generated files import (default @exponentialcms/forms)
  --check                    exit 1 when a file in --out differs from what would be written (CI)
  --help`;

/**
 * Where the CLI writes, and what it reads besides files.
 *
 * @example
 * ```ts
 * import { runCli, type CliIo } from '@exponentialcms/forms/generate';
 *
 * const output: string[] = [];
 * const io: CliIo = { stdout: (text) => output.push(text), stderr: (text) => output.push(text), env: {} };
 * const code = await runCli(['--input', 'classes.json', '--out', 'src/forms', '--check'], io);
 * ```
 */
export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  fetch?: FetchFormsDescriptionOptions['fetch'];
}

function parseCollectors(list: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const item of list) {
    const m = /^([A-Za-z0-9_]+):([A-Za-z0-9_,]+)$/.exec(item.trim());
    if (!m || !m[1] || !m[2]) throw new Error(`--collector ${item}: write class:field,field`);
    out[m[1]] = [...(out[m[1]] ?? []), ...m[2].split(',').filter((f) => f !== '')];
  }
  return out;
}

function parseConstraints(list: string[]): Record<string, FieldConstraintsInput> {
  const out: Record<string, FieldConstraintsInput> = {};
  for (const item of list) {
    const at = item.indexOf(':');
    const key = item.slice(0, at);
    if (at < 0 || !/^[A-Za-z0-9_]+\/[A-Za-z0-9_]+$/.test(key)) throw new Error(`--constraint ${item}: write class/field:{"maxLength":100}`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(item.slice(at + 1));
    } catch {
      throw new Error(`--constraint ${key}: the constraints are not JSON`);
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`--constraint ${key}: the constraints are not an object`);
    out[key] = parsed as FieldConstraintsInput;
  }
  return out;
}

/**
 * Runs exponential-forms with the given arguments; returns the exit code (0 written or unchanged, 1 `--check` found a
 * difference, 2 a usage error or a failure).
 *
 * @example
 * ```ts
 * import { runCli } from '@exponentialcms/forms/generate';
 *
 * const code = await runCli(['--input', 'classes.json', '--out', 'src/forms'], {
 *   stdout: (t) => process.stdout.write(t), stderr: (t) => process.stderr.write(t), env: process.env,
 * });
 * ```
 */
export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        url: { type: 'string' },
        siteaccess: { type: 'string' },
        'api-key-env': { type: 'string', default: 'EXPONENTIAL_API_KEY' },
        input: { type: 'string' },
        out: { type: 'string' },
        collector: { type: 'string', multiple: true, default: [] },
        constraint: { type: 'string', multiple: true, default: [] },
        class: { type: 'string', multiple: true, default: [] },
        'captcha-class': { type: 'string', multiple: true, default: [] },
        'no-stock-collectors': { type: 'boolean', default: false },
        'no-zod': { type: 'boolean', default: false },
        'no-valibot': { type: 'boolean', default: false },
        'forms-module': { type: 'string' },
        check: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
      strict: true,
    });
    if (values.help) {
      io.stdout(`${USAGE}\n`);
      return 0;
    }
    if ((!values.url && !values.input) || (values.url && values.input) || !values.out) {
      io.stderr(`${USAGE}\n`);
      return 2;
    }
    let description;
    if (values.input) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readFile(values.input, 'utf8'));
      } catch (error) {
        throw new Error(`${values.input}: ${error instanceof SyntaxError ? 'not JSON' : error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
      description = { ...descriptionFromJson(parsed), source: values.input };
    } else {
      const apiKey = io.env[values['api-key-env'] ?? 'EXPONENTIAL_API_KEY'];
      description = await fetchFormsDescription({
        url: values.url as string,
        ...(values.siteaccess ? { siteaccess: values.siteaccess } : {}),
        ...(apiKey ? { apiKey } : {}),
        ...(io.fetch ? { fetch: io.fetch } : {}),
      });
      if (!description.pieces.has('classCollectors')) io.stderr('the site does not name collectors yet (kernel piece classCollectors): using --collector and the stock classes\n');
    }
    const only = values.class;
    const filtered = only.length > 0 ? { ...description, classes: description.classes.filter((c) => only.includes(c.identifier)) } : description;
    const generated = generateForms(filtered, {
      collectors: parseCollectors(values.collector),
      constraints: parseConstraints(values.constraint),
      captchaClasses: values['captcha-class'],
      stockCollectors: !values['no-stock-collectors'],
      zod: !values['no-zod'],
      valibot: !values['no-valibot'],
      ...(values['forms-module'] ? { formsModule: values['forms-module'] } : {}),
    });
    for (const warning of generated.warnings) io.stderr(`warning: ${warning}\n`);
    const out = values.out;
    if (values.check) {
      let differs = 0;
      for (const [name, source] of Object.entries(generated.files)) {
        const current = await readFile(join(out, name), 'utf8').catch(() => undefined);
        if (current !== source) {
          io.stderr(`${join(out, name)} differs from what would be written\n`);
          differs++;
        }
      }
      return differs > 0 ? 1 : 0;
    }
    await mkdir(out, { recursive: true });
    for (const [name, source] of Object.entries(generated.files)) await writeFile(join(out, name), source);
    io.stderr(`wrote ${Object.keys(generated.files).map((n) => join(out, n)).join(', ')}: ${generated.forms.map((f) => f.classIdentifier).join(', ') || 'no forms'}\n`);
    return 0;
  } catch (error) {
    io.stderr(`exponential-forms: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}
