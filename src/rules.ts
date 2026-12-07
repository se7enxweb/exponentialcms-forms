/**
 * The kernel's validation rules for collected values (`validateCollectionAttributeHTTPInput()` of each datatype),
 * mirrored for the browser. The server checks everything again; these rules only spare the visitor a round trip.
 */

import type { FieldKind, FormDefinition, FormField } from './definition.js';

/**
 * The value of a field: text kinds a string, integer a number (null: empty), checkbox a boolean, select option ids, country codes.
 *
 * @example
 * ```ts
 * import type { FieldValue } from '@exponentialcms/forms';
 *
 * const answers: FieldValue[] = ['ada@example.com', 42, true, [2, 5], ['DE', 'NO'], null];
 * ```
 */
export type FieldValue = string | number | boolean | null | readonly number[] | readonly string[];

/**
 * The values of a form by field identifier.
 *
 * @example
 * ```ts
 * import { validateForm, type FormValues } from '@exponentialcms/forms';
 *
 * const entered: FormValues = { email: 'ada@example.com', age: 42, newsletter: true, topics: [2, 5] };
 * const errors = validateForm(form, entered);
 * ```
 */
export type FormValues = Readonly<Record<string, FieldValue>>;

/**
 * Why a field is refused: the codes the proposed `submitCollection` answers in `extensions.fieldErrors`.
 *
 * @example
 * ```ts
 * import { validateForm, type FieldErrorCode } from '@exponentialcms/forms';
 *
 * const codes: FieldErrorCode[] = Object.values(validateForm(form, values)).map((e) => e.code);
 * ```
 */
export type FieldErrorCode =
  | 'REQUIRED'
  | 'TOO_LONG'
  | 'INVALID_EMAIL'
  | 'NOT_INTEGER'
  | 'OUT_OF_RANGE'
  | 'UNKNOWN_OPTION'
  | 'INVALID_DATE'
  | 'INVALID_VALUE'
  | 'UNKNOWN_FIELD'
  | 'NOT_COLLECTOR'
  | 'CAPTCHA';

/**
 * A refused field: its identifier, the code and a message for the visitor. Never the value.
 *
 * @example
 * ```ts
 * import { fieldOf, validateField, type FieldError } from '@exponentialcms/forms';
 *
 * const email = fieldOf(form, 'email');
 * const error: FieldError | undefined = email ? validateField(email, 'not an address') : undefined;
 * console.log(error?.code, error?.message); // INVALID_EMAIL, and the kernel's message
 * ```
 */
export interface FieldError {
  readonly field: string;
  readonly code: FieldErrorCode;
  readonly message: string;
}

/**
 * A record's own value for a key, or undefined: `own(errors, 'constructor')` is never Object's constructor.
 *
 * @example
 * ```ts
 * import { own } from '@exponentialcms/forms';
 *
 * own(state.errors, 'email')?.message;
 * declare const state: import('@exponentialcms/forms').FormState;
 * ```
 */
export function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * Field errors by field identifier (`captcha` for the captcha).
 *
 * @example
 * ```ts
 * import { validateForm, type FieldErrors } from '@exponentialcms/forms';
 *
 * const errors: FieldErrors = validateForm(form, values);
 * for (const [field, error] of Object.entries(errors)) console.log(field, error.message);
 * ```
 */
export type FieldErrors = Readonly<Record<string, FieldError>>;

/**
 * The messages of the kernel (kernel/classes/datatypes), in American English. Replace them for another language by
 * passing `messages` to {@link validateField}.
 *
 * @example
 * ```ts
 * import { KERNEL_MESSAGES, validateField } from '@exponentialcms/forms';
 *
 * const german = { ...KERNEL_MESSAGES, required: 'Eingabe erforderlich.' };
 * validateField(field, '', german)?.message;
 * declare const field: import('@exponentialcms/forms').FormField;
 * ```
 */
export const KERNEL_MESSAGES = {
  required: 'Input required.',
  emailEmpty: 'The email address is empty.',
  emailInvalid: 'The email address is not valid.',
  tooLong: 'The input text is too long. The maximum number of characters allowed is %1.',
  notInteger: 'The input is not a valid integer.',
  range: 'The number is not within the required range %1 - %2',
  rangeMin: 'The number must be greater than %1',
  rangeMax: 'The number must be less than %1',
  unknownOption: 'The option does not exist.',
  oneOption: 'Only one option may be chosen.',
  dateMissing: 'Missing date input.',
  dateInvalid: 'The date is not valid.',
  invalidValue: 'The value is not valid.',
  unsupported: 'This field cannot be sent from here.',
  captcha: 'The captcha was not solved.',
};

/**
 * The messages of the browser's check by name (the type of {@link KERNEL_MESSAGES}): replace them for another language.
 *
 * @example
 * ```ts
 * import { KERNEL_MESSAGES, validateForm, type KernelMessages } from '@exponentialcms/forms';
 *
 * const french: KernelMessages = { ...KERNEL_MESSAGES, required: 'Ce champ est obligatoire.' };
 * const errors = validateForm(form, values, french);
 * ```
 */
export type KernelMessages = typeof KERNEL_MESSAGES;

const INT_MIN = -2147483648;
/**
 * The most characters one value may have: the cap of the proposed submitCollection (the kernel's column is a
 * longtext; the API piece caps each value so one request cannot carry megabytes).
 *
 * @example
 * ```ts
 * import { MAX_VALUE_LENGTH, characterCount } from '@exponentialcms/forms';
 *
 * const tooLong = characterCount(message) > MAX_VALUE_LENGTH;
 * declare const message: string;
 * ```
 */
export const MAX_VALUE_LENGTH = 65535;
const INT_MAX = 2147483647;
// eZMail::REGEXP, anchored: a dot-atom or quoted local part, a domain with a TLD of 2+ letters, or an IPv4 address
const EMAIL =
  /^(("[^"\f\n\r\t\v\b]+")|([A-Za-z0-9_!#$%&'*+\-~/^`|{}]+(\.[A-Za-z0-9_!#$%&'*+\-~/^`|{}]+)*))@((\[(((25[0-5])|(2[0-4][0-9])|([0-1]?[0-9]?[0-9]))\.){3}((25[0-5])|(2[0-4][0-9])|([0-1]?[0-9]?[0-9]))\])|((((25[0-5])|(2[0-4][0-9])|([0-1]?[0-9]?[0-9]))\.){3}((25[0-5])|(2[0-4][0-9])|([0-1]?[0-9]?[0-9])))|((([A-Za-z0-9-])+\.)+[A-Za-z-]{2,}))$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1F\x7F]/;

/**
 * The number of characters of a text as the kernel counts them (code points, not UTF-16 units).
 *
 * @example
 * ```ts
 * import { characterCount } from '@exponentialcms/forms';
 *
 * characterCount('naïve 𝄞'); // 7
 * ```
 */
export function characterCount(text: string): number {
  return Array.from(text).length;
}

/**
 * Whether an address passes the kernel's check (`eZMail::validate()` and no control character).
 *
 * @example
 * ```ts
 * import { isKernelEmail } from '@exponentialcms/forms';
 *
 * isKernelEmail('ada@example.com');          // true
 * isKernelEmail('ada@example.com\nBcc: x'); // false
 * ```
 */
export function isKernelEmail(address: string): boolean {
  return !CONTROL.test(address) && EMAIL.test(address);
}

/**
 * Whether a text is a real date (`YYYY-MM-DD`), time (`HH:MM`) or date and time (`YYYY-MM-DDTHH:MM`).
 *
 * @example
 * ```ts
 * import { isKernelDate } from '@exponentialcms/forms';
 *
 * isKernelDate('2028-02-29', 'date'); // true
 * isKernelDate('2026-02-29', 'date'); // false
 * ```
 */
export function isKernelDate(text: string, kind: 'date' | 'time' | 'datetime'): boolean {
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/;
  if (kind === 'time') return time.test(text);
  const [day, clock] = kind === 'datetime' ? text.split('T') : [text, undefined];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  if (!m) return false;
  if (kind === 'datetime' && !time.test(clock ?? '')) return false;
  // as PHP's checkdate(): years 1 to 9999 here (four digits), no year 0; no Date, which reads 0-99 as 1900-1999
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1 || mo < 1 || mo > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] ?? 0;
  return d <= days;
}

function fill(message: string, ...values: (number | null)[]): string {
  return values.reduce<string>((out, v, i) => out.replace(`%${i + 1}`, v === null ? '' : String(v)), message);
}

function error(field: FormField, code: FieldErrorCode, message: string): FieldError {
  return { field: field.identifier, code, message };
}

function textOf(value: FieldValue | undefined): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return '';
}

function listOf<T extends number | string>(value: FieldValue | undefined): T[] {
  if (Array.isArray(value)) return [...(value as T[])];
  if (typeof value === 'number' || (typeof value === 'string' && value !== '')) return [value as T];
  return [];
}

/**
 * Checks one value by the kernel's rule for the field's datatype. Returns the error, or undefined when the value
 * may be sent.
 *
 * @example
 * ```ts
 * import { validateField } from '@exponentialcms/forms';
 *
 * validateField(emailField, 'not an address')?.code; // 'INVALID_EMAIL'
 * declare const emailField: import('@exponentialcms/forms').FormField;
 * ```
 */
export function validateField(field: FormField, value: FieldValue | undefined, messages: KernelMessages = KERNEL_MESSAGES): FieldError | undefined {
  switch (field.kind) {
    case 'text':
    case 'textarea': {
      if (value !== undefined && value !== null && typeof value !== 'string') return error(field, 'INVALID_VALUE', messages.invalidValue);
      const text = textOf(value);
      if (text.trim() === '') return field.required ? error(field, 'REQUIRED', messages.required) : undefined;
      const max = Math.min(field.maxLength ?? MAX_VALUE_LENGTH, MAX_VALUE_LENGTH);
      if (characterCount(text) > max) return error(field, 'TOO_LONG', fill(messages.tooLong, max));
      return undefined;
    }
    case 'email': {
      const text = textOf(value).trim();
      if (text === '') return field.required ? error(field, 'REQUIRED', messages.emailEmpty) : undefined;
      return isKernelEmail(text) ? undefined : error(field, 'INVALID_EMAIL', messages.emailInvalid);
    }
    case 'integer': {
      // the kernel removes spaces from a posted number (postedNumber): "1 000" is 1000
      const text = typeof value === 'number' ? (Number.isInteger(value) ? String(value) : 'x') : textOf(value).replace(/ /g, '');
      if (value === null || value === undefined || text === '') return field.required ? error(field, 'REQUIRED', messages.required) : undefined;
      if (!/^-?[0-9]+$/.test(text)) return error(field, 'NOT_INTEGER', messages.notInteger);
      const n = Number(text);
      if (n < INT_MIN || n > INT_MAX) return error(field, 'OUT_OF_RANGE', fill(messages.range, INT_MIN, INT_MAX));
      if ((field.min !== null && n < field.min) || (field.max !== null && n > field.max)) {
        const message = field.min !== null && field.max !== null ? fill(messages.range, field.min, field.max) : field.min !== null ? fill(messages.rangeMin, field.min) : fill(messages.rangeMax, field.max);
        return error(field, 'OUT_OF_RANGE', message);
      }
      return undefined;
    }
    case 'checkbox':
      if (value !== undefined && value !== null && typeof value !== 'boolean') return error(field, 'INVALID_VALUE', messages.invalidValue);
      return field.required && value !== true ? error(field, 'REQUIRED', messages.required) : undefined;
    case 'select': {
      const ids = listOf<number>(value).map(Number);
      if (ids.some((id) => !field.options.some((o) => o.id === id))) return error(field, 'UNKNOWN_OPTION', messages.unknownOption);
      if (ids.length > 1 && !field.multiple) return error(field, 'INVALID_VALUE', messages.oneOption);
      return ids.length === 0 && field.required ? error(field, 'REQUIRED', messages.required) : undefined;
    }
    case 'country': {
      const codes = listOf<string>(value).map(String);
      if (codes.some((c) => !/^[A-Z]{2}$/.test(c))) return error(field, 'INVALID_VALUE', messages.invalidValue);
      if (codes.length > 1 && !field.multiple) return error(field, 'INVALID_VALUE', messages.oneOption);
      return codes.length === 0 && field.required ? error(field, 'REQUIRED', messages.required) : undefined;
    }
    case 'date':
    case 'time':
    case 'datetime': {
      const text = textOf(value).trim();
      if (text === '') return field.required ? error(field, 'REQUIRED', messages.dateMissing) : undefined;
      return isKernelDate(text, field.kind) ? undefined : error(field, 'INVALID_DATE', messages.dateInvalid);
    }
    case 'unsupported':
      return undefined;
  }
}

/**
 * Checks every field of a form; returns the errors by field identifier (empty when the form may be sent).
 *
 * @example
 * ```ts
 * import { validateForm } from '@exponentialcms/forms';
 *
 * const errors = validateForm(contact, { sender_name: '', email: 'ada@example.com' });
 * Object.keys(errors); // ['sender_name', ...]
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export function validateForm(form: FormDefinition, values: FormValues, messages: KernelMessages = KERNEL_MESSAGES): FieldErrors {
  const errors: Record<string, FieldError> = {};
  for (const field of form.fields) {
    const found = validateField(field, own(values, field.identifier), messages);
    if (found) errors[field.identifier] = found;
  }
  return errors;
}

function emptyValue(kind: FieldKind): FieldValue {
  switch (kind) {
    case 'integer':
      return null;
    case 'checkbox':
      return false;
    case 'select':
      return [] as number[];
    case 'country':
      return [] as string[];
    default:
      return '';
  }
}

/**
 * The value a field starts with: its default value when the class has one, else empty.
 *
 * @example
 * ```ts
 * import { initialValues } from '@exponentialcms/forms';
 *
 * initialValues(contact); // { sender_name: '', subject: '', message: '', email: '' }
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export function initialValues(form: FormDefinition): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {};
  for (const field of form.fields) {
    values[field.identifier] = field.defaultValue === null ? emptyValue(field.kind) : fromInputValue(field, field.defaultValue);
  }
  return values;
}

/** A value of the input format of `submitCollection` read back as a field value. */
/**
 * An integer as the kernel reads a posted one: spaces removed (`1 000` is 1000); null when empty, NaN when it is no
 * integer (so the check says so).
 *
 * @example
 * ```ts
 * import { integerOf } from '@exponentialcms/forms';
 *
 * integerOf('1 000'); // 1000
 * integerOf(''); // null
 * integerOf('1.5'); // NaN: the check answers NOT_INTEGER
 * ```
 */
export function integerOf(text: string | undefined): number | null {
  const compact = (text ?? '').replace(/ /g, '');
  if (compact === '') return null;
  return /^-?[0-9]+$/.test(compact) ? Number(compact) : Number.NaN;
}

function fromInputValue(field: FormField, text: string): FieldValue {
  switch (field.kind) {
    case 'integer':
      return integerOf(text) ?? null;
    case 'checkbox':
      return text === '1';
    case 'select':
      return text === '' ? [] : text.split(',').map((p) => Number(p.trim())).filter((n) => Number.isInteger(n));
    case 'country':
      return text === '' ? [] : text.split(',').map((p) => p.trim());
    default:
      return text;
  }
}

/**
 * One value in the input format of `submitCollection`: text as typed; integer digits; boolean `1`/`0`; selection
 * the option ids joined by commas; country the codes joined by commas; date, time and datetime as given.
 *
 * @example
 * ```ts
 * import { toInputValue } from '@exponentialcms/forms';
 *
 * toInputValue(topicsField, [2, 5]); // '2,5'
 * declare const topicsField: import('@exponentialcms/forms').FormField;
 * ```
 */
export function toInputValue(field: FormField, value: FieldValue | undefined): string {
  switch (field.kind) {
    case 'checkbox':
      return value === true ? '1' : '0';
    case 'integer':
      return value === null || value === undefined ? '' : typeof value === 'number' ? (Number.isFinite(value) ? String(value) : 'NaN') : textOf(value).replace(/ /g, '');
    case 'select':
    case 'country':
      return listOf<number | string>(value).map(String).join(',');
    case 'email':
      return textOf(value).trim();
    default:
      return textOf(value);
  }
}

/**
 * A field value of `submitCollection`.
 *
 * @example
 * ```ts
 * import { toCollectionInput, type CollectionFieldInput } from '@exponentialcms/forms';
 *
 * const fields: CollectionFieldInput[] = toCollectionInput(form, values); // [{ identifier: 'email', value: 'ada@example.com' }, ...]
 * ```
 */
export interface CollectionFieldInput {
  identifier: string;
  value: string;
}

/**
 * The `fields` argument of `submitCollection` for a form's values. Unsupported fields are never sent.
 *
 * @example
 * ```ts
 * import { toCollectionInput } from '@exponentialcms/forms';
 *
 * toCollectionInput(contact, { email: 'ada@example.com', newsletter: true });
 * // [{ identifier: 'email', value: 'ada@example.com' }, { identifier: 'newsletter', value: '1' }]
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export function toCollectionInput(form: FormDefinition, values: FormValues): CollectionFieldInput[] {
  return form.fields.filter((f) => f.kind !== 'unsupported').map((f) => ({ identifier: f.identifier, value: toInputValue(f, own(values, f.identifier)) }));
}

/**
 * What a posted form holds: a `FormData`, `URLSearchParams`, or a plain object (Qwik's parsed form data).
 *
 * @example
 * ```ts
 * import { parseFormData, type PostedForm } from '@exponentialcms/forms';
 *
 * const posted: PostedForm = await request.formData();
 * const { values: received, honeypot } = parseFormData(form, posted);
 * ```
 */
export type PostedForm = FormData | URLSearchParams | Readonly<Record<string, unknown>>;

function postedAll(form: PostedForm, name: string): string[] {
  if (typeof (form as FormData).getAll === 'function') {
    const all = (form as FormData).getAll(name).concat((form as FormData).getAll(`${name}[]`));
    return all.filter((v): v is string => typeof v === 'string');
  }
  const record = form as Readonly<Record<string, unknown>>;
  const value = record[name] ?? record[`${name}[]`];
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return list.filter((v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean').map(String);
}

/**
 * Reads the values of a posted form (a server action, a Web `Request`'s `formData()`): checkboxes are checked by
 * `1`, `on` or `true`; selections and countries take every value of their name (also `name[]`). Files and unknown
 * names are ignored. `honeypot` is the value of the honeypot field.
 *
 * @example
 * ```ts
 * import { parseFormData } from '@exponentialcms/forms';
 *
 * export async function POST(request: Request) {
 *   const { values, honeypot } = parseFormData(contact, await request.formData());
 *   return Response.json({ ok: honeypot === '', values: Object.keys(values) });
 * }
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export function parseFormData(form: FormDefinition, posted: PostedForm, honeypotName = HONEYPOT_FIELD): { values: Record<string, FieldValue>; honeypot: string; captchaToken: string | undefined } {
  const values: Record<string, FieldValue> = {};
  for (const field of form.fields) {
    const all = postedAll(posted, field.identifier);
    const first = all[0];
    switch (field.kind) {
      case 'checkbox':
        values[field.identifier] = first !== undefined && ['1', 'on', 'true'].includes(first.toLowerCase());
        break;
      case 'integer':
        values[field.identifier] = integerOf(first);
        break;
      case 'select':
        values[field.identifier] = all.filter((v) => v !== '').map((v) => (/^-?[0-9]+$/.test(v) ? Number(v) : Number.NaN));
        break;
      case 'country':
        values[field.identifier] = all.filter((v) => v !== '');
        break;
      default:
        values[field.identifier] = first ?? '';
    }
  }
  const captcha = postedAll(posted, 'h-captcha-response')[0] ?? postedAll(posted, 'g-recaptcha-response')[0] ?? postedAll(posted, 'captchaToken')[0];
  return { values, honeypot: postedAll(posted, honeypotName)[0] ?? '', captchaToken: captcha === '' ? undefined : captcha };
}

/**
 * The name of the honeypot field: a text field a person never sees or fills. A bot that fills it is answered as a
 * person is, and nothing is stored (by the proposed `submitCollection`).
 *
 * @example
 * ```ts
 * import { HONEYPOT_FIELD } from '@exponentialcms/forms';
 *
 * const filled = (await request.formData()).get(HONEYPOT_FIELD); // a person leaves it empty
 * ```
 */
export const HONEYPOT_FIELD = 'exp_hp_website';

/**
 * The attributes of the honeypot input: off-screen, out of the tab order, hidden from assistive technology, never
 * auto-filled. Render it as a text input inside the form.
 *
 * @example
 * ```ts
 * import { honeypotProps } from '@exponentialcms/forms';
 *
 * const props = honeypotProps(); // { name: 'exp_hp_website', type: 'text', tabIndex: -1, autoComplete: 'off', 'aria-hidden': 'true', style: { ... } }
 * ```
 */
export function honeypotProps(name = HONEYPOT_FIELD): {
  name: string;
  type: 'text';
  tabIndex: -1;
  autoComplete: 'off';
  'aria-hidden': 'true';
  style: { position: 'absolute'; left: '-10000px'; width: '1px'; height: '1px'; overflow: 'hidden' };
} {
  return {
    name,
    type: 'text',
    tabIndex: -1,
    autoComplete: 'off',
    'aria-hidden': 'true',
    style: { position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' },
  };
}

/**
 * The HTML attributes a field's input carries (type, required, limits), framework-neutral.
 *
 * @example
 * ```ts
 * import { fieldOf, inputAttributes, type InputAttributes } from '@exponentialcms/forms';
 *
 * const email = fieldOf(form, 'email');
 * const attributes: InputAttributes | undefined = email ? inputAttributes(email) : undefined; // { name: 'email', id: 'exp-email', type: 'email', ... }
 * ```
 */
export interface InputAttributes {
  name: string;
  id: string;
  type?: 'text' | 'email' | 'number' | 'checkbox' | 'date' | 'time' | 'datetime-local';
  required?: boolean;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number;
  multiple?: boolean;
  inputMode?: 'numeric' | 'email';
  autoComplete?: string;
}

const AUTOCOMPLETE: Readonly<Record<string, string>> = {
  email: 'email',
  sender_email: 'email',
  sender_name: 'name',
  first_name: 'given-name',
  sender_first_name: 'given-name',
  last_name: 'family-name',
  sender_last_name: 'family-name',
  phone: 'tel',
  company: 'organization',
};

/**
 * The attributes of a field's input for native HTML forms (any framework): `type`, `required`, `maxLength`, `min`,
 * `max`, `multiple`, `autoComplete`. `textarea`, `select` and `country` have no `type`: render a textarea or a
 * select. The id is `<prefix><identifier>`.
 *
 * @example
 * ```ts
 * import { inputAttributes } from '@exponentialcms/forms';
 *
 * inputAttributes(emailField); // { name: 'email', id: 'exp-email', type: 'email', required: true, inputMode: 'email', autoComplete: 'email' }
 * declare const emailField: import('@exponentialcms/forms').FormField;
 * ```
 */
export function inputAttributes(field: FormField, idPrefix = 'exp-'): InputAttributes {
  const out: InputAttributes = { name: field.identifier, id: `${idPrefix}${field.identifier}` };
  if (field.required && field.kind !== 'unsupported') out.required = true;
  switch (field.kind) {
    case 'text':
      out.type = 'text';
      if (field.maxLength !== null) out.maxLength = field.maxLength;
      break;
    case 'email':
      out.type = 'email';
      out.inputMode = 'email';
      break;
    case 'integer':
      out.type = 'number';
      out.step = 1;
      out.inputMode = 'numeric';
      if (field.min !== null) out.min = field.min;
      if (field.max !== null) out.max = field.max;
      break;
    case 'checkbox':
      out.type = 'checkbox';
      break;
    case 'date':
      out.type = 'date';
      break;
    case 'time':
      out.type = 'time';
      break;
    case 'datetime':
      out.type = 'datetime-local';
      break;
    case 'select':
    case 'country':
      if (field.multiple) out.multiple = true;
      break;
    default:
      break;
  }
  const auto = AUTOCOMPLETE[field.identifier];
  if (auto) out.autoComplete = auto;
  return out;
}
