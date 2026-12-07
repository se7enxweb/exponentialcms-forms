/**
 * Qwik: a `routeAction$` handler that sends a form from the server (`createFormAction`), and helpers for the page
 * that renders the action's answer. The types are structural: nothing of Qwik is imported.
 */

import type { ExponentialClient } from '@exponentialcms/client';
import type { FormError } from './controller.js';
import type { FormDefinition } from './definition.js';
import type { KernelPieces } from './kernel.js';
import { KernelPieceMissingError } from './kernel.js';
import { HONEYPOT_FIELD, KERNEL_MESSAGES, honeypotProps, inputAttributes, own, parseFormData, validateForm, type FieldError, type FieldErrors, type InputAttributes, type KernelMessages, type PostedForm } from './rules.js';
import { FormSubmitError, FormValidationError, createIdempotencyKey, submitCollection } from './submit.js';

/**
 * The answer of a sent form.
 *
 * @example
 * ```ts
 * import type { FormActionSuccess } from '@exponentialcms/forms/qwik';
 *
 * const sent: FormActionSuccess = { ok: true, status: 'COLLECTED', redirectUrl: '/thank-you' };
 * ```
 */
export interface FormActionSuccess {
  ok: true;
  status: 'COLLECTED' | 'UPDATED';
  redirectUrl: string | null;
}

/**
 * The answer of a refused form: field errors and a form-level error; never the values.
 *
 * @example
 * ```ts
 * import { fieldErrorsOf, type FormActionFailure } from '@exponentialcms/forms/qwik';
 *
 * const refused: FormActionFailure = { ok: false, fieldErrors: {}, formError: { code: 'rate_limited', message: 'Too many submissions.', retryAfterSeconds: 60 } };
 * console.log(Object.keys(fieldErrorsOf(refused)));
 * ```
 */
export interface FormActionFailure {
  ok: false;
  fieldErrors: FieldErrors;
  formError: FormError | null;
}

/**
 * What the handler of {@link createFormAction} answers: a sent form, or a refused one.
 *
 * @example
 * ```ts
 * import { createFormAction, type FormActionResult } from '@exponentialcms/forms/qwik';
 *
 * const send = createFormAction(feedbackFormForm, { client, contentId: 142 });
 * const result: FormActionResult = await send(await request.formData());
 * if (result.ok) console.log(result.status);
 * else console.log(result.formError?.code, Object.keys(result.fieldErrors));
 * ```
 */
export type FormActionResult = FormActionSuccess | FormActionFailure;

/**
 * The part of Qwik's RequestEventAction the handler uses.
 *
 * @example
 * ```ts
 * import { createFormAction, type RequestEventActionLike } from '@exponentialcms/forms/qwik';
 *
 * const send = createFormAction(feedbackFormForm, { client, contentId: 142 });
 * const ev: RequestEventActionLike = { fail: (status, data) => { console.log(status); return data; } };
 * await send(await request.formData(), ev);
 * ```
 */
export interface RequestEventActionLike {
  /** Qwik's `fail(status, data)`: marks the action as failed with that data. */
  fail?: (status: number, data: FormActionFailure) => FormActionFailure;
  /** The posted idempotency key (a hidden field `exp_idempotency_key`) is read from the data; the request is not needed. */
  request?: Request;
}

/**
 * Options of {@link createFormAction}.
 *
 * @example
 * ```ts
 * import { createFormAction, type FormActionOptions } from '@exponentialcms/forms/qwik';
 *
 * // one action for several forms: the content id comes with the posted data
 * const options: FormActionOptions = { client, contentId: (data) => Number(data instanceof FormData ? data.get('content_id') : 0) };
 * const send = createFormAction(feedbackFormForm, options);
 * ```
 */
export interface FormActionOptions {
  /** A client of the server, anonymous: the site sees the server as the caller (see the kernel piece trustedProxy). */
  client: Pick<ExponentialClient, 'request'>;
  /** The content object id of the form, or a function of the posted data and the request event (one action for many forms). */
  contentId: number | ((data: PostedForm, ev: RequestEventActionLike | undefined) => number);
  language?: string;
  pieces?: KernelPieces;
  messages?: KernelMessages;
}

/**
 * The name of the hidden field that carries the idempotency key (see {@link idempotencyField}).
 *
 * @example
 * ```ts
 * import { IDEMPOTENCY_FIELD, idempotencyField } from '@exponentialcms/forms/qwik';
 *
 * const hidden = idempotencyField(); // { type: 'hidden', name: IDEMPOTENCY_FIELD, value: '...' }
 * console.log(hidden.name === IDEMPOTENCY_FIELD); // true
 * ```
 */
export const IDEMPOTENCY_FIELD = 'exp_idempotency_key';

function failure(fieldErrors: FieldErrors, formError: FormError | null): FormActionFailure {
  return { ok: false, fieldErrors, formError };
}

function formErrorOf(error: unknown): FormError {
  if (error instanceof FormSubmitError) return { code: error.code, message: error.message, retryAfterSeconds: error.retryAfterSeconds };
  if (error instanceof KernelPieceMissingError) return { code: 'kernel_piece_missing', message: 'This site cannot take forms over its API yet.', retryAfterSeconds: undefined };
  return { code: 'unknown', message: 'The form could not be sent.', retryAfterSeconds: undefined };
}

function statusOf(error: FormError | null): number {
  switch (error?.code) {
    case 'rate_limited':
      return 429;
    case 'forbidden':
    case 'anonymous_not_allowed':
      return 403;
    case 'not_found':
      return 404;
    case 'kernel_piece_missing':
    case 'disabled':
      return 501;
    case 'network':
    case 'timeout':
    case 'server':
    case 'shield_challenge':
      return 502;
    default:
      return 400;
  }
}

/**
 * A `routeAction$` handler that sends a form with `submitCollection`: reads the posted fields and the honeypot,
 * checks them by the kernel's rules, sends them, and answers `{ ok, ... }`. A refusal goes through `fail()` with a
 * fitting status (400 fields, 429 limits, 403, 404, 501 no kernel piece, 502 the site failed). Nothing of the
 * visitor's values is in a failure.
 *
 * @example
 * ```ts
 * // src/routes/contact/index.tsx; routeAction$ comes from Qwik City
 * import { createClient } from '@exponentialcms/client';
 * import { createFormAction } from '@exponentialcms/forms/qwik';
 *
 * const send = createFormAction(feedbackFormForm, { client: createClient({ url: 'https://www.example.com' }), contentId: 142 });
 * export const useContact = routeAction$((data, ev) => send(data, ev));
 * // the page: <Form action={action}> with <input {...fieldAttributes(feedbackFormForm, 'email', action.value)} />,
 * // <input {...honeypotAttributes()} /> and <input {...idempotencyField()} />
 * declare function routeAction$<T>(handler: (data: Record<string, unknown>, ev: import('@exponentialcms/forms/qwik').RequestEventActionLike) => Promise<T>): () => { value: T | undefined };
 * ```
 */
export function createFormAction(form: FormDefinition, options: FormActionOptions): (data: PostedForm, ev?: RequestEventActionLike) => Promise<FormActionResult> {
  return async (data, ev) => {
    const fail = (result: FormActionFailure): FormActionFailure => (ev?.fail ? ev.fail(statusOf(result.formError), result) : result);
    const { values, honeypot, captchaToken } = parseFormData(form, data);
    const posted = parseFormData({ ...form, fields: [] }, data, IDEMPOTENCY_FIELD).honeypot;
    const idempotencyKey = /^[A-Za-z0-9_-]{8,128}$/.test(posted) ? posted : createIdempotencyKey();
    if (honeypot === '') {
      const errors: Record<string, FieldError> = { ...validateForm(form, values, options.messages) };
      if (form.captcha !== null && !captchaToken) errors['captcha'] = { field: 'captcha', code: 'CAPTCHA', message: (options.messages ?? KERNEL_MESSAGES).captcha };
      if (Object.keys(errors).length > 0) return fail(failure(errors, null));
    }
    const contentId = typeof options.contentId === 'function' ? options.contentId(data, ev) : options.contentId;
    try {
      const result = await submitCollection(options.client, {
        contentId,
        form,
        values,
        honeypot,
        idempotencyKey,
        validate: false,
        ...(captchaToken !== undefined ? { captchaToken } : {}),
        ...(options.language !== undefined ? { language: options.language } : {}),
        ...(options.pieces ? { pieces: options.pieces } : {}),
      });
      return { ok: true, status: result.status, redirectUrl: result.redirectUrl };
    } catch (error) {
      if (error instanceof FormValidationError) return fail(failure(error.fieldErrors, null));
      if (error instanceof FormSubmitError || error instanceof KernelPieceMissingError) return fail(failure({}, formErrorOf(error)));
      throw error;
    }
  };
}

function isFailure(value: unknown): value is FormActionFailure {
  return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false && typeof (value as { fieldErrors?: unknown }).fieldErrors === 'object';
}

/**
 * The field errors of an action's answer (`action.value`), or an empty object.
 *
 * @example
 * ```tsx
 * import { fieldErrorsOf } from '@exponentialcms/forms/qwik';
 *
 * const errors = fieldErrorsOf(action.value);
 * errors['email']?.message;
 * declare const action: { value: unknown };
 * ```
 */
export function fieldErrorsOf(value: unknown): FieldErrors {
  return isFailure(value) ? value.fieldErrors : {};
}

/**
 * The form-level error of an action's answer, or null.
 *
 * @example
 * ```tsx
 * import { actionFormError } from '@exponentialcms/forms/qwik';
 *
 * actionFormError(action.value)?.message;
 * declare const action: { value: unknown };
 * ```
 */
export function actionFormError(value: unknown): FormError | null {
  return isFailure(value) ? value.formError : null;
}

/**
 * The attributes of a field's native input with the error state of the action's answer (`aria-invalid`,
 * `aria-describedby`). Qwik's names: `maxLength` and the rest as Qwik takes them.
 *
 * @example
 * ```tsx
 * import { fieldAttributes } from '@exponentialcms/forms/qwik';
 *
 * <input {...fieldAttributes(contact, 'email', action.value)} />;
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * declare const action: { value: unknown };
 * ```
 */
export function fieldAttributes(form: FormDefinition, identifier: string, actionValue?: unknown): InputAttributes & { 'aria-invalid': boolean; 'aria-describedby'?: string } {
  const field = form.fields.find((f) => f.identifier === identifier);
  if (!field) throw new RangeError(`The form ${form.classIdentifier} has no field ${identifier}`);
  const invalid = own(fieldErrorsOf(actionValue), identifier) !== undefined;
  return { ...inputAttributes(field), 'aria-invalid': invalid, ...(invalid ? { 'aria-describedby': `exp-${identifier}-error` } : {}) };
}

/**
 * The attributes of the honeypot input.
 *
 * @example
 * ```tsx
 * import { honeypotAttributes } from '@exponentialcms/forms/qwik';
 *
 * <input {...honeypotAttributes()} />;
 * ```
 */
export function honeypotAttributes(): ReturnType<typeof honeypotProps> {
  return honeypotProps(HONEYPOT_FIELD);
}

/**
 * A hidden input with a fresh idempotency key: render it once per form, so a repeated post of the same page is stored
 * once.
 *
 * @example
 * ```tsx
 * import { idempotencyField } from '@exponentialcms/forms/qwik';
 *
 * <input {...idempotencyField()} />;
 * ```
 */
export function idempotencyField(): { type: 'hidden'; name: string; value: string } {
  return { type: 'hidden', name: IDEMPOTENCY_FIELD, value: createIdempotencyKey() };
}

/**
 * Checks a form's posted data in the browser (an `onSubmit$` before the action runs); returns the field errors.
 *
 * @example
 * ```ts
 * import { validateFormData } from '@exponentialcms/forms/qwik';
 *
 * const errors = validateFormData(contact, new FormData(formElement));
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * declare const formElement: HTMLFormElement;
 * ```
 */
export function validateFormData(form: FormDefinition, data: PostedForm, messages?: KernelMessages): FieldErrors {
  return validateForm(form, parseFormData(form, data).values, messages);
}
