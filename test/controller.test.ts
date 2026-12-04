import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FormSubmitError,
  FormValidationError,
  KernelPieceMissingError,
  controllerFor,
  createFormController,
  type FormState,
  type SubmitExtras,
  type SubmitResult,
} from '../src/index.js';
import { FEEDBACK, FEEDBACK_VALID, SIGNUP } from './fixtures.js';
import { SKIP_WITHOUT_PIECE, clientOf, fakeClient, formMock } from './helpers.js';

const done: SubmitResult = { status: 'COLLECTED', collectionId: null, redirectUrl: '/thanks' };

function manual() {
  const calls: { values: unknown; extras: SubmitExtras; resolve: (r: SubmitResult) => void; reject: (e: unknown) => void }[] = [];
  const submit = (values: unknown, extras: SubmitExtras) =>
    new Promise<SubmitResult>((resolve, reject) => {
      calls.push({ values, extras, resolve, reject });
    });
  return { calls, submit };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('the controller: values, checks on blur, a new state object per change, listeners', () => {
  const form = createFormController(FEEDBACK, { submit: async () => done });
  const seen: FormState[] = [];
  const stop = form.subscribe((s) => seen.push(s));
  const first = form.getState();
  assert.deepEqual(first.values, { sender_name: '', subject: '', message: '', email: '' });
  form.setValue('email', 'nope');
  assert.notEqual(form.getState(), first);
  assert.deepEqual(form.getState().errors, {}, 'blur mode: not checked while typing a fresh field');
  form.touch('email');
  assert.equal(form.getState().errors['email']?.code, 'INVALID_EMAIL');
  form.touch('email');
  assert.equal(seen.length, 2, 'touching twice changes nothing');
  form.setValue('email', 'ada@example.com');
  assert.equal(form.getState().errors['email'], undefined, 'a field with an error is checked again on change');
  stop();
  form.setValue('subject', 'x');
  assert.equal(seen.length, 3);
  assert.throws(() => form.setValue('nope', 'x'), /no field nope/);
  form.touch('nope');
});

test('validate modes: change checks at once, submit only on submit', () => {
  const change = createFormController(FEEDBACK, { submit: async () => done, validateOn: 'change' });
  change.setValue('email', 'x');
  assert.equal(change.getState().errors['email']?.code, 'INVALID_EMAIL');
  const onSubmit = createFormController(FEEDBACK, { submit: async () => done, validateOn: 'submit' });
  onSubmit.touch('email');
  assert.deepEqual(onSubmit.getState().errors, {});
  assert.equal(onSubmit.validate(), false);
  assert.equal(Object.keys(onSubmit.getState().errors).length, 4);
});

test('submit: invalid values are never sent; a second submit while one runs is the same promise; success renews the key', async () => {
  const { calls, submit } = manual();
  let succeeded: SubmitResult | undefined;
  const form = createFormController(FEEDBACK, { submit, onSuccess: (r) => (succeeded = r), initialValues: { subject: 'Preset' } });
  assert.equal(form.getState().values['subject'], 'Preset');
  const refused = await form.submit();
  assert.equal(refused.status, 'error');
  assert.equal(calls.length, 0);
  assert.deepEqual(Object.keys(refused.touched).sort(), ['email', 'message', 'sender_name', 'subject']);
  for (const [k, v] of Object.entries(FEEDBACK_VALID)) form.setValue(k, v);
  const a = form.submit();
  const b = form.submit();
  assert.equal(a, b);
  assert.equal(form.getState().status, 'submitting');
  await tick();
  assert.equal(calls.length, 1);
  const key = calls[0]?.extras.idempotencyKey;
  assert.match(key ?? '', /^[A-Za-z0-9_-]{22}$/);
  calls[0]?.resolve(done);
  const state = await a;
  assert.equal(state.status, 'success');
  assert.deepEqual(state.result, done);
  assert.deepEqual(succeeded, done);
  assert.equal(state.submitCount, 2);
  void form.submit();
  await tick();
  assert.notEqual(calls[1]?.extras.idempotencyKey, key, 'a new submission after a success has a new key');
  calls[1]?.resolve(done);
  await tick();
  form.setValue('subject', 'Again');
  assert.equal(form.getState().status, 'idle', 'editing after a success starts a new submission');
});

test('submit: a lost answer keeps the key (stored once), a refusal renews it; form errors for the visitor', async () => {
  const { calls, submit } = manual();
  const form = createFormController(FEEDBACK, { submit, initialValues: FEEDBACK_VALID });
  const first = form.submit();
  await tick();
  calls[0]?.reject(new FormSubmitError('network', 'The site cannot be reached.'));
  const failed = await first;
  assert.deepEqual(failed.formError, { code: 'network', message: 'The site cannot be reached.', retryAfterSeconds: undefined });
  const second = form.submit();
  await tick();
  assert.equal(calls[1]?.extras.idempotencyKey, calls[0]?.extras.idempotencyKey, 'the retry may be the same submission');
  calls[1]?.reject(new FormSubmitError('rate_limited', 'Too many', { retryAfterSeconds: 30 }));
  assert.equal((await second).formError?.retryAfterSeconds, 30);
  const third = form.submit();
  await tick();
  assert.equal(calls[2]?.extras.idempotencyKey, calls[0]?.extras.idempotencyKey);
  calls[2]?.reject(new FormValidationError({ email: { field: 'email', code: 'INVALID_EMAIL', message: 'bad' } }, 'server'));
  const fields = await third;
  assert.equal(fields.errors['email']?.message, 'bad');
  assert.equal(fields.formError, null);
  const fourth = form.submit();
  await tick();
  assert.notEqual(calls[3]?.extras.idempotencyKey, calls[0]?.extras.idempotencyKey, 'nothing was stored: a new attempt');
  calls[3]?.reject(new KernelPieceMissingError('submitCollection', 'Sending a form'));
  assert.equal((await fourth).formError?.code, 'kernel_piece_missing');
  const fifth = form.submit();
  await tick();
  calls[4]?.reject(new Error('boom'));
  assert.deepEqual((await fifth).formError, { code: 'unknown', message: 'The form could not be sent.', retryAfterSeconds: undefined });
});

test('honeypot and captcha: a bot is sent on unchecked; a captcha form needs a token; abort and reset', async () => {
  const { calls, submit } = manual();
  const form = createFormController(SIGNUP, { submit });
  form.setHoneypot('https://spam.example');
  void form.submit();
  await tick();
  assert.equal(calls[0]?.extras.honeypot, 'https://spam.example');
  form.abort();
  assert.equal(calls[0]?.extras.signal?.aborted, true);
  calls[0]?.resolve(done);
  await tick();
  form.reset();
  assert.equal(form.getState().honeypot, '');
  assert.equal(form.getState().status, 'idle');
  assert.equal(form.validate(), false);
  assert.equal(form.getState().errors['captcha']?.code, 'CAPTCHA');
  form.setCaptchaToken('token');
  assert.equal(form.getState().errors['captcha'], undefined);
  assert.equal(form.getState().captchaToken, 'token');
});

test('controllerFor: a client and a content id, or a submit function', async () => {
  assert.throws(() => controllerFor(FEEDBACK, {}), /client and contentId, or submit/);
  const client = fakeClient(async () => ({ submitCollection: { status: 'COLLECTED', collectionId: null, redirectUrl: null } }));
  const form = controllerFor(FEEDBACK, { client, contentId: 9, language: 'eng-GB', csrfToken: 't', pieces: new Set(['submitCollection']), initialValues: FEEDBACK_VALID, validateOn: 'change', onSuccess: () => undefined });
  const state = await form.submit();
  assert.equal(state.status, 'success');
  assert.equal(client.calls[0]?.variables?.['contentId'], 9);
});

test('end to end: a controller sends the stock form to the mock', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const mock = formMock();
  const form = controllerFor(FEEDBACK, { client: clientOf(mock), contentId: 50 });
  for (const [k, v] of Object.entries(FEEDBACK_VALID)) form.setValue(k, v);
  const state = await form.submit();
  assert.equal(state.status, 'success');
  assert.equal(mock.collections(50).length, 1);
  await form.submit();
  assert.equal(mock.collections(50).length, 2, 'a second submission after a success is a new one');
});
