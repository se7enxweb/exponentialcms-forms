import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ExponentialGraphQLError,
  ExponentialHttpError,
  ExponentialNetworkError,
  ExponentialRateLimitError,
  ExponentialShieldChallengeError,
  ExponentialTimeoutError,
} from '@exponentialcms/client';
import { createMockServer, mockSite } from '@exponentialcms/mock';
import {
  FormSubmitError,
  FormValidationError,
  KERNEL_PIECES,
  KernelPieceMissingError,
  SUBMIT_COLLECTION,
  createCollectionSubmitter,
  createIdempotencyKey,
  detectKernelPieces,
  mapSubmitError,
  requireKernelPiece,
  submitCollection,
} from '../src/index.js';
import { FEEDBACK, FEEDBACK_VALID, SIGNUP, SIGNUP_VALID } from './fixtures.js';
import { READ_KEY, SCHEMA_WITHOUT_PIECE, SKIP_WITHOUT_PIECE, WRITE_KEY, clientOf, fakeClient, formMock } from './helpers.js';

const ok = { submitCollection: { status: 'COLLECTED', collectionId: null, redirectUrl: null } };

test('end to end: an anonymous visitor sends the stock feedback form; the mock stores it', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const mock = formMock();
  const result = await submitCollection(clientOf(mock), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID, idempotencyKey: createIdempotencyKey() });
  assert.deepEqual(result, { status: 'COLLECTED', collectionId: null, redirectUrl: null });
  assert.deepEqual(mock.collections(50)[0]?.values, { sender_name: 'Ada', subject: 'Hello', message: 'A question.', email: 'ada@example.com' });
  const [request] = mock.findRequests({ operationName: 'SubmitCollection' });
  assert.equal(request?.method, 'POST');
  assert.equal(request?.headers['authorization'], undefined, 'no key in the browser');
  assert.doesNotMatch(request?.query ?? '', /ada@example\.com/, 'values only as variables');
});

test('end to end: the server is authoritative; its field errors come back by field, without values', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const mock = formMock({ classes: { contentClasses: [{ identifier: 'feedback_form', typeName: 'feedback_form', fields: [
    { identifier: 'name', fieldName: 'name_field', datatype: 'ezstring', required: true },
    { identifier: 'sender_name', fieldName: 'sender_name', datatype: 'ezstring', required: true, informationCollector: true, constraints: { maxLength: 2 } },
    { identifier: 'subject', fieldName: 'subject', datatype: 'ezstring', required: true, informationCollector: true },
    { identifier: 'message', fieldName: 'message', datatype: 'eztext', required: true, informationCollector: true },
    { identifier: 'email', fieldName: 'email', datatype: 'ezemail', required: true, informationCollector: true },
  ] }] } });
  // the browser's definition does not know the limit; the server does
  const error = await submitCollection(clientOf(mock), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.ok(error instanceof FormValidationError);
  assert.equal(error.source, 'server');
  assert.deepEqual({ ...error.fieldErrors }, { sender_name: { field: 'sender_name', code: 'TOO_LONG', message: 'The input text is too long. The maximum number of characters allowed is 2.' } });
  assert.doesNotMatch(error.message, /Ada/);
  assert.equal(mock.collections().length, 0);
  // skipping the browser's check sends invalid values; the server refuses them all
  const raw = await submitCollection(clientOf(mock), { contentId: 50, form: FEEDBACK, values: { email: 'nope' }, validate: false }).catch((e: unknown) => e);
  assert.ok(raw instanceof FormValidationError);
  assert.deepEqual(Object.keys(raw.fieldErrors), ['sender_name', 'subject', 'message', 'email']);
});

test('end to end: limits, hidden forms, classes without collectors, anonymous data off, captcha, redirects', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const limited = formMock({ collections: { perCaller: 1 } });
  await submitCollection(clientOf(limited), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID });
  const second = await submitCollection(clientOf(limited), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.ok(second instanceof FormSubmitError);
  assert.deepEqual([second.code, second.retryAfterSeconds, second.transient], ['rate_limited', 600, true]);
  assert.match(second.requestId ?? '', /^[0-9a-f]{16}$/);

  const mock = formMock({ collections: { anonymous: { feedback_form: false } } });
  const hidden = await submitCollection(clientOf(mock), { contentId: 51, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.equal((hidden as FormSubmitError).code, 'not_found');
  const folder = await submitCollection(clientOf(mock), { contentId: 52, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.equal((folder as FormSubmitError).code, 'not_a_form');
  const anonymous = await submitCollection(clientOf(mock), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.equal((anonymous as FormSubmitError).code, 'anonymous_not_allowed');
  const signedIn = await submitCollection(clientOf(mock, { key: WRITE_KEY }), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID });
  assert.equal(signedIn.collectionId, 1, 'a signed-in user learns the id');

  const captcha = formMock({ collections: { captchaClasses: ['feedback_form'], redirects: { feedback_form: '/thanks?form=contact' } } });
  const missing = await submitCollection(clientOf(captcha), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.ok(missing instanceof FormValidationError);
  assert.equal(missing.fieldErrors['captcha']?.code, 'CAPTCHA');
  const solved = await submitCollection(clientOf(captcha), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID, captchaToken: 'test-captcha-pass' });
  assert.equal(solved.redirectUrl, '/thanks?form=contact');

  const unique = formMock({ collections: { userData: 'unique' } });
  await submitCollection(clientOf(unique, { key: WRITE_KEY }), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID });
  const again = await submitCollection(clientOf(unique, { key: WRITE_KEY }), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.equal((again as FormSubmitError).code, 'already_collected');
});

test('end to end: the honeypot is answered as a person is; the idempotency key stores a repeated submit once', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const mock = formMock();
  const client = clientOf(mock);
  const bot = await submitCollection(client, { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID, honeypot: 'https://spam.example' });
  assert.deepEqual(bot, { status: 'COLLECTED', collectionId: null, redirectUrl: null });
  assert.equal(mock.collections().length, 0);
  const key = createIdempotencyKey();
  await submitCollection(client, { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID, idempotencyKey: key });
  await submitCollection(client, { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID, idempotencyKey: key });
  assert.equal(mock.collections().length, 1);
});

test('end to end: detectKernelPieces reads the schema with a key; a kernel of today has none', { skip: SKIP_WITHOUT_PIECE }, async () => {
  const pieces = await detectKernelPieces(clientOf(formMock(), { key: READ_KEY }));
  assert.deepEqual([...pieces].sort(), ['classCollectors', 'fieldConstraints', 'submitCollection']);
  const today = createMockServer({ schema: SCHEMA_WITHOUT_PIECE.replace(/\n {2}"Proposed kernel piece: the field collects[\s\S]*?constraints: FieldConstraints!\n/, '\n'), keys: [{ key: READ_KEY }] });
  assert.deepEqual([...(await detectKernelPieces(clientOf(today, { key: READ_KEY })))], []);
});

test('a site without submitCollection: KernelPieceMissingError from the schema answer, or before sending when pieces are known', async () => {
  const today = createMockServer({ schema: SCHEMA_WITHOUT_PIECE, site: mockSite() });
  const error = await submitCollection(clientOf(today), { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID }).catch((e: unknown) => e);
  assert.ok(error instanceof KernelPieceMissingError);
  assert.equal(error.piece, 'submitCollection');
  assert.equal(error.signature, KERNEL_PIECES.submitCollection);
  const client = fakeClient(async () => ok);
  await assert.rejects(submitCollection(client, { contentId: 50, form: FEEDBACK, values: FEEDBACK_VALID, pieces: new Set(['classCollectors']) }), KernelPieceMissingError);
  assert.equal(client.calls.length, 0);
  assert.doesNotThrow(() => requireKernelPiece(undefined, 'submitCollection', 'x'));
  assert.throws(() => requireKernelPiece(new Set(), ['submitCollection'], 'Sending'), /Sending is not available until the kernel offers submitCollection/);
});

test('submitCollection: checks in the browser first, variables only, never retried, CSRF header, safe redirects', async () => {
  const client = fakeClient(async () => ({ submitCollection: { status: 'UPDATED', collectionId: 9, redirectUrl: '//evil.example/x' } }));
  const invalid = await submitCollection(client, { contentId: 50, form: SIGNUP, values: {} }).catch((e: unknown) => e);
  assert.ok(invalid instanceof FormValidationError);
  assert.equal(invalid.source, 'client');
  assert.ok(invalid.fieldErrors['captcha'], 'a captcha form needs a token');
  assert.equal(client.calls.length, 0, 'nothing sent');
  const result = await submitCollection(client, {
    contentId: 50, form: SIGNUP, values: SIGNUP_VALID, captchaToken: 'tok', language: 'ger-DE', csrfToken: 'csrf-1', idempotencyKey: 'key-12345678', honeypot: '',
  });
  assert.deepEqual(result, { status: 'UPDATED', collectionId: 9, redirectUrl: '/' });
  const call = client.calls[0];
  assert.equal(call?.document, SUBMIT_COLLECTION);
  assert.deepEqual(Object.keys(call?.variables ?? {}).sort(), ['captchaToken', 'contentId', 'fields', 'idempotencyKey', 'language']);
  assert.deepEqual(call?.options, { mutation: true, headers: { 'X-CSRF-Token': 'csrf-1' }, meta: { component: 'exponentialcms-forms' } });
  await assert.rejects(submitCollection(client, { contentId: 0, form: FEEDBACK, values: FEEDBACK_VALID }), TypeError);
  const empty = fakeClient(async () => ({ submitCollection: null }));
  await assert.rejects(submitCollection(empty, { contentId: 5, form: FEEDBACK, values: FEEDBACK_VALID }), (e: unknown) => e instanceof FormSubmitError && e.code === 'server');
});

test('mapSubmitError: every failure of the client becomes a typed error', () => {
  const gql = (code: string, extensions: Record<string, unknown> = {}, message = 'x') => new ExponentialGraphQLError([{ message, extensions: { code, ...extensions } }], null, { requestId: 'r1' });
  const code = (error: unknown) => {
    const mapped = mapSubmitError(error);
    return mapped instanceof FormSubmitError ? mapped.code : mapped instanceof KernelPieceMissingError ? 'piece' : mapped instanceof FormValidationError ? 'fields' : mapped;
  };
  assert.equal(code(gql('VALIDATION', {}, 'Cannot query field "submitCollection" on type "Mutation".')), 'piece');
  assert.equal(code(gql('VALIDATION', {}, 'Unknown type "CollectionFieldInput".')), 'piece');
  assert.equal(code(gql('VALIDATION', {}, 'Variable "$x" got invalid value')), 'server');
  assert.equal(code(gql('BAD_USER_INPUT', { fieldErrors: [{ field: 'email', code: 'INVALID_EMAIL', message: 'm' }] })), 'fields');
  const odd = mapSubmitError(gql('BAD_USER_INPUT', { fieldErrors: [{ field: 'a', code: 'WHATEVER' }, { field: '__proto__', code: 'REQUIRED' }, { field: 'a', code: 'REQUIRED' }, null] }));
  assert.ok(odd instanceof FormValidationError);
  assert.deepEqual(Object.keys(odd.fieldErrors), ['a', '__proto__']);
  assert.deepEqual(odd.fieldErrors['a'], { field: 'a', code: 'INVALID_VALUE', message: 'The value is not valid.' });
  assert.equal(code(gql('BAD_USER_INPUT', { reason: 'already_collected' })), 'already_collected');
  assert.equal(code(gql('BAD_USER_INPUT', { reason: 'not_a_form' })), 'not_a_form');
  assert.equal(code(gql('BAD_USER_INPUT')), 'server');
  assert.equal(code(gql('FORBIDDEN', { reason: 'anonymous' })), 'anonymous_not_allowed');
  assert.equal(code(gql('FORBIDDEN')), 'forbidden');
  assert.equal(code(gql('NOT_FOUND')), 'not_found');
  assert.equal(code(gql('DISABLED')), 'disabled');
  const limited = mapSubmitError(gql('RATE_LIMITED', { retryAfter: 42 }));
  assert.ok(limited instanceof FormSubmitError);
  assert.deepEqual([limited.retryAfterSeconds, limited.requestId], [42, 'r1']);
  const http429 = mapSubmitError(new ExponentialRateLimitError(1500, 'r2'));
  assert.ok(http429 instanceof FormSubmitError);
  assert.equal(http429.retryAfterSeconds, 2);
  assert.equal(code(new ExponentialShieldChallengeError(429, 'r3')), 'shield_challenge');
  assert.equal(code(new ExponentialNetworkError(new Error('reset'))), 'network');
  assert.equal(code(new ExponentialTimeoutError(1000)), 'timeout');
  assert.equal(code(new ExponentialHttpError(403, 'Forbidden')), 'forbidden');
  assert.equal(code(new ExponentialHttpError(500, 'oops')), 'server');
  const other = new Error('mine');
  assert.equal(mapSubmitError(other), other);
  assert.equal(new FormSubmitError('forbidden', 'x').transient, false);
});

test('createCollectionSubmitter: passes the controller extras; the CSRF token may be read late', async () => {
  const client = fakeClient(async () => ok);
  const csrf: { token: string | undefined } = { token: undefined };
  const submit = createCollectionSubmitter(client, { contentId: 7, form: FEEDBACK, language: 'eng-GB', csrfToken: () => csrf.token });
  await submit(FEEDBACK_VALID, { honeypot: '', idempotencyKey: 'key-abcdefgh', captchaToken: undefined, signal: undefined });
  csrf.token = 'late';
  await submit({}, { honeypot: 'bot', idempotencyKey: 'key-abcdefgh', captchaToken: 'c', signal: new AbortController().signal });
  assert.deepEqual(client.calls[0]?.variables, { contentId: 7, fields: [
    { identifier: 'sender_name', value: 'Ada' }, { identifier: 'subject', value: 'Hello' }, { identifier: 'message', value: 'A question.' }, { identifier: 'email', value: 'ada@example.com' },
  ], language: 'eng-GB', idempotencyKey: 'key-abcdefgh' });
  assert.equal((client.calls[0]?.options as { headers?: unknown }).headers, undefined);
  assert.equal(client.calls[1]?.variables?.['honeypot'], 'bot', 'a bot is sent on unchecked, so the site answers it as a person');
  assert.deepEqual((client.calls[1]?.options as { headers?: unknown }).headers, { 'X-CSRF-Token': 'late' });
});

test('createIdempotencyKey: 22 characters of base64url, different every time', () => {
  const keys = new Set(Array.from({ length: 50 }, () => createIdempotencyKey()));
  assert.equal(keys.size, 50);
  for (const key of keys) assert.match(key, /^[A-Za-z0-9_-]{22}$/);
});

