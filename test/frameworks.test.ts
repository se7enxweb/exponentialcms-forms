import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactElement } from 'react';
import { effectScope, nextTick } from 'vue';
import { createRoot as createSolidRoot } from 'solid-js';
import type { SubmitExtras, SubmitResult } from '../src/index.js';
import { useExponentialForm as useReactForm, type ReactExponentialForm } from '../src/react.js';
import { useExponentialForm as useVueForm } from '../src/vue.js';
import { createForm } from '../src/solid.js';
import {
  IDEMPOTENCY_FIELD,
  actionFormError,
  createFormAction,
  fieldAttributes,
  fieldErrorsOf,
  honeypotAttributes,
  idempotencyField,
  validateFormData,
  type FormActionFailure,
} from '../src/qwik.js';
import { FEEDBACK, FEEDBACK_VALID, SIGNUP } from './fixtures.js';
import { SKIP_WITHOUT_PIECE, clientOf, fakeClient, formMock } from './helpers.js';

const done: SubmitResult = { status: 'COLLECTED', collectionId: null, redirectUrl: null };
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function dom() {
  const { GlobalRegistrator } = await import('@happy-dom/global-registrator');
  if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  return { act, createRoot };
}

test('react: useExponentialForm renders native inputs, follows changes, submits once and shows the result', async () => {
  const { act, createRoot } = await dom();
  const sent: { values: unknown; extras: SubmitExtras }[] = [];
  let release: (r: SubmitResult) => void = () => undefined;
  const submit = (values: unknown, extras: SubmitExtras) => {
    sent.push({ values, extras });
    return new Promise<SubmitResult>((resolve) => (release = resolve));
  };
  let handle: ReactExponentialForm | undefined;
  function Contact(): ReactElement {
    const form = useReactForm(FEEDBACK, { submit });
    handle = form;
    if (form.state.status === 'success') return createElement('p', { id: 'thanks' }, 'Thank you.');
    return createElement(
      'form',
      { onSubmit: form.handleSubmit },
      createElement('input', form.field('email')),
      form.state.errors['email'] ? createElement('p', { id: form.errorId('email') }, form.state.errors['email'].message) : null,
      createElement('input', form.honeypot),
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(Contact)));
  const input = container.querySelector('input[name="email"]') as HTMLInputElement;
  assert.equal(input.type, 'email');
  assert.equal(input.required, true);
  assert.equal(input.id, 'exp-email');
  const honeypot = container.querySelector('input[name="exp_hp_website"]') as HTMLInputElement;
  assert.equal(honeypot.tabIndex, -1);
  assert.equal(honeypot.getAttribute('aria-hidden'), 'true');
  await act(async () => handle?.setValue('email', 'nope'));
  await act(async () => handle?.controller.touch('email'));
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(input.getAttribute('aria-describedby'), 'exp-email-error');
  assert.equal(container.querySelector('#exp-email-error')?.textContent, 'The email address is not valid.');
  await act(async () => {
    for (const [k, v] of Object.entries(FEEDBACK_VALID)) handle?.setValue(k, v);
  });
  assert.equal(input.value, 'ada@example.com');
  let prevented = false;
  await act(async () => {
    void handle?.handleSubmit({ preventDefault: () => (prevented = true) });
    void handle?.handleSubmit();
  });
  assert.equal(prevented, true);
  assert.equal(sent.length, 1);
  await act(async () => release(done));
  assert.equal(container.querySelector('#thanks')?.textContent, 'Thank you.');
  await act(async () => root.unmount());
  assert.throws(() => handle?.field('nope'), /no field nope/);
});

test('react: field props for a checkbox and a multiple select read the change event', async () => {
  const { act, createRoot } = await dom();
  let handle: ReactExponentialForm | undefined;
  function Signup(): ReactElement {
    handle = useReactForm(SIGNUP, { submit: async () => done });
    return createElement('div', null);
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Signup)));
  await act(async () => handle?.field('consent').onChange({ target: { value: 'on', checked: true } }));
  assert.equal(handle?.state.values['consent'], true);
  assert.equal(handle?.field('consent').checked, true);
  await act(async () => handle?.field('topics').onChange({ target: { value: '1', selectedOptions: [{ value: '1' }, { value: '3' }] } }));
  assert.deepEqual(handle?.field('topics').value, ['1', '3']);
  await act(async () => handle?.honeypot.onChange({ target: { value: 'bot' } }));
  assert.equal(handle?.state.honeypot, 'bot');
  await act(async () => handle?.setCaptchaToken('t'));
  assert.equal(handle?.state.captchaToken, 't');
  await act(async () => handle?.reset());
  assert.equal(handle?.state.honeypot, '');
  await act(async () => root.unmount());
});

test('vue: useExponentialForm keeps a shallow ref in step and stops listening with its scope', async () => {
  const sent: unknown[] = [];
  const scope = effectScope();
  const form = scope.run(() => useVueForm(FEEDBACK, { submit: async (values) => (sent.push(values), done) }));
  assert.ok(form);
  const attrs = form.field('email');
  assert.equal(attrs.type, 'email');
  attrs.onInput({ target: { value: 'nope' } });
  form.field('email').onBlur();
  assert.equal(form.state.value.errors['email']?.code, 'INVALID_EMAIL');
  assert.equal(form.field('email')['aria-invalid'], true);
  assert.equal(form.field('email').value, 'nope');
  form.honeypot().onInput({ target: { value: '' } });
  for (const [k, v] of Object.entries(FEEDBACK_VALID)) form.setValue(k, v);
  const state = await form.submit();
  assert.equal(state.status, 'success');
  assert.equal(form.state.value.status, 'success');
  assert.equal(sent.length, 1);
  scope.stop();
  form.controller.reset();
  await nextTick();
  assert.equal(form.state.value.status, 'success', 'no longer listening after the scope ended');
  // outside a scope it still works (no dispose hook)
  const loose = useVueForm(FEEDBACK, { submit: async () => done });
  loose.setValue('subject', 'x');
  assert.equal(loose.state.value.values['subject'], 'x');
  assert.equal(form.errorId('email'), 'exp-email-error');
  assert.throws(() => loose.field('nope'), /no field nope/);
});

test('solid: createForm is a signal; cleanup stops listening', async () => {
  let dispose: () => void = () => undefined;
  const form = createSolidRoot((d) => {
    dispose = d;
    return createForm(FEEDBACK, { submit: async () => done });
  });
  const props = form.field('email');
  props.onInput({ currentTarget: { value: 'ada@example.com' } });
  assert.equal(form.state().values['email'], 'ada@example.com');
  form.honeypot().onInput({ currentTarget: { value: '' } });
  for (const [k, v] of Object.entries(FEEDBACK_VALID)) form.setValue(k, v);
  let prevented = false;
  const state = await form.handleSubmit({ preventDefault: () => (prevented = true) });
  assert.equal(prevented, true);
  assert.equal(state.status, 'success');
  assert.equal(form.state().status, 'success');
  form.setCaptchaToken('x');
  dispose();
  form.controller.reset();
  assert.equal(form.state().status, 'success', 'no longer listening after cleanup');
  assert.equal(form.errorId('email'), 'exp-email-error');
  assert.throws(() => form.field('nope'), /no field nope/);
  const loose = createForm(FEEDBACK, { submit: async () => done });
  loose.reset();
  await tick();
});

test('qwik: the action handler checks, sends and answers; fail() gets a fitting status and never the values', async () => {
  const client = fakeClient(async () => ({ submitCollection: { status: 'COLLECTED', collectionId: null, redirectUrl: '/thanks' } }));
  const action = createFormAction(FEEDBACK, { client, contentId: 50, language: 'eng-GB' });
  const fails: [number, FormActionFailure][] = [];
  const ev = { fail: (status: number, data: FormActionFailure) => (fails.push([status, data]), data) };
  const refused = await action({ sender_name: 'Ada', email: 'nope' }, ev);
  assert.equal(refused.ok, false);
  assert.deepEqual(Object.keys(fieldErrorsOf(refused)).sort(), ['email', 'message', 'subject']);
  assert.equal(fails[0]?.[0], 400);
  assert.doesNotMatch(JSON.stringify(refused), /Ada|nope/);
  assert.equal(client.calls.length, 0);
  const sent = await action({ ...FEEDBACK_VALID, [IDEMPOTENCY_FIELD]: 'key-from-page-1' });
  assert.deepEqual(sent, { ok: true, status: 'COLLECTED', redirectUrl: '/thanks' });
  assert.equal(client.calls[0]?.variables?.['idempotencyKey'], 'key-from-page-1');
  assert.equal(client.calls[0]?.variables?.['language'], 'eng-GB');
  await action({ ...FEEDBACK_VALID, [IDEMPOTENCY_FIELD]: 'bad key!' });
  assert.match(String(client.calls[1]?.variables?.['idempotencyKey']), /^[A-Za-z0-9_-]{22}$/, 'a malformed key is replaced');
  // a bot that filled the honeypot is not checked: the site answers it as it answers a person
  await action({ exp_hp_website: 'spam' });
  assert.equal(client.calls[2]?.variables?.['honeypot'], 'spam');

  const limited = createFormAction(FEEDBACK, { client: fakeClient(async () => { throw new (await import('@exponentialcms/client')).ExponentialGraphQLError([{ message: 'x', extensions: { code: 'RATE_LIMITED', retryAfter: 9 } }], null); }), contentId: () => 50 });
  const tooMany = await limited(FEEDBACK_VALID, ev);
  assert.equal(fails.at(-1)?.[0], 429);
  assert.equal(actionFormError(tooMany)?.retryAfterSeconds, 9);
  const missing = createFormAction(FEEDBACK, { client: fakeClient(async () => ok), contentId: 50, pieces: new Set() });
  await missing(FEEDBACK_VALID, ev);
  assert.equal(fails.at(-1)?.[0], 501);
  const broken = createFormAction(FEEDBACK, { client: fakeClient(async () => { throw new TypeError('bug'); }), contentId: 50 });
  await assert.rejects(broken(FEEDBACK_VALID), TypeError, 'a bug is not hidden as a form error');
  const captcha = createFormAction(SIGNUP, { client, contentId: 1 });
  assert.equal(fieldErrorsOf(await captcha({})).captcha?.code, 'CAPTCHA');
});

const ok = { submitCollection: { status: 'COLLECTED', collectionId: null, redirectUrl: null } };

test('qwik: helpers for the page', () => {
  const failure: FormActionFailure = { ok: false, fieldErrors: { email: { field: 'email', code: 'INVALID_EMAIL', message: 'bad' } }, formError: null };
  assert.deepEqual(fieldAttributes(FEEDBACK, 'email', failure), { name: 'email', id: 'exp-email', required: true, type: 'email', inputMode: 'email', autoComplete: 'email', 'aria-invalid': true, 'aria-describedby': 'exp-email-error' });
  assert.equal(fieldAttributes(FEEDBACK, 'email')['aria-invalid'], false);
  assert.throws(() => fieldAttributes(FEEDBACK, 'nope'), /no field nope/);
  assert.deepEqual(fieldErrorsOf({ ok: true }), {});
  assert.equal(actionFormError(undefined), null);
  assert.equal(honeypotAttributes().name, 'exp_hp_website');
  const hidden = idempotencyField();
  assert.deepEqual([hidden.type, hidden.name], ['hidden', IDEMPOTENCY_FIELD]);
  assert.notEqual(idempotencyField().value, hidden.value);
  assert.deepEqual(Object.keys(validateFormData(FEEDBACK, new URLSearchParams('email=x'))).sort(), ['email', 'message', 'sender_name', 'subject']);
});

test('end to end: the qwik action sends to the mock as an anonymous server', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const mock = formMock();
  const action = createFormAction(FEEDBACK, { client: clientOf(mock), contentId: 50 });
  const data = new FormData();
  for (const [k, v] of Object.entries(FEEDBACK_VALID)) data.set(k, v);
  data.set(IDEMPOTENCY_FIELD, 'same-key-123');
  assert.deepEqual(await action(data), { ok: true, status: 'COLLECTED', redirectUrl: null });
  assert.deepEqual(await action(data), { ok: true, status: 'COLLECTED', redirectUrl: null });
  assert.equal(mock.collections(50).length, 1, 'a repeated post of the same page is stored once');
});
