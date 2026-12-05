import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formFromContract, parseFormData, submitContractForm, toContractValues, validateForm, type ContractFormDefinition } from '../src/index.js';

const DEFINITION: ContractFormDefinition = {
  nodeId: 60,
  objectId: 50,
  name: 'Contact',
  classIdentifier: 'feedback_form',
  anonymous: true,
  handling: 'multiple',
  apiSubmittable: true,
  fields: [
    { identifier: 'sender_name', name: 'Name', type: 'ezstring', required: true, supported: true, choices: [] },
    { identifier: 'email', name: 'Email', type: 'ezemail', required: true, supported: true, choices: [] },
    { identifier: 'age', name: 'Age', type: 'ezinteger', required: false, supported: true, choices: [] },
    { identifier: 'consent', name: 'Consent', type: 'ezboolean', required: false, supported: true, choices: [] },
    { identifier: 'topic', name: 'Topic', type: 'ezoption', required: false, supported: true, choices: [{ id: 3, value: 'Sales' }] },
    { identifier: 'file', name: 'File', type: 'ezbinaryfile', required: false, supported: false, choices: [] },
  ],
};

test('formFromContract: the fields it can render and send, never one the definition leaves out', () => {
  const { form, reason } = formFromContract(DEFINITION);
  assert.equal(reason, null);
  assert.deepEqual(form?.fields.map((f) => `${f.identifier}:${f.kind}`), ['sender_name:text', 'email:email', 'age:integer', 'consent:checkbox', 'topic:select']);
  assert.deepEqual(form?.fields.find((f) => f.identifier === 'topic')?.options, [{ id: 3, name: 'Sales' }]);
  assert.equal(form?.fields.some((f) => f.identifier === 'recipient'), false);
});

test('formFromContract: fail closed (not apiSubmittable, a required field it cannot send or the app hides)', () => {
  assert.deepEqual(formFromContract({ ...DEFINITION, apiSubmittable: false }), { form: null, reason: 'not_api_submittable' });
  const float = { ...DEFINITION, fields: [...DEFINITION.fields, { identifier: 'amount', name: 'Amount', type: 'ezfloat', required: true, supported: true, choices: [] }] };
  assert.equal(formFromContract(float).reason, 'unsupported_required');
  assert.equal(formFromContract(DEFINITION, { hiddenFields: ['*/email'] }).reason, 'hidden_required');
  assert.equal(formFromContract(DEFINITION, { hiddenFields: ['feedback_form/age'] }).form?.fields.some((f) => f.identifier === 'age'), false);
});

test('toContractValues: the contract format, only fields of the form', () => {
  const { form } = formFromContract(DEFINITION);
  assert.ok(form);
  const posted = new URLSearchParams('sender_name=Ada&email=ada%40example.com&age=42&consent=1&topic=3&recipient=evil%40example.com');
  const { values } = parseFormData(form, posted);
  assert.deepEqual(validateForm(form, values), {});
  assert.deepEqual(toContractValues(form, values), { sender_name: 'Ada', email: 'ada@example.com', age: 42, consent: true, topic: 3 });
  assert.deepEqual(toContractValues(form, {}), { sender_name: '', email: '', age: '', consent: false, topic: '' });
});

test('submitContractForm: a success, and the problems of the site mapped without values', async () => {
  const { form } = formFromContract(DEFINITION);
  assert.ok(form);
  const sent: unknown[] = [];
  const okApi = { formsSubmit: async (p: { nodeId: number; values: Record<string, unknown> }) => (sent.push(p), { collectionId: 7, handling: 'multiple', mailSent: true }) };
  assert.deepEqual(await submitContractForm(okApi, 60, form, { sender_name: 'Ada', email: 'ada@example.com' }), { ok: true, collectionId: 7, handling: 'multiple', mailSent: true });
  assert.equal((sent[0] as { nodeId: number }).nodeId, 60);
  const failing = (status: number, problem: unknown) => ({
    formsSubmit: async () => {
      throw Object.assign(new Error('refused'), { status, problem });
    },
  });
  const invalid = await submitContractForm(failing(422, { code: 'invalid', errors: [{ field: 'email', message: 'The email address is not valid.' }, { field: 'nope', message: 'x' }] }), 60, form, {});
  assert.deepEqual(invalid, { ok: false, code: 'invalid', status: 422, fieldErrors: [{ field: 'email', code: 'INVALID_VALUE', message: 'The email address is not valid.' }] });
  assert.equal((await submitContractForm(failing(409, { code: 'not_api_submittable' }), 60, form, {})).ok === false && 'not_api_submittable', 'not_api_submittable');
  // a field the site does not offer (hidden after the form was read): UNKNOWN_FIELD, a fixed message, only the form's fields
  const unknown = await submitContractForm(failing(422, { code: 'unknown_field', errors: [{ field: 'email', message: 'x-zz9' }, { field: 'recipient', message: 'y' }] }), 60, form, {});
  assert.deepEqual(unknown, { ok: false, code: 'unknown_field', status: 422, fieldErrors: [{ field: 'email', code: 'UNKNOWN_FIELD', message: 'This field cannot be sent any more: please reload the page.' }] });
  const limited = await submitContractForm(failing(429, { code: 'rate_limited' }), 60, form, {});
  assert.equal(limited.ok ? '' : limited.code, 'rate_limited');
  const strange = await submitContractForm(failing(500, { code: 'something' }), 60, form, {});
  assert.equal(strange.ok ? '' : strange.code, 'error');
  const network = await submitContractForm({ formsSubmit: async () => { throw new TypeError('fetch failed'); } }, 60, form, {});
  assert.equal(network.ok ? '' : network.code, 'network');
});
