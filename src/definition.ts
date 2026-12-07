/**
 * Form definitions: what a form of a content class shows and checks, made from the description of the classes
 * (`contentClasses`, `exp:graphql:schema --format=summary`, or the answer of `fetchDescription()` of
 * `@exponentialcms/codegen`). Only collector fields (information collection) are form fields.
 */

/**
 * How a field is shown and what its value is.
 *
 * @example
 * ```ts
 * import { fieldOf, type FieldKind } from '@exponentialcms/forms';
 *
 * const kind: FieldKind | undefined = fieldOf(feedbackFormForm, 'email')?.kind; // 'email'
 * ```
 */
export type FieldKind =
  | 'text'
  | 'textarea'
  | 'email'
  | 'integer'
  | 'checkbox'
  | 'select'
  | 'date'
  | 'time'
  | 'datetime'
  | 'country'
  | 'unsupported';

/**
 * An option of a selection field.
 *
 * @example
 * ```ts
 * import type { FormOption } from '@exponentialcms/forms';
 *
 * const sales: FormOption = { id: 1, name: 'Sales' };
 * ```
 */
export interface FormOption {
  readonly id: number;
  readonly name: string;
}

/**
 * A field of a form: the collector attribute, how it is shown, and the limits the kernel enforces.
 *
 * @example
 * ```ts
 * import type { FormField } from '@exponentialcms/forms';
 *
 * const email: FormField = {
 *   identifier: 'email', name: 'Email', description: '', datatype: 'ezemail', kind: 'email', required: true,
 *   maxLength: null, min: null, max: null, multiple: false, options: [], defaultValue: null,
 * };
 * ```
 */
export interface FormField {
  /** The attribute identifier: the name the server knows the field by. */
  readonly identifier: string;
  /** The label (the attribute's name). */
  readonly name: string;
  readonly description: string;
  readonly datatype: string;
  readonly kind: FieldKind;
  readonly required: boolean;
  /** The most characters (ezstring), or null. */
  readonly maxLength: number | null;
  /** The smallest and largest number, inclusive (ezinteger), or null. */
  readonly min: number | null;
  readonly max: number | null;
  /** Several options may be chosen (select, country). */
  readonly multiple: boolean;
  readonly options: readonly FormOption[];
  /** The default value in the input format of submitCollection, or null. */
  readonly defaultValue: string | null;
}

/**
 * The captcha a class asks for: its provider, or `required` when the site needs a token of a provider it names.
 *
 * @example
 * ```ts
 * import type { CaptchaKind } from '@exponentialcms/forms';
 *
 * const captcha: CaptchaKind | null = feedbackFormForm.captcha; // null: the form needs no captcha token
 * ```
 */
export type CaptchaKind = 'hcaptcha' | 'recaptcha' | 'required';

/**
 * The form of a content class.
 *
 * @example
 * ```ts
 * import type { FormDefinition } from '@exponentialcms/forms';
 *
 * const contact: FormDefinition = { classIdentifier: 'feedback_form', name: 'Feedback form', fields: [], captcha: null };
 * ```
 */
export interface FormDefinition {
  readonly classIdentifier: string;
  readonly name: string;
  readonly fields: readonly FormField[];
  readonly captcha: CaptchaKind | null;
}

/**
 * The constraints of a field as the proposed `ContentClassField.constraints` answers them.
 *
 * @example
 * ```ts
 * import { formsFromDescription, type FieldConstraintsInput } from '@exponentialcms/forms';
 *
 * const subject: FieldConstraintsInput = { maxLength: 120 };
 * const { forms } = formsFromDescription(description, { constraints: { 'feedback_form/subject': subject } });
 * declare const description: import('@exponentialcms/forms').FormsDescription;
 * ```
 */
export interface FieldConstraintsInput {
  maxLength?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  multiple?: boolean;
  defaultValue?: string | null;
}

/**
 * A field of a class as the description has it: the shape of `ContentClassField` (and of codegen's
 * `ClassFieldDescription`), plus the proposed `informationCollector` and `constraints`.
 *
 * @example
 * ```ts
 * import type { FormsClassFieldDescription } from '@exponentialcms/forms';
 *
 * const email: FormsClassFieldDescription = { identifier: 'email', name: 'Email', datatype: 'ezemail', required: true, informationCollector: true };
 * ```
 */
export interface FormsClassFieldDescription {
  identifier: string;
  fieldName?: string;
  name?: string;
  description?: string;
  datatype: string;
  required?: boolean;
  options?: readonly { id: number; name: string | null }[];
  informationCollector?: boolean;
  constraints?: FieldConstraintsInput | null;
}

/**
 * A class as the description has it.
 *
 * @example
 * ```ts
 * import { formFromClass, type FormsClassDescription } from '@exponentialcms/forms';
 *
 * const contactClass: FormsClassDescription = {
 *   identifier: 'contact_form',
 *   name: 'Contact form',
 *   fields: [{ identifier: 'email', name: 'Email', datatype: 'ezemail', required: true, informationCollector: true }],
 * };
 * const { form: contact, warnings } = formFromClass(contactClass);
 * ```
 */
export interface FormsClassDescription {
  identifier: string;
  name?: string;
  fields: readonly FormsClassFieldDescription[];
}

/**
 * The description of the classes: `{ classes }` (codegen's `SchemaDescription` fits).
 *
 * @example
 * ```ts
 * import { formsFromDescription, type FormsDescription } from '@exponentialcms/forms';
 *
 * const description: FormsDescription = { classes: [{ identifier: 'feedback_form', fields: [] }] };
 * const { forms } = formsFromDescription(description);
 * ```
 */
export interface FormsDescription {
  classes: readonly FormsClassDescription[];
  schemaHash?: string;
  source?: string;
}

/**
 * The collectors of the stock classes of a fresh installation, for kernels whose `contentClasses` does not name
 * collectors yet (the piece `classCollectors`).
 *
 * @example
 * ```ts
 * import { STOCK_COLLECTORS } from '@exponentialcms/forms';
 *
 * STOCK_COLLECTORS['feedback_form']; // ['sender_name', 'subject', 'message', 'email']
 * ```
 */
export const STOCK_COLLECTORS: Readonly<Record<string, readonly string[]>> = {
  feedback_form: ['sender_name', 'subject', 'message', 'email'],
};

/**
 * Options of {@link formFromClass} and {@link formsFromDescription}.
 *
 * @example
 * ```ts
 * import { formsFromDescription, type FormOptions } from '@exponentialcms/forms';
 *
 * const options: FormOptions = { collectors: { contact_form: ['name', 'email', 'message'] }, captchaClasses: ['contact_form'] };
 * const { forms, warnings } = formsFromDescription(description, options);
 * declare const description: import('@exponentialcms/forms').FormsDescription;
 * ```
 */
export interface FormOptions {
  /**
   * The collector fields by class identifier, for a kernel that does not name them (or to choose some). A class
   * named here uses this list and ignores `informationCollector` of the description.
   */
  collectors?: Readonly<Record<string, readonly string[]>>;
  /** Use {@link STOCK_COLLECTORS} for stock classes the description does not mark (default true). */
  stockCollectors?: boolean;
  /** Constraints by `class/field`, for a kernel that does not answer them (the piece `fieldConstraints`). */
  constraints?: Readonly<Record<string, FieldConstraintsInput>>;
  /** Classes that need a captcha token although they have no captcha field. */
  captchaClasses?: readonly string[];
}

const KIND: Readonly<Record<string, FieldKind>> = {
  ezstring: 'text',
  eztext: 'textarea',
  ezemail: 'email',
  ezinteger: 'integer',
  ezboolean: 'checkbox',
  ezselection: 'select',
  ezdate: 'date',
  eztime: 'time',
  ezdatetime: 'datetime',
  ezcountry: 'country',
};

const CAPTCHA_DATATYPES: Readonly<Record<string, CaptchaKind>> = { hcaptcha: 'hcaptcha', recaptcha: 'recaptcha' };

function positive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

function finite(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The collector fields of a class: those the options name, else those the description marks, else the stock ones.
 * Returns null when nothing says which fields collect.
 */
function collectorsOf(description: FormsClassDescription, options: FormOptions): ReadonlySet<string> | null {
  const named = options.collectors?.[description.identifier];
  if (named) return new Set(named);
  if (description.fields.some((f) => typeof f.informationCollector === 'boolean')) {
    return new Set(description.fields.filter((f) => f.informationCollector === true).map((f) => f.identifier));
  }
  const stock = options.stockCollectors === false ? undefined : STOCK_COLLECTORS[description.identifier];
  return stock ? new Set(stock) : null;
}

/**
 * The form of one class, with warnings for what it leaves out. Returns `form: null` when the class has no collector
 * (or nothing says which fields collect).
 *
 * @example
 * ```ts
 * import { formFromClass } from '@exponentialcms/forms';
 *
 * const { form, warnings } = formFromClass({
 *   identifier: 'feedback_form',
 *   name: 'Feedback form',
 *   fields: [{ identifier: 'email', name: 'Email', datatype: 'ezemail', required: true, informationCollector: true }],
 * });
 * form?.fields[0]?.kind; // 'email'
 * ```
 */
export function formFromClass(description: FormsClassDescription, options: FormOptions = {}): { form: FormDefinition | null; warnings: string[] } {
  const warnings: string[] = [];
  const collectors = collectorsOf(description, options);
  if (!collectors || collectors.size === 0) return { form: null, warnings };
  const fields: FormField[] = [];
  let captcha: CaptchaKind | null = (options.captchaClasses ?? []).includes(description.identifier) ? 'required' : null;
  for (const identifier of collectors) {
    if (!description.fields.some((f) => f.identifier === identifier)) {
      warnings.push(`${description.identifier}.${identifier}: no such field in the description; left out`);
    }
  }
  for (const field of description.fields) {
    if (!collectors.has(field.identifier)) continue;
    const captchaKind = CAPTCHA_DATATYPES[field.datatype];
    if (captchaKind) {
      captcha = captchaKind;
      continue;
    }
    const kind = KIND[field.datatype] ?? 'unsupported';
    if (kind === 'unsupported') {
      warnings.push(`${description.identifier}.${field.identifier}: the datatype ${field.datatype} cannot be sent over the API; shown as unsupported and never sent`);
    }
    const given = { ...field.constraints, ...options.constraints?.[`${description.identifier}/${field.identifier}`] };
    const min = finite(given.minValue);
    const max = finite(given.maxValue);
    fields.push({
      identifier: field.identifier,
      name: field.name ?? field.identifier,
      description: field.description ?? '',
      datatype: field.datatype,
      kind,
      required: field.required === true,
      maxLength: kind === 'text' ? positive(given.maxLength) : null,
      min: kind === 'integer' ? min : null,
      max: kind === 'integer' ? max : null,
      multiple: (kind === 'select' || kind === 'country') && given.multiple === true,
      options: kind === 'select' ? (field.options ?? []).map((o) => ({ id: o.id, name: o.name ?? String(o.id) })) : [],
      defaultValue: typeof given.defaultValue === 'string' ? given.defaultValue : null,
    });
  }
  return { form: { classIdentifier: description.identifier, name: description.name ?? description.identifier, fields, captcha }, warnings };
}

/**
 * The forms of every class of a description that collects information, with the warnings of all of them.
 *
 * @example
 * ```ts
 * import { formsFromDescription } from '@exponentialcms/forms';
 * import { fetchDescription } from '@exponentialcms/codegen';
 *
 * const description = await fetchDescription({ url: 'https://www.example.com', apiKey: process.env['EXPONENTIAL_API_KEY'] ?? '' });
 * const { forms } = formsFromDescription(description, { collectors: { contact_form: ['name', 'email', 'message'] } });
 * ```
 */
export function formsFromDescription(description: FormsDescription, options: FormOptions = {}): { forms: FormDefinition[]; warnings: string[] } {
  const forms: FormDefinition[] = [];
  const warnings: string[] = [];
  for (const name of Object.keys(options.collectors ?? {})) {
    if (!description.classes.some((c) => c.identifier === name)) warnings.push(`${name}: no such class in the description; left out`);
  }
  for (const c of description.classes) {
    const made = formFromClass(c, options);
    warnings.push(...made.warnings);
    if (made.form) forms.push(made.form);
  }
  return { forms, warnings };
}

/**
 * Finds a field of a form by its identifier.
 *
 * @example
 * ```ts
 * import { fieldOf } from '@exponentialcms/forms';
 *
 * fieldOf(contact, 'email')?.required;
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export function fieldOf(form: FormDefinition, identifier: string): FormField | undefined {
  return form.fields.find((f) => f.identifier === identifier);
}
