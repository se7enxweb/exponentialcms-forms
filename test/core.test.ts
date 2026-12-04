import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KERNEL_MESSAGES,
  STOCK_COLLECTORS,
  characterCount,
  fieldOf,
  formFromClass,
  formsFromDescription,
  honeypotProps,
  initialValues,
  inputAttributes,
  inputValue,
  isKernelDate,
  isKernelEmail,
  parseFormData,
  toCollectionInput,
  toInputValue,
  validateField,
  validateForm,
  valueFromInput,
  type FormField,
} from '../src/index.js';
import { DESCRIPTION, FEEDBACK, SIGNUP, SIGNUP_VALID, STOCK_DESCRIPTION } from './fixtures.js';

function field(identifier: string): FormField {
  const found = fieldOf(SIGNUP, identifier);
  if (!found) throw new Error(identifier);
  return found;
}

test('formsFromDescription: collectors only, kinds and constraints, captcha out of the fields, unsupported with a warning', () => {
  const { forms, warnings } = formsFromDescription(DESCRIPTION);
  assert.deepEqual(forms.map((f) => f.classIdentifier), ['event_signup']);
  const signup = forms[0];
  assert.equal(signup?.captcha, 'hcaptcha');
  assert.deepEqual(signup?.fields.map((f) => [f.identifier, f.kind]), [
    ['full_name', 'text'], ['email', 'email'], ['notes', 'textarea'], ['seats', 'integer'], ['age', 'integer'], ['consent', 'checkbox'],
    ['newsletter', 'checkbox'], ['session', 'select'], ['topics', 'select'], ['day', 'date'], ['arrival', 'time'], ['leaving', 'datetime'],
    ['country', 'country'], ['answer', 'unsupported'],
  ]);
  assert.equal(field('full_name').maxLength, 20);
  assert.deepEqual([field('seats').min, field('seats').max], [1, 4]);
  assert.deepEqual([field('age').min, field('age').max], [18, null]);
  assert.equal(field('topics').multiple, true);
  assert.deepEqual(field('topics').options, [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: '3' }]);
  assert.equal(field('email').maxLength, null, 'constraints only where the kind has them');
  assert.deepEqual(warnings, ['event_signup.answer: the datatype ezoption cannot be sent over the API; shown as unsupported and never sent']);
});

test('formFromClass: a kernel without informationCollector uses named collectors, else the stock ones, else none', () => {
  assert.deepEqual(STOCK_COLLECTORS['feedback_form'], ['sender_name', 'subject', 'message', 'email']);
  assert.deepEqual(FEEDBACK.fields.map((f) => f.identifier), ['sender_name', 'subject', 'message', 'email']);
  const contact = STOCK_DESCRIPTION.classes[1];
  assert.ok(contact);
  assert.equal(formFromClass(contact).form, null, 'never guessed');
  const named = formFromClass(contact, { collectors: { ng_contact_form: ['sender_email', 'gdpr_consent', 'missing'] }, constraints: { 'ng_contact_form/sender_email': { maxLength: 5 } } });
  assert.deepEqual(named.form?.fields.map((f) => f.identifier), ['sender_email', 'gdpr_consent']);
  assert.deepEqual(named.warnings, ['ng_contact_form.missing: no such field in the description; left out']);
  const feedback = STOCK_DESCRIPTION.classes[0];
  assert.ok(feedback);
  assert.equal(formFromClass(feedback, { stockCollectors: false }).form, null);
  assert.equal(formFromClass(feedback, { captchaClasses: ['feedback_form'] }).form?.captcha, 'required');
  const unknown = formsFromDescription(STOCK_DESCRIPTION, { collectors: { nope: ['x'] } });
  assert.deepEqual(unknown.warnings, ['nope: no such class in the description; left out']);
});

test('the kernel rules: text, email, integer, checkbox, select, country, dates', () => {
  const code = (id: string, value: Parameters<typeof validateField>[1]) => validateField(field(id), value)?.code;
  assert.equal(code('full_name', '   '), 'REQUIRED');
  assert.equal(code('full_name', 'x'.repeat(21)), 'TOO_LONG');
  assert.equal(code('full_name', '𝄞'.repeat(20)), undefined, 'characters, not UTF-16 units');
  assert.equal(validateField(field('full_name'), 'x'.repeat(21))?.message, 'The input text is too long. The maximum number of characters allowed is 20.');
  assert.equal(code('full_name', 5), 'INVALID_VALUE');
  assert.equal(code('notes', ''), undefined);
  assert.equal(code('email', ''), 'REQUIRED');
  assert.equal(validateField(field('email'), '')?.message, KERNEL_MESSAGES.emailEmpty);
  assert.equal(code('email', 'ada@example'), 'INVALID_EMAIL');
  assert.equal(code('email', 'ada@example.com\r\nBcc: x@example.org'), 'INVALID_EMAIL');
  assert.equal(code('email', ' ada@example.com '), undefined);
  assert.equal(code('seats', null), 'REQUIRED');
  assert.equal(code('seats', 2.5), 'NOT_INTEGER');
  assert.equal(code('seats', Number.NaN), 'NOT_INTEGER');
  assert.equal(code('seats', '007'), 'OUT_OF_RANGE');
  assert.equal(code('seats', '3'), undefined);
  assert.equal(validateField(field('seats'), 9)?.message, 'The number is not within the required range 1 - 4');
  assert.equal(validateField(field('age'), 17)?.message, 'The number must be greater than 18');
  assert.equal(code('age', 2147483648), 'OUT_OF_RANGE');
  assert.equal(code('age', null), undefined);
  assert.equal(code('consent', false), 'REQUIRED');
  assert.equal(code('consent', 'yes'), 'INVALID_VALUE');
  assert.equal(code('newsletter', false), undefined);
  assert.equal(code('session', []), 'REQUIRED');
  assert.equal(code('session', [0, 1]), 'INVALID_VALUE');
  assert.equal(code('session', [7]), 'UNKNOWN_OPTION');
  assert.equal(code('session', 0), undefined, 'a single id counts as one');
  assert.equal(code('topics', [1, 2, 3]), undefined);
  assert.equal(code('country', ['de']), 'INVALID_VALUE');
  assert.equal(code('country', ['DE', 'FR']), 'INVALID_VALUE');
  assert.equal(code('day', ''), 'REQUIRED');
  assert.equal(code('day', '2026-13-01'), 'INVALID_DATE');
  assert.equal(code('arrival', '24:00'), 'INVALID_DATE');
  assert.equal(code('leaving', '2026-12-24 18:30'), 'INVALID_DATE');
  assert.equal(code('answer', 'anything'), undefined, 'unsupported fields are never checked or sent');
  assert.deepEqual(validateForm(SIGNUP, SIGNUP_VALID), {});
  assert.deepEqual(Object.keys(validateForm(SIGNUP, {})).sort(), ['consent', 'day', 'email', 'full_name', 'seats', 'session']);
  const german = { ...KERNEL_MESSAGES, required: 'Eingabe erforderlich.' };
  assert.equal(validateField(field('consent'), false, german)?.message, 'Eingabe erforderlich.');
});

test('predicates: characterCount, isKernelEmail, isKernelDate', () => {
  assert.equal(characterCount('naïve 𝄞'), 7);
  for (const good of ['ada@example.com', 'a.b+c@sub.example.org', '"quoted name"@example.com', 'x@[192.0.2.1]', 'x@192.0.2.1']) assert.equal(isKernelEmail(good), true, good);
  for (const bad of ['', 'ada', 'ada@', '@example.com', 'ada@example', 'ada@example.c', 'a..b@example.com', 'ada@example.com\n', 'ada @example.com']) assert.equal(isKernelEmail(bad), false, bad);
  assert.equal(isKernelDate('2028-02-29', 'date'), true);
  assert.equal(isKernelDate('2026-02-29', 'date'), false);
  assert.equal(isKernelDate('23:59', 'time'), true);
  assert.equal(isKernelDate('2026-01-01T00:00', 'datetime'), true);
  assert.equal(isKernelDate('2026-01-01', 'datetime'), false);
});

test('values: initial values with class defaults, the input format, and back', () => {
  const initial = initialValues(SIGNUP);
  assert.deepEqual(initial['topics'], [2]);
  assert.deepEqual([initial['full_name'], initial['seats'], initial['consent'], initial['session'], initial['country']], ['', null, false, [], []]);
  assert.deepEqual(toCollectionInput(SIGNUP, SIGNUP_VALID), [
    { identifier: 'full_name', value: 'Ada Lovelace' },
    { identifier: 'email', value: 'ada@example.com' },
    { identifier: 'notes', value: '' },
    { identifier: 'seats', value: '2' },
    { identifier: 'age', value: '' },
    { identifier: 'consent', value: '1' },
    { identifier: 'newsletter', value: '0' },
    { identifier: 'session', value: '0' },
    { identifier: 'topics', value: '1,2' },
    { identifier: 'day', value: '2026-12-24' },
    { identifier: 'arrival', value: '' },
    { identifier: 'leaving', value: '2026-12-24T18:30' },
    { identifier: 'country', value: 'DE' },
  ]);
  assert.equal(toInputValue(field('seats'), Number.NaN), 'NaN', 'an invalid number reaches the server as invalid, never as empty');
  assert.equal(toInputValue(field('email'), ' a@example.com '), 'a@example.com');
});

test('parseFormData: FormData, URLSearchParams and Qwik objects; checkboxes, lists, the honeypot and the captcha', () => {
  const data = new FormData();
  data.set('full_name', 'Ada');
  data.set('seats', '3');
  data.set('consent', 'on');
  data.append('topics[]', '1');
  data.append('topics[]', '3');
  data.set('session', '0');
  data.set('country', 'DE');
  data.set('exp_hp_website', '');
  data.set('h-captcha-response', 'token-1');
  data.set('unknown', 'ignored');
  data.set('notes', new Blob(['file']), 'notes.txt');
  const parsed = parseFormData(SIGNUP, data);
  assert.deepEqual([parsed.values['full_name'], parsed.values['seats'], parsed.values['consent'], parsed.values['topics'], parsed.values['session'], parsed.values['country'], parsed.values['notes']], ['Ada', 3, true, [1, 3], [0], ['DE'], '']);
  assert.equal(parsed.values['unknown'], undefined);
  assert.equal(parsed.honeypot, '');
  assert.equal(parsed.captchaToken, 'token-1');
  const params = parseFormData(SIGNUP, new URLSearchParams('seats=x&consent=0&exp_hp_website=spam'));
  assert.ok(Number.isNaN(params.values['seats']));
  assert.equal(params.values['consent'], false);
  assert.equal(params.honeypot, 'spam');
  const qwik = parseFormData(SIGNUP, { seats: '', topics: ['2'], consent: 'true', newsletter: true, age: 30 });
  assert.deepEqual([qwik.values['seats'], qwik.values['topics'], qwik.values['consent'], qwik.values['newsletter'], qwik.values['age']], [null, [2], true, true, 30]);
});

test('inputs: attributes per kind, values to show and to read, the honeypot', () => {
  assert.deepEqual(inputAttributes(field('full_name')), { name: 'full_name', id: 'exp-full_name', required: true, type: 'text', maxLength: 20 });
  assert.deepEqual(inputAttributes(field('seats'), 'f-'), { name: 'seats', id: 'f-seats', required: true, type: 'number', step: 1, inputMode: 'numeric', min: 1, max: 4 });
  assert.deepEqual(inputAttributes(field('email')), { name: 'email', id: 'exp-email', required: true, type: 'email', inputMode: 'email', autoComplete: 'email' });
  assert.deepEqual(inputAttributes(field('topics')), { name: 'topics', id: 'exp-topics', multiple: true });
  assert.equal(inputAttributes(field('leaving')).type, 'datetime-local');
  assert.deepEqual(inputValue(field('topics'), [1, 2]), { value: ['1', '2'] });
  assert.deepEqual(inputValue(field('session'), [0]), { value: '0' });
  assert.deepEqual(inputValue(field('consent'), true), { checked: true });
  assert.deepEqual(inputValue(field('seats'), Number.NaN), { value: '' });
  assert.deepEqual(valueFromInput(field('topics'), { value: '1', selectedOptions: [{ value: '1' }, { value: '3' }] }), [1, 3]);
  assert.deepEqual(valueFromInput(field('country'), { value: 'DE' }), ['DE']);
  assert.equal(valueFromInput(field('consent'), { value: 'on', checked: true }), true);
  assert.equal(valueFromInput(field('seats'), { value: '' }), null);
  assert.ok(Number.isNaN(valueFromInput(field('seats'), { value: '1e3' })));
  const hp = honeypotProps();
  assert.deepEqual([hp.name, hp.tabIndex, hp.autoComplete, hp['aria-hidden'], hp.style.left], ['exp_hp_website', -1, 'off', 'true', '-10000px']);
});
