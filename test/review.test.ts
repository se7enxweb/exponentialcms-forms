// The findings of the independent review, each with the behavior it asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactElement } from 'react';
import { effectScope } from 'vue';
import { createRoot as createSolidRoot } from 'solid-js';
import { ExponentialAbortError, ExponentialGraphQLError } from '@exponentialcms/client';
import {
  FormSubmitError,
  FormValidationError,
  KernelPieceMissingError,
  MAX_VALUE_LENGTH,
  createFormController,
  fieldOf,
  integerOf,
  isKernelDate,
  mapSubmitError,
  optionAttributes,
  own,
  parseFormData,
  toInputValue,
  validateField,
  validateForm,
  type FormDefinition,
  type FormField,
  type SubmitExtras,
  type SubmitResult,
} from '../src/index.js';
import { descriptionFromJson, fetchFormsDescription, generateForms } from '../src/generate.js';
import { useExponentialForm as useReactForm } from '../src/react.js';
import { useExponentialForm as useVueForm } from '../src/vue.js';
import { createForm } from '../src/solid.js';
import { FEEDBACK, FEEDBACK_VALID, SIGNUP } from './fixtures.js';

const done: SubmitResult = { status: 'COLLECTED', collectionId: null, redirectUrl: null };
const tick = () => new Promise((resolve) => setImmediate(resolve));

function manual() {
  const calls: { extras: SubmitExtras; resolve: (r: SubmitResult) => void; reject: (e: unknown) => void }[] = [];
  const submit = (_values: unknown, extras: SubmitExtras) =>
    new Promise<SubmitResult>((resolve, reject) => {
      calls.push({ extras, resolve, reject });
    });
  return { calls, submit };
}

function field(form: FormDefinition, identifier: string): FormField {
  const found = fieldOf(form, identifier);
  if (!found) throw new Error(identifier);
  return found;
}

test('1. reset() during a submit: a submit right after it runs, and the earlier one settles without touching the state', async () => {
  const { calls, submit } = manual();
  const form = createFormController(FEEDBACK, { submit, initialValues: FEEDBACK_VALID });
  const first = form.submit();
  await tick();
  form.reset();
  assert.equal(calls[0]?.extras.signal?.aborted, true);
  for (const [k, v] of Object.entries(FEEDBACK_VALID)) form.setValue(k, v);
  const second = form.submit();
  assert.notEqual(second, first, 'not the promise of the earlier generation');
  await tick();
  assert.equal(calls.length, 2);
  assert.notEqual(calls[1]?.extras.idempotencyKey, calls[0]?.extras.idempotencyKey);
  // the earlier submit settles late, aborted: no stale error
  calls[0]?.reject(new FormSubmitError('aborted', 'Sending the form was cancelled.'));
  await first;
  assert.equal(form.getState().status, 'submitting');
  assert.equal(form.getState().formError, null);
  calls[1]?.resolve(done);
  assert.equal((await second).status, 'success');
  // an earlier success after a reset is ignored too
  const third = form.submit();
  await tick();
  form.reset();
  calls[2]?.resolve(done);
  await third;
  assert.equal(form.getState().status, 'idle');
  assert.equal(form.getState().result, null);
});

test('3. the generated banner cannot leave its comment; a crafted schema hash is dropped', () => {
  const crafted = 'abc\u2028export const pwned = 1;';
  const { files } = generateForms({ source: 'https://x.example/\u2029alert(1)\u0000', schemaHash: crafted, classes: [{ identifier: 'f', fields: [{ identifier: 'a', datatype: 'ezstring', informationCollector: true }] }] });
  const source = files['forms.ts'] ?? '';
  assert.equal([...source].some((c) => c === "\u2028" || c === "\u2029" || c === "\u0000"), false);
  assert.doesNotMatch(source, /pwned/);
  assert.match(source.split('\n')[0] ?? '', /^\/\/ Forms of https:\/\/x\.example\/ alert\(1\) $/);
  assert.match(generateForms({ schemaHash: 'a1b2.c3:d-e_f', classes: [] }).files['forms.ts'] ?? '', /\(schema a1b2\.c3:d-e_f\)/);
  assert.equal(descriptionFromJson({ schemaHash: crafted, classes: [] }).schemaHash, undefined);
  assert.equal(descriptionFromJson({ schemaHash: 'h1', classes: [] }).schemaHash, 'h1');
});

test('3. fetchFormsDescription drops a crafted schema hash from the site', async () => {
  const fetch = async () => new Response(JSON.stringify({ data: { siteaccess: { schemaHash: 'x */ y' }, contentClasses: [] } }));
  assert.equal((await fetchFormsDescription({ url: 'https://x.example', fetch })).schemaHash, undefined);
});

test('4. field errors named constructor or __proto__ are fields like any other; lookups read own properties only', () => {
  const mapped = mapSubmitError(new ExponentialGraphQLError([{ message: 'x', extensions: { code: 'BAD_USER_INPUT', fieldErrors: [
    { field: 'constructor', code: 'REQUIRED', message: 'm1' },
    { field: '__proto__', code: 'TOO_LONG', message: 'm2' },
    { field: 'constructor', code: 'TOO_LONG', message: 'second' },
  ] } }], null));
  assert.ok(mapped instanceof FormValidationError);
  assert.equal(Object.getPrototypeOf(mapped.fieldErrors), null);
  assert.deepEqual(Object.keys(mapped.fieldErrors), ['constructor', '__proto__']);
  assert.equal(mapped.fieldErrors['constructor']?.message, 'm1');
  assert.equal(own({}, 'constructor'), undefined);
  assert.equal(own({ constructor: 1 } as Record<string, number>, 'constructor'), 1);
  const form: FormDefinition = { classIdentifier: 'odd', name: 'Odd', captcha: null, fields: [{ ...field(FEEDBACK, 'subject'), identifier: 'constructor' }] };
  assert.equal(validateForm(form, {})['constructor']?.code, 'REQUIRED', 'a missing value, not Object\'s constructor');
  const controller = createFormController(form, { submit: async () => done });
  controller.touch('constructor');
  assert.equal(controller.getState().errors['constructor']?.code, 'REQUIRED');
  controller.setValue('constructor', 'x');
  assert.equal(own(controller.getState().errors, 'constructor'), undefined);
});

test('5. only an unknown submitCollection or its types means the piece is missing; other VALIDATION errors stay errors', () => {
  const gql = (message: string) => new ExponentialGraphQLError([{ message, extensions: { code: 'VALIDATION' } }], null);
  assert.ok(mapSubmitError(gql('Cannot query field "submitCollection" on type "Mutation".')) instanceof KernelPieceMissingError);
  assert.ok(mapSubmitError(gql('Unknown type "CollectionFieldInput".')) instanceof KernelPieceMissingError);
  for (const message of [
    'Variable "$fields" got invalid value { identifier: 1 } at "fields[0].identifier"; String cannot represent a non string value: 1',
    'Variable "$contentId" of type "Int!" used in position expecting type "Int": submitCollection',
    'Field "submitCollection" argument "contentId" of type "Int!" is required, but it was not provided.',
  ]) {
    const mapped = mapSubmitError(gql(message));
    assert.ok(mapped instanceof FormSubmitError, message);
    assert.equal(mapped.code, 'server');
  }
});

test('6. aborted keeps the key; changed values after a failure get a new key', async () => {
  assert.equal(new FormSubmitError('aborted', 'x').transient, true);
  assert.equal((mapSubmitError(new ExponentialAbortError()) as FormSubmitError).transient, true);
  const { calls, submit } = manual();
  const form = createFormController(FEEDBACK, { submit, initialValues: FEEDBACK_VALID });
  void form.submit();
  await tick();
  calls[0]?.reject(new FormSubmitError('aborted', 'cancelled'));
  await tick();
  void form.submit();
  await tick();
  assert.equal(calls[1]?.extras.idempotencyKey, calls[0]?.extras.idempotencyKey, 'the same submission again');
  calls[1]?.reject(new FormSubmitError('network', 'lost'));
  await tick();
  form.setValue('subject', 'Hello', );
  void form.submit();
  await tick();
  assert.equal(calls[2]?.extras.idempotencyKey, calls[0]?.extras.idempotencyKey, 'the same value set again changes nothing');
  calls[2]?.reject(new FormSubmitError('network', 'lost'));
  await tick();
  form.setValue('subject', 'Another subject');
  void form.submit();
  await tick();
  assert.notEqual(calls[3]?.extras.idempotencyKey, calls[0]?.extras.idempotencyKey, 'other values: another submission');
  calls[3]?.resolve(done);
});

test('7. parity with the kernel: spaces in integers, years 1 to 99, the value cap', () => {
  const seats = field(SIGNUP, 'seats');
  assert.equal(validateField(seats, '3 '), undefined);
  assert.equal(validateField({ ...seats, min: null, max: null }, '1 000'), undefined);
  assert.equal(toInputValue(seats, ' 2 '), '2');
  assert.equal(integerOf('-1 234'), -1234);
  assert.equal(integerOf('  '), null);
  assert.ok(Number.isNaN(integerOf('1.5')));
  assert.equal(parseFormData(SIGNUP, new URLSearchParams('seats=1 0')).values['seats'], 10);
  assert.deepEqual(validateField(seats, '   '), validateField(seats, null), 'only spaces is empty');
  assert.equal(isKernelDate('0050-02-28', 'date'), true);
  assert.equal(isKernelDate('0004-02-29', 'date'), true);
  assert.equal(isKernelDate('0100-02-29', 'date'), false);
  assert.equal(isKernelDate('2000-02-29', 'date'), true);
  assert.equal(isKernelDate('0000-01-01', 'date'), false);
  assert.equal(isKernelDate('0001-01-01T00:00', 'datetime'), true);
  const notes = field(SIGNUP, 'notes');
  assert.equal(validateField(notes, 'x'.repeat(MAX_VALUE_LENGTH)), undefined);
  assert.equal(validateField(notes, 'x'.repeat(MAX_VALUE_LENGTH + 1))?.code, 'TOO_LONG');
  assert.match(generateForms({ classes: [{ identifier: 'f', fields: [{ identifier: 'notes', datatype: 'eztext', informationCollector: true }] }] }).files['forms.zod.ts'] ?? '', /characterCount\(x\) <= 65535/);
});

test('8. React cancels a running submit on unmount', async () => {
  const { GlobalRegistrator } = await import('@happy-dom/global-registrator');
  if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { calls, submit } = manual();
  let start: () => void = () => undefined;
  function Contact(): ReactElement {
    const form = useReactForm(FEEDBACK, { submit, initialValues: FEEDBACK_VALID });
    start = () => void form.handleSubmit();
    return createElement('select', { multiple: true, ...form.field('email') }, createElement('option', form.option('email', 'x')));
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Contact)));
  await act(async () => start());
  assert.equal(calls[0]?.extras.signal?.aborted, false);
  await act(async () => root.unmount());
  assert.equal(calls[0]?.extras.signal?.aborted, true);
  calls[0]?.resolve(done);
});

test('8. Vue and Solid bind a multiple select per option, not with an array value', () => {
  const scope = effectScope();
  const vue = scope.run(() => useVueForm(SIGNUP, { submit: async () => done }));
  assert.ok(vue);
  assert.equal('value' in vue.field('topics'), false);
  assert.equal(vue.field('topics').multiple, true);
  assert.deepEqual(vue.option('topics', 2), { value: '2', selected: true }, 'the class default');
  assert.deepEqual(vue.option('topics', 1), { value: '1', selected: false });
  vue.field('topics').onChange({ target: { value: '1', selectedOptions: [{ value: '1' }] } });
  assert.deepEqual(vue.option('topics', 1), { value: '1', selected: true });
  assert.equal(vue.field('session').value, '', 'a single select keeps its value');
  assert.throws(() => vue.option('nope', 1), /no field nope/);
  scope.stop();
  createSolidRoot((dispose) => {
    const solid = createForm(SIGNUP, { submit: async () => done });
    assert.equal('value' in solid.field('topics'), false);
    assert.deepEqual(solid.option('topics', 2), { value: '2', selected: true });
    solid.field('country').onChange({ currentTarget: { value: 'DE' } });
    assert.deepEqual(solid.option('country', 'DE'), { value: 'DE', selected: true });
    assert.throws(() => solid.option('nope', 1), /no field nope/);
    dispose();
  });
  assert.deepEqual(optionAttributes(field(SIGNUP, 'full_name'), 'x', 'x'), { value: 'x', selected: false });
});
