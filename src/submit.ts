/**
 * Sending a form: the proposed mutation `submitCollection` (docs/design.md), and the server's answer mapped to typed
 * errors. No message of an error carries a value the visitor typed.
 */

import {
  ExponentialAbortError,
  ExponentialError,
  ExponentialGraphQLError,
  ExponentialNetworkError,
  ExponentialRateLimitError,
  ExponentialShieldChallengeError,
  ExponentialTimeoutError,
  safeRedirectPath,
  type ExponentialClient,
} from '@exponentialcms/client';
import type { FormDefinition } from './definition.js';
import { KernelPieceMissingError, requireKernelPiece, type KernelPieces } from './kernel.js';
import { KERNEL_MESSAGES, toCollectionInput, validateForm, type FieldError, type FieldErrorCode, type FieldErrors, type FormValues, type KernelMessages } from './rules.js';

/**
 * The document of the proposed mutation, with its operation name (a request shield rule can match it).
 *
 * @example
 * ```ts
 * import { SUBMIT_COLLECTION, toCollectionInput } from '@exponentialcms/forms';
 *
 * await client.request(SUBMIT_COLLECTION, { contentId: 142, fields: toCollectionInput(form, values) }, { mutation: true });
 * ```
 */
export const SUBMIT_COLLECTION = `mutation SubmitCollection($contentId: Int!, $fields: [CollectionFieldInput!]!, $language: String, $honeypot: String, $captchaToken: String, $idempotencyKey: String) {
  submitCollection(contentId: $contentId, fields: $fields, language: $language, honeypot: $honeypot, captchaToken: $captchaToken, idempotencyKey: $idempotencyKey) {
    status
    collectionId
    redirectUrl
  }
}`;

/**
 * What the site did with a form.
 *
 * @example
 * ```ts
 * import { submitCollection, type SubmitResult } from '@exponentialcms/forms';
 *
 * const result: SubmitResult = await submitCollection(client, { contentId: 142, form, values });
 * if (result.redirectUrl) location.assign(result.redirectUrl);
 * ```
 */
export interface SubmitResult {
  /** COLLECTED: stored; UPDATED: the caller's earlier answer was replaced. */
  status: 'COLLECTED' | 'UPDATED';
  /** The collection id (null for anonymous callers). */
  collectionId: number | null;
  /** Where to send the visitor next: a path of the site (checked with safeRedirectPath), or null. */
  redirectUrl: string | null;
}

/**
 * Fields were refused: `fieldErrors` by field identifier (`captcha` for the captcha). `source` says who refused them:
 * the browser's check (nothing was sent) or the server.
 *
 * @example
 * ```ts
 * import { FormValidationError } from '@exponentialcms/forms';
 *
 * try { await send(); }
 * catch (error) { if (error instanceof FormValidationError) console.log(Object.keys(error.fieldErrors)); }
 * declare function send(): Promise<void>;
 * ```
 */
export class FormValidationError extends Error {
  readonly fieldErrors: FieldErrors;
  readonly source: 'client' | 'server';

  constructor(fieldErrors: FieldErrors, source: 'client' | 'server') {
    const count = Object.keys(fieldErrors).length;
    super(`The form has ${count} invalid field${count === 1 ? '' : 's'}: ${Object.keys(fieldErrors).join(', ')}`);
    this.name = 'FormValidationError';
    this.fieldErrors = fieldErrors;
    this.source = source;
  }
}

/**
 * Why a form could not be sent, other than its fields.
 *
 * @example
 * ```ts
 * import type { FormSubmitErrorCode } from '@exponentialcms/forms';
 *
 * function advice(code: FormSubmitErrorCode): string {
 *   return code === 'rate_limited' ? 'Please wait a minute.' : code === 'shield_challenge' ? 'Please reload the page.' : 'Please try again.';
 * }
 * ```
 */
export type FormSubmitErrorCode =
  | 'rate_limited'
  | 'anonymous_not_allowed'
  | 'already_collected'
  | 'forbidden'
  | 'not_found'
  | 'not_a_form'
  | 'disabled'
  | 'shield_challenge'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'server';

/**
 * The form was not sent for a reason that is not a field: `code` names it, `retryAfterSeconds` says when to try again
 * after `rate_limited`, `transient` whether the same submit may work later (keep the idempotency key then).
 *
 * @example
 * ```ts
 * import { FormSubmitError } from '@exponentialcms/forms';
 *
 * try { await send(); }
 * catch (error) {
 *   if (error instanceof FormSubmitError && error.code === 'rate_limited') console.log(`try again in ${error.retryAfterSeconds ?? 60} s`);
 * }
 * declare function send(): Promise<void>;
 * ```
 */
export class FormSubmitError extends Error {
  readonly code: FormSubmitErrorCode;
  readonly retryAfterSeconds: number | undefined;
  readonly transient: boolean;
  /** The X-Request-Id of the answer, to quote to the site's administrators. */
  readonly requestId: string | undefined;

  constructor(code: FormSubmitErrorCode, message: string, options: { retryAfterSeconds?: number | undefined; requestId?: string | undefined; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'FormSubmitError';
    this.code = code;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.requestId = options.requestId;
    // aborted: the request may have reached the site, so the same submission keeps its idempotency key
    this.transient = ['rate_limited', 'network', 'timeout', 'aborted', 'server', 'shield_challenge'].includes(code);
  }
}

const FIELD_CODES = new Set<FieldErrorCode>(['REQUIRED', 'TOO_LONG', 'INVALID_EMAIL', 'NOT_INTEGER', 'OUT_OF_RANGE', 'UNKNOWN_OPTION', 'INVALID_DATE', 'INVALID_VALUE', 'UNKNOWN_FIELD', 'NOT_COLLECTOR', 'CAPTCHA']);

function serverFieldErrors(raw: unknown): FieldErrors | undefined {
  if (!Array.isArray(raw)) return undefined;
  // a map without a prototype: a field named constructor or __proto__ is a field like any other
  const out = Object.create(null) as Record<string, FieldError>;
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { field, code, message } = entry as Record<string, unknown>;
    if (typeof field !== 'string' || field === '' || Object.hasOwn(out, field)) continue;
    const known = typeof code === 'string' && FIELD_CODES.has(code as FieldErrorCode) ? (code as FieldErrorCode) : 'INVALID_VALUE';
    out[field] = { field, code: known, message: typeof message === 'string' ? message.slice(0, 300) : KERNEL_MESSAGES.invalidValue };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Turns a failure of sending a form into the package's errors: {@link FormValidationError} for field errors,
 * {@link KernelPieceMissingError} when the site's schema has no `submitCollection`, {@link FormSubmitError}
 * otherwise. Anything that is not a client error comes back unchanged.
 *
 * @example
 * ```ts
 * import { mapSubmitError } from '@exponentialcms/forms';
 *
 * try { await client.request(document, variables); }
 * catch (error) { throw mapSubmitError(error); }
 * declare const client: import('@exponentialcms/client').ExponentialClient;
 * declare const document: string;
 * declare const variables: Record<string, unknown>;
 * ```
 */
export function mapSubmitError(error: unknown): unknown {
  if (error instanceof ExponentialGraphQLError) {
    const requestId = error.requestId;
    for (const entry of error.errors) {
      const code = entry.extensions?.code;
      const reason = entry.extensions?.['reason'];
      // only the schema not knowing the piece: a value of the wrong type is VALIDATION too, and stays an error
      if (code === 'VALIDATION' && (/^Cannot query field "submitCollection" on type "Mutation"/.test(entry.message) || /^Unknown type "(CollectionFieldInput|CollectionPayload)"/.test(entry.message))) {
        return new KernelPieceMissingError('submitCollection', 'Sending a form');
      }
      const fields = serverFieldErrors(entry.extensions?.['fieldErrors']);
      if (fields) return new FormValidationError(fields, 'server');
      if (code === 'RATE_LIMITED') {
        const retry = entry.extensions?.['retryAfter'];
        return new FormSubmitError('rate_limited', 'Too many submissions of this form; try again later.', { retryAfterSeconds: typeof retry === 'number' ? retry : undefined, requestId, cause: error });
      }
      if (code === 'FORBIDDEN') {
        if (reason === 'anonymous') return new FormSubmitError('anonymous_not_allowed', 'Sign in to send this form.', { requestId, cause: error });
        return new FormSubmitError('forbidden', 'You may not send this form.', { requestId, cause: error });
      }
      if (code === 'NOT_FOUND') return new FormSubmitError('not_found', 'The form does not exist, or you may not read it.', { requestId, cause: error });
      if (code === 'DISABLED') return new FormSubmitError('disabled', 'The site does not take forms over its API here.', { requestId, cause: error });
      if (code === 'BAD_USER_INPUT' && reason === 'already_collected') return new FormSubmitError('already_collected', 'You have sent this form already.', { requestId, cause: error });
      if (code === 'BAD_USER_INPUT' && reason === 'not_a_form') return new FormSubmitError('not_a_form', 'This content is not a form.', { requestId, cause: error });
    }
    return new FormSubmitError('server', 'The site refused the form.', { requestId, cause: error });
  }
  if (error instanceof ExponentialRateLimitError) {
    return new FormSubmitError('rate_limited', 'Too many requests; try again later.', {
      retryAfterSeconds: error.retryAfterMs === undefined ? undefined : Math.ceil(error.retryAfterMs / 1000),
      requestId: error.requestId,
      cause: error,
    });
  }
  if (error instanceof ExponentialShieldChallengeError) {
    return new FormSubmitError('shield_challenge', 'The site asks for a browser check: reload the page and send the form again.', { requestId: error.requestId, cause: error });
  }
  if (error instanceof ExponentialNetworkError) return new FormSubmitError('network', 'The site cannot be reached.', { cause: error });
  if (error instanceof ExponentialTimeoutError) return new FormSubmitError('timeout', 'The site did not answer in time.', { cause: error });
  if (error instanceof ExponentialAbortError) return new FormSubmitError('aborted', 'Sending the form was cancelled.', { cause: error });
  if (error instanceof ExponentialError) {
    if (error.status === 403) return new FormSubmitError('forbidden', 'You may not send this form.', { requestId: error.requestId, cause: error });
    return new FormSubmitError('server', 'The site could not take the form.', { requestId: error.requestId, cause: error });
  }
  return error;
}

/**
 * A random idempotency key (22 characters of base64url, 128 bits): send the same key again when the visitor repeats
 * a submit whose answer was lost, so the site stores it once.
 *
 * @example
 * ```ts
 * import { createIdempotencyKey } from '@exponentialcms/forms';
 *
 * const key = createIdempotencyKey(); // 'q3Vw2c9xT1yZk0aBcDeFgH'
 * ```
 */
export function createIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Options of {@link submitCollection}.
 *
 * @example
 * ```ts
 * import { createIdempotencyKey, submitCollection, type SubmitCollectionOptions } from '@exponentialcms/forms';
 *
 * const options: SubmitCollectionOptions = { contentId: 142, form, values, idempotencyKey: createIdempotencyKey() };
 * const result = await submitCollection(client, options);
 * ```
 */
export interface SubmitCollectionOptions {
  /** The content object id of the form (the object of a collector class). */
  contentId: number;
  form: FormDefinition;
  values: FormValues;
  /** The value of the honeypot field (empty for a person). */
  honeypot?: string;
  /** The captcha token, for a form with a captcha. */
  captchaToken?: string;
  /** Sent so a repeated submit is stored once (see {@link createIdempotencyKey}). */
  idempotencyKey?: string;
  /** The language of the server's messages. */
  language?: string;
  /** The form token of a cookie session (header X-CSRF-Token); never needed for a cookieless anonymous call. */
  csrfToken?: string;
  signal?: AbortSignal;
  /** The pieces the site offers, when known: without submitCollection nothing is sent. */
  pieces?: KernelPieces;
  /** Check the values in the browser first (default true): invalid fields throw before anything is sent. */
  validate?: boolean;
  /** The messages of the browser's check. */
  messages?: KernelMessages;
}

interface SubmitAnswer {
  submitCollection: { status: 'COLLECTED' | 'UPDATED'; collectionId: number | null; redirectUrl: string | null } | null;
}

/**
 * Sends a form with the proposed `submitCollection`: checks the values by the kernel's rules, sends them as variables
 * (never pasted into the document), and maps the answer. Throws {@link FormValidationError} (fields),
 * {@link FormSubmitError} (anything else the site said or a network failure) or {@link KernelPieceMissingError} (the
 * site has no `submitCollection` yet). The client never retries it (a mutation); repeat it with the same
 * `idempotencyKey`.
 *
 * @example
 * ```ts
 * import { createClient } from '@exponentialcms/client';
 * import { createIdempotencyKey, submitCollection } from '@exponentialcms/forms';
 *
 * const client = createClient({ url: 'https://www.example.com' }); // anonymous: no key in the browser
 * const result = await submitCollection(client, {
 *   contentId: 142,
 *   form: contact,
 *   values: { sender_name: 'Ada', subject: 'Hello', message: 'A question.', email: 'ada@example.com' },
 *   idempotencyKey: createIdempotencyKey(),
 * });
 * if (result.redirectUrl) location.assign(result.redirectUrl);
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export async function submitCollection(client: Pick<ExponentialClient, 'request'>, options: SubmitCollectionOptions): Promise<SubmitResult> {
  requireKernelPiece(options.pieces, 'submitCollection', 'Sending a form');
  if (!Number.isInteger(options.contentId) || options.contentId <= 0) throw new TypeError('contentId must be a positive integer');
  if (options.validate !== false) {
    const errors = validateForm(options.form, options.values, options.messages);
    if (options.form.captcha !== null && !options.captchaToken && (options.honeypot ?? '') === '') {
      (errors as Record<string, FieldError>)['captcha'] = { field: 'captcha', code: 'CAPTCHA', message: (options.messages ?? KERNEL_MESSAGES).captcha };
    }
    if (Object.keys(errors).length > 0) throw new FormValidationError(errors, 'client');
  }
  const variables: Record<string, unknown> = { contentId: options.contentId, fields: toCollectionInput(options.form, options.values) };
  if (options.language !== undefined) variables['language'] = options.language;
  if (options.honeypot !== undefined && options.honeypot !== '') variables['honeypot'] = options.honeypot;
  if (options.captchaToken !== undefined) variables['captchaToken'] = options.captchaToken;
  if (options.idempotencyKey !== undefined) variables['idempotencyKey'] = options.idempotencyKey;
  let answer: SubmitAnswer;
  try {
    answer = await client.request<SubmitAnswer>(SUBMIT_COLLECTION, variables, {
      mutation: true,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.csrfToken ? { headers: { 'X-CSRF-Token': options.csrfToken } } : {}),
      meta: { component: 'exponentialcms-forms' },
    });
  } catch (error) {
    throw mapSubmitError(error);
  }
  const payload = answer.submitCollection;
  if (!payload) throw new FormSubmitError('server', 'The site answered without a result.');
  return {
    status: payload.status === 'UPDATED' ? 'UPDATED' : 'COLLECTED',
    collectionId: typeof payload.collectionId === 'number' ? payload.collectionId : null,
    redirectUrl: payload.redirectUrl ? safeRedirectPath(payload.redirectUrl) : null,
  };
}

/**
 * What the controller passes to a submit function besides the values.
 *
 * @example
 * ```ts
 * import type { SubmitExtras } from '@exponentialcms/forms';
 *
 * function headersFor(extras: SubmitExtras): Record<string, string> {
 *   return { 'Idempotency-Key': extras.idempotencyKey };
 * }
 * ```
 */
export interface SubmitExtras {
  honeypot: string;
  idempotencyKey: string;
  captchaToken: string | undefined;
  signal: AbortSignal | undefined;
}

/**
 * A function that sends a form's values (what the adapters call).
 *
 * @example
 * ```ts
 * import { createFormController, type SubmitFunction } from '@exponentialcms/forms';
 *
 * // a form sent to a route of your own application instead of submitCollection
 * const submit: SubmitFunction = async (entered, extras) => {
 *   const response = await fetch('/api/contact', {
 *     method: 'POST',
 *     headers: { 'Content-Type': 'application/json', 'Idempotency-Key': extras.idempotencyKey },
 *     body: JSON.stringify({ values: entered, honeypot: extras.honeypot }),
 *     ...(extras.signal ? { signal: extras.signal } : {}),
 *   });
 *   if (!response.ok) throw new Error(`the server answered ${response.status}`);
 *   return { status: 'COLLECTED', collectionId: null, redirectUrl: null };
 * };
 * const controller = createFormController(form, { submit });
 * ```
 */
export type SubmitFunction = (values: FormValues, extras: SubmitExtras) => Promise<SubmitResult>;

/**
 * Options of {@link createCollectionSubmitter}.
 *
 * @example
 * ```ts
 * import { createCollectionSubmitter, type CollectionSubmitterOptions } from '@exponentialcms/forms';
 *
 * const options: CollectionSubmitterOptions = { contentId: 142, form, language: 'eng-GB' };
 * const submit = createCollectionSubmitter(client, options);
 * ```
 */
export interface CollectionSubmitterOptions {
  contentId: number;
  form: FormDefinition;
  language?: string;
  csrfToken?: string | (() => string | undefined);
  pieces?: KernelPieces;
}

/**
 * A {@link SubmitFunction} that sends with {@link submitCollection} (the values were checked by the controller
 * already; the server checks them again).
 *
 * @example
 * ```ts
 * import { createClient } from '@exponentialcms/client';
 * import { createCollectionSubmitter, createFormController } from '@exponentialcms/forms';
 *
 * const client = createClient({ url: 'https://www.example.com' });
 * const controller = createFormController(contact, { submit: createCollectionSubmitter(client, { contentId: 142, form: contact }) });
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export function createCollectionSubmitter(client: Pick<ExponentialClient, 'request'>, options: CollectionSubmitterOptions): SubmitFunction {
  return (values, extras) => {
    const csrf = typeof options.csrfToken === 'function' ? options.csrfToken() : options.csrfToken;
    return submitCollection(client, {
      contentId: options.contentId,
      form: options.form,
      values,
      honeypot: extras.honeypot,
      idempotencyKey: extras.idempotencyKey,
      validate: false,
      ...(extras.captchaToken !== undefined ? { captchaToken: extras.captchaToken } : {}),
      ...(extras.signal ? { signal: extras.signal } : {}),
      ...(options.language !== undefined ? { language: options.language } : {}),
      ...(csrf ? { csrfToken: csrf } : {}),
      ...(options.pieces ? { pieces: options.pieces } : {}),
    });
  };
}
