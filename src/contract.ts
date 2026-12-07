/**
 * Forms on the API contract: the feature set `forms` of Exponential 6.0.15 or later
 * (main), switched on with `rest.ini [ApiOperationSettings] EnabledSetList[]=forms`; the operations formsDefinition
 * and formsSubmit of @exponentialcms/api. The definition comes from the site at run time
 * (`GET /api/content/v1/forms/forms/{nodeId}`), so no collector list or class description is needed:
 *
 *   import { createFormsApi } from '@exponentialcms/api/forms';
 *   import { formFromContract, submitContractForm, validateForm } from '@exponentialcms/forms';
 *
 *   const api = createFormsApi({ baseUrl: 'https://www.example.com' });
 *   const { form } = formFromContract(await api.formsDefinition({ nodeId: 60 }));
 *   if (form) { const answer = await submitContractForm(api, 60, form, values); }
 *
 * The site leaves out the fields graphql.ini hides (HiddenFieldList[], HiddenDatatypeList[]) and answers
 * `apiSubmittable: false` when a required one is among them; formFromContract then gives no form, so such a form is
 * never rendered (formsSubmit would answer 409 not_api_submittable).
 */

import type { FieldKind, FormDefinition, FormField } from './definition.js';
import { own, type FieldError, type FieldValue, type FormValues } from './rules.js';

/**
 * A field of formsDefinition (FormsField of the contract).
 *
 * @example
 * ```ts
 * import type { ContractFormField } from '@exponentialcms/forms';
 *
 * const unsupported = definition.fields.filter((f: ContractFormField) => !f.supported).map((f) => f.identifier);
 * declare const definition: import('@exponentialcms/forms').ContractFormDefinition;
 * ```
 */
export interface ContractFormField {
  identifier: string;
  name: string;
  /** The datatype: ezstring, eztext, ezemail, ezinteger, ezfloat, ezboolean, ezoption ... */
  type: string;
  required: boolean;
  /** The API can submit a value for it. */
  supported: boolean;
  choices: readonly { id: number; value: string }[];
}

/**
 * The answer of formsDefinition (FormsDefinition of the contract), as far as forms reads it.
 *
 * @example
 * ```ts
 * import { formFromContract, type ContractFormDefinition } from '@exponentialcms/forms';
 *
 * const response = await fetch('https://www.example.com/api/content/v1/forms/forms/60');
 * const definition = (await response.json()) as ContractFormDefinition;
 * const { form: contact, reason } = formFromContract(definition);
 * ```
 */
export interface ContractFormDefinition {
  nodeId: number;
  objectId: number;
  name: string;
  classIdentifier: string;
  /** Anonymous users may submit it (collect.ini CollectAnonymousData). */
  anonymous: boolean;
  /** multiple, unique or overwrite (collect.ini CollectionUserData). */
  handling: string;
  /** false: a required field is hidden from the API; formsSubmit answers 409 not_api_submittable. */
  apiSubmittable: boolean;
  fields: readonly ContractFormField[];
}

/**
 * Why formFromContract gives no form.
 *
 * @example
 * ```ts
 * import { formFromContract, type ContractFormRefusal } from '@exponentialcms/forms';
 *
 * const { form: contact, reason } = formFromContract(definition);
 * const why: ContractFormRefusal | null = reason; // 'not_api_submittable', 'unsupported_required' or 'hidden_required'
 * declare const definition: import('@exponentialcms/forms').ContractFormDefinition;
 * ```
 */
export type ContractFormRefusal = 'not_api_submittable' | 'unsupported_required' | 'hidden_required';

/**
 * Options of {@link formFromContract}.
 *
 * @example
 * ```ts
 * import { formFromContract, type ContractFormOptions } from '@exponentialcms/forms';
 *
 * const options: ContractFormOptions = { hiddenFields: ['feedback_form/recipient'] };
 * const { form: contact } = formFromContract(definition, options);
 * declare const definition: import('@exponentialcms/forms').ContractFormDefinition;
 * ```
 */
export interface ContractFormOptions {
  /**
   * Fields the app never renders, `<class>/<attribute>` or `*\/<attribute>` (as graphql.ini HiddenFieldList[]): a
   * second guard beside the site's own. A required one among them gives no form.
   */
  hiddenFields?: readonly string[];
}

// the datatypes the contract submits, as kinds of this package; ezfloat has no kind of its own yet (see docs/design.md)
const CONTRACT_KIND: Readonly<Record<string, FieldKind>> = {
  ezstring: 'text',
  eztext: 'textarea',
  ezemail: 'email',
  ezinteger: 'integer',
  ezboolean: 'checkbox',
  ezoption: 'select',
};

/**
 * The form of a definition of the contract: the fields it may render and send, or null with the reason. Never a field
 * the definition leaves out; a form that is not apiSubmittable, or whose required field this package cannot send or
 * the app hides, gives null (fail closed: render nothing).
 *
 * @example
 * ```ts
 * import { formFromContract } from '@exponentialcms/forms';
 *
 * const { form } = formFromContract({ nodeId: 60, objectId: 50, name: 'Contact', classIdentifier: 'feedback_form',
 *   anonymous: true, handling: 'multiple', apiSubmittable: true,
 *   fields: [{ identifier: 'email', name: 'Email', type: 'ezemail', required: true, supported: true, choices: [] }] });
 * form?.fields[0]?.kind; // 'email'
 * ```
 */
export function formFromContract(definition: ContractFormDefinition, options: ContractFormOptions = {}): { form: FormDefinition | null; reason: ContractFormRefusal | null } {
  if (definition.apiSubmittable !== true) return { form: null, reason: 'not_api_submittable' };
  const hidden = options.hiddenFields ?? [];
  const fields: FormField[] = [];
  for (const field of definition.fields) {
    const hiddenHere = hidden.includes(`${definition.classIdentifier}/${field.identifier}`) || hidden.includes(`*/${field.identifier}`);
    const kind = field.supported ? CONTRACT_KIND[field.type] : undefined;
    if (hiddenHere) {
      if (field.required) return { form: null, reason: 'hidden_required' };
      continue;
    }
    if (!kind) {
      if (field.required) return { form: null, reason: 'unsupported_required' };
      continue;
    }
    fields.push({
      identifier: field.identifier,
      name: field.name || field.identifier,
      description: '',
      datatype: field.type,
      kind,
      required: field.required === true,
      maxLength: null,
      min: null,
      max: null,
      multiple: false,
      options: kind === 'select' ? field.choices.map((c) => ({ id: c.id, name: c.value })) : [],
      defaultValue: null,
    });
  }
  return { form: { classIdentifier: definition.classIdentifier, name: definition.name, fields, captcha: null }, reason: null };
}

/**
 * The `values` of formsSubmit: text as a string, an integer as a number, a checkbox as true or false, a choice by its
 * id. A field left empty is sent empty, as the site's form sends an empty input; a field the form does not have is
 * never sent.
 *
 * @example
 * ```ts
 * import { toContractValues } from '@exponentialcms/forms';
 * declare const form: import('@exponentialcms/forms').FormDefinition;
 * toContractValues(form, { email: 'ada@example.com', extra: 'x' }); // { email: 'ada@example.com', ... } without extra
 * ```
 */
export function toContractValues(form: FormDefinition, values: FormValues): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const field of form.fields) {
    const value: FieldValue | undefined = own(values, field.identifier);
    switch (field.kind) {
      case 'checkbox':
        out[field.identifier] = value === true;
        break;
      case 'integer':
        if (typeof value === 'number' && Number.isFinite(value)) out[field.identifier] = value;
        else out[field.identifier] = '';
        break;
      case 'select': {
        const first = Array.isArray(value) ? value[0] : value;
        if (typeof first === 'number' && Number.isFinite(first)) out[field.identifier] = first;
        else out[field.identifier] = '';
        break;
      }
      default:
        out[field.identifier] = typeof value === 'string' ? value : '';
    }
  }
  return out;
}

/**
 * The answer of {@link submitContractForm}.
 *
 * @example
 * ```ts
 * import { submitContractForm, type ContractSubmitResult } from '@exponentialcms/forms';
 *
 * const answer: ContractSubmitResult = await submitContractForm(api, 60, form, values);
 * if (answer.ok) console.log(answer.collectionId);
 * else console.log(answer.code, answer.fieldErrors.map((e) => e.field));
 * ```
 */
export type ContractSubmitResult =
  | { ok: true; collectionId: number; handling: string; mailSent: boolean }
  | {
      ok: false;
      /** The problem code of the site, or `network` when no answer came. */
      code: 'invalid' | 'unknown_field' | 'not_api_submittable' | 'already_submitted' | 'unauthorized' | 'forbidden' | 'not_found' | 'rate_limited' | 'bad_request' | 'network' | 'error';
      status: number;
      /**
       * For `invalid`: the refused fields with the site's message; for `unknown_field`: the fields of this form the site
       * does not offer any more (UNKNOWN_FIELD, a fixed message). Only fields of the form, never a value.
       */
      fieldErrors: FieldError[];
    };

/**
 * What submitContractForm needs of a client of @exponentialcms/api (createFormsApi or createContentApi).
 *
 * @example
 * ```ts
 * import { submitContractForm, type ContractFormsApi } from '@exponentialcms/forms';
 *
 * // createFormsApi() of the API package fits; this is the part submitContractForm calls
 * const formsApi: ContractFormsApi = {
 *   async formsSubmit({ nodeId, values: sent }, options) {
 *     const response = await fetch(`https://www.example.com/api/content/v1/forms/forms/${nodeId}/submissions`, {
 *       method: 'POST',
 *       headers: { 'Content-Type': 'application/json' },
 *       body: JSON.stringify({ values: sent }),
 *       ...(options?.signal ? { signal: options.signal } : {}),
 *     });
 *     const body = await response.json();
 *     if (!response.ok) throw Object.assign(new Error('refused'), { status: response.status, problem: body });
 *     return body;
 *   },
 * };
 * const answer = await submitContractForm(formsApi, 60, form, values);
 * ```
 */
export interface ContractFormsApi {
  formsSubmit(params: { nodeId: number; values: Record<string, unknown> }, options?: { signal?: AbortSignal }): Promise<{ collectionId: number; handling: string; mailSent: boolean }>;
}

const CODES = new Set(['invalid', 'unknown_field', 'not_api_submittable', 'already_submitted', 'unauthorized', 'forbidden', 'not_found', 'rate_limited', 'bad_request']);

/**
 * Submits a form with formsSubmit and maps the answer: a success, or the problem's code with the refused fields (422
 * `invalid`: each with code INVALID_VALUE and the datatype's message of the site; 422 `unknown_field`, a field the site
 * does not offer any more, for example one it hid after the form was read: UNKNOWN_FIELD with a fixed message). A field
 * the site names that is not in the form is left out.
 *
 * @example
 * ```ts
 * import { submitContractForm } from '@exponentialcms/forms';
 *
 * // api: createFormsApi({ baseUrl: 'https://www.example.com' }) of the API package
 * const answer = await submitContractForm(api, 60, form, { email: 'ada@example.com' });
 * if (!answer.ok && answer.code === 'invalid') console.log(answer.fieldErrors.map((e) => e.field));
 * ```
 */
export async function submitContractForm(api: ContractFormsApi, nodeId: number, form: FormDefinition, values: FormValues, options: { signal?: AbortSignal } = {}): Promise<ContractSubmitResult> {
  try {
    const answer = await api.formsSubmit({ nodeId, values: toContractValues(form, values) }, options.signal ? { signal: options.signal } : undefined);
    return { ok: true, collectionId: answer.collectionId, handling: answer.handling, mailSent: answer.mailSent };
  } catch (error) {
    const status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 0;
    if (status === 0) return { ok: false, code: 'network', status: 0, fieldErrors: [] };
    const problem = (error as { problem?: unknown }).problem;
    const record = typeof problem === 'object' && problem !== null ? (problem as Record<string, unknown>) : {};
    const raw = typeof record['code'] === 'string' ? record['code'] : '';
    const code = (CODES.has(raw) ? raw : 'error') as Exclude<ContractSubmitResult, { ok: true }>['code'];
    const known = new Set(form.fields.map((f) => f.identifier));
    const fieldErrors: FieldError[] = [];
    for (const entry of Array.isArray(record['errors']) ? (record['errors'] as unknown[]) : []) {
      if (typeof entry !== 'object' || entry === null) continue;
      const field = (entry as Record<string, unknown>)['field'];
      const message = (entry as Record<string, unknown>)['message'];
      if (typeof field !== 'string' || !known.has(field)) continue;
      if (code === 'unknown_field') fieldErrors.push({ field, code: 'UNKNOWN_FIELD', message: 'This field cannot be sent any more: please reload the page.' });
      else fieldErrors.push({ field, code: 'INVALID_VALUE', message: typeof message === 'string' ? message : 'The value is not valid.' });
    }
    return { ok: false, code, status, fieldErrors };
  }
}
