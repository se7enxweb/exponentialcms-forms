// Runtime cases of @exponentialcms/forms: run by exponentialcms-ci's runtime matrix in Node.js, Bun, Deno and workerd
// against its echo server. They use the built package and nothing but each runtime's own fetch, FormData, Request,
// AbortSignal, crypto and btoa: the kernel's rules, posted forms, idempotency keys and sending through the client.
// ./generate is left out: it carries the CLI, which needs node:fs, so it does not load in workerd.
/* global fetch, FormData, Request, AbortSignal */
import { createClient } from '@exponentialcms/client';
import {
  FormSubmitError,
  createCollectionSubmitter,
  createFormController,
  createIdempotencyKey,
  formFromClass,
  parseFormData,
  submitCollection,
  toCollectionInput,
  validateForm,
} from '../../dist/esm/index.js';
import { createFormAction } from '../../dist/esm/qwik.js';

const { form } = formFromClass({
  identifier: 'event_signup',
  name: 'Event sign-up',
  fields: [
    { identifier: 'full_name', name: 'Full name', datatype: 'ezstring', required: true, informationCollector: true, constraints: { maxLength: 5 } },
    { identifier: 'email', name: 'Email', datatype: 'ezemail', required: true, informationCollector: true },
    { identifier: 'seats', name: 'Seats', datatype: 'ezinteger', required: true, informationCollector: true, constraints: { minValue: 1, maxValue: 4 } },
    { identifier: 'consent', name: 'I agree', datatype: 'ezboolean', required: true, informationCollector: true },
    { identifier: 'topics', name: 'Topics', datatype: 'ezselection', required: false, informationCollector: true, options: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }], constraints: { multiple: true } },
  ],
});
const VALID = { full_name: 'Ada', email: 'ada@example.com', seats: 2, consent: true, topics: [2] };
const SUCCESS = { submitCollection: { status: 'COLLECTED', collectionId: null, redirectUrl: '/thank-you' } };

const echoClient = (base, options = {}) => createClient({ url: base, siteaccess: 'site', retry: { attempts: 3, baseDelayMs: 10, maxDelayMs: 50 }, ...options });

/** A client whose answers come from the echo server over real HTTP; `seen` keeps what the server received. */
function recordingClient(base, options = {}) {
  const real = echoClient(base, options);
  const seen = [];
  return {
    seen,
    async request(document, variables, requestOptions) {
      const data = await real.request(document, variables, requestOptions);
      seen.push(data.echo);
      return SUCCESS;
    },
  };
}

export default [
  {
    name: 'the kernel rules: characters by code point, the e-mail pattern, integer ranges, control characters',
    async run({ assert }) {
      assert.deepEqual(validateForm(form, VALID), {});
      const errors = validateForm(form, { full_name: 'Ad😀😀😀', email: 'ada@example.com\nBcc: x@example.com', seats: 9, consent: false, topics: [7] });
      assert.equal(errors.full_name, undefined, 'five code points are five characters, not eight UTF-16 units');
      assert.equal(errors.email?.code, 'INVALID_EMAIL');
      assert.equal(errors.seats?.code, 'OUT_OF_RANGE');
      assert.equal(errors.consent?.code, 'REQUIRED');
      assert.equal(errors.topics?.code, 'UNKNOWN_OPTION');
      assert.equal(validateForm(form, { ...VALID, full_name: 'Ada Lovelace' }).full_name?.code, 'TOO_LONG');
      assert.ok(!JSON.stringify(errors).includes('Bcc'), 'an error carries a value');
    },
  },
  {
    name: 'parseFormData reads the runtime\'s own FormData, encoded and decoded by a Request',
    async run({ assert }) {
      const body = new FormData();
      body.set('full_name', 'Ada');
      body.set('email', 'ada@example.com');
      body.set('seats', '1 000');
      body.set('consent', '1');
      body.append('topics[]', '1');
      body.append('topics[]', '2');
      body.set('exp_hp_website', '');
      const posted = await new Request('https://www.example.com/contact', { method: 'POST', body }).formData();
      const { values, honeypot } = parseFormData(form, posted);
      assert.deepEqual(values, { full_name: 'Ada', email: 'ada@example.com', seats: 1000, consent: true, topics: [1, 2] });
      assert.equal(honeypot, '');
      assert.deepEqual(toCollectionInput(form, values).map((f) => f.identifier), ['full_name', 'email', 'seats', 'consent', 'topics']);
    },
  },
  {
    name: 'createIdempotencyKey: 128 random bits as 22 characters of base64url (crypto.getRandomValues, btoa)',
    async run({ assert }) {
      const keys = new Set(Array.from({ length: 50 }, () => createIdempotencyKey()));
      assert.equal(keys.size, 50);
      for (const key of keys) assert.match(key, /^[A-Za-z0-9_-]{22}$/);
    },
  },
  {
    name: 'submitCollection sends the values as variables of a POST, never in the document, and follows a safe redirect',
    async run({ base, assert }) {
      const client = recordingClient(base);
      const key = createIdempotencyKey();
      const result = await submitCollection(client, { contentId: 142, form, values: VALID, idempotencyKey: key, honeypot: '' });
      assert.deepEqual(result, { status: 'COLLECTED', collectionId: null, redirectUrl: '/thank-you' });
      const [sent] = client.seen;
      assert.match(sent.query, /^mutation SubmitCollection\(/);
      assert.ok(!sent.query.includes('ada@example.com'), 'a value was pasted into the document');
      assert.equal(sent.variables.contentId, 142);
      assert.equal(sent.variables.idempotencyKey, key);
      assert.equal(sent.variables.honeypot, undefined, 'an empty honeypot is not sent');
      assert.deepEqual(sent.variables.fields, toCollectionInput(form, VALID));
    },
  },
  {
    name: 'a 503 is a transient FormSubmitError, and the mutation is sent once (never retried)',
    async run({ base, assert }) {
      await fetch(`${base}/log/reset`, { method: 'POST' });
      const client = echoClient(base, { headers: { 'X-Echo-Status': '503' } });
      const error = await assert.rejects(() => submitCollection(client, { contentId: 142, form, values: VALID }), (e) => e instanceof FormSubmitError);
      assert.equal(error.code, 'server');
      assert.equal(error.transient, true);
      const log = await (await fetch(`${base}/log`)).json();
      assert.equal(log.filter((r) => r.path === '/api/graphql').length, 1);
    },
  },
  {
    name: 'the caller\'s AbortSignal stops a slow submit with FormSubmitError (aborted or timeout)',
    async run({ base, assert }) {
      const client = echoClient(base, { headers: { 'X-Echo-Delay': '3000' } });
      const started = Date.now();
      const error = await assert.rejects(
        () => submitCollection(client, { contentId: 142, form, values: VALID, signal: AbortSignal.timeout(150) }),
        (e) => e instanceof FormSubmitError,
      );
      assert.ok(error.code === 'aborted' || error.code === 'timeout', `code ${error.code}`);
      assert.equal(error.transient, true);
      assert.ok(Date.now() - started < 2500, 'the signal did not stop the request in time');
    },
  },
  {
    name: 'the form controller sends once with createCollectionSubmitter and keeps the key for a repeat',
    async run({ base, assert }) {
      const client = recordingClient(base);
      const controller = createFormController(form, { submit: createCollectionSubmitter(client, { contentId: 142, form }) });
      for (const [k, v] of Object.entries(VALID)) controller.setValue(k, v);
      const [a, b] = await Promise.all([controller.submit(), controller.submit()]);
      assert.equal(a, b, 'a second submit while one runs is the same submit');
      assert.equal(a.status, 'success');
      assert.equal(client.seen.length, 1);
      assert.match(client.seen[0].variables.idempotencyKey, /^[A-Za-z0-9_-]{22}$/);
    },
  },
  {
    name: 'the Qwik action reads a posted FormData, refuses invalid fields without their values, and sends valid ones',
    async run({ base, assert }) {
      const client = recordingClient(base);
      const send = createFormAction(form, { client, contentId: 142 });
      const bad = new FormData();
      bad.set('email', 'not an address');
      let status = 0;
      const refused = await send(bad, { fail: (s, data) => { status = s; return data; } });
      assert.equal(refused.ok, false);
      assert.equal(status, 400);
      assert.equal(refused.fieldErrors.email.code, 'INVALID_EMAIL');
      assert.ok(!JSON.stringify(refused).includes('not an address'), 'a failure carries a value');
      assert.equal(client.seen.length, 0);
      const good = new FormData();
      for (const [k, v] of [['full_name', 'Ada'], ['email', 'ada@example.com'], ['seats', '2'], ['consent', '1'], ['exp_idempotency_key', 'abcdefgh12345678']]) good.set(k, v);
      const sent = await send(good);
      assert.deepEqual(sent, { ok: true, status: 'COLLECTED', redirectUrl: '/thank-you' });
      assert.equal(client.seen[0].variables.idempotencyKey, 'abcdefgh12345678');
    },
  },
];
