/**
 * The framework-neutral form controller every adapter wraps: values, errors, touched fields and the status of the
 * submit, as one immutable state object that listeners are told about.
 */

import type { FormDefinition } from './definition.js';
import { KernelPieceMissingError } from './kernel.js';
import { KERNEL_MESSAGES, initialValues, own, validateField, validateForm, type FieldError, type FieldErrors, type FieldValue, type FormValues, type KernelMessages } from './rules.js';
import { FormSubmitError, FormValidationError, createIdempotencyKey, type SubmitFunction, type SubmitResult } from './submit.js';

/**
 * Where a form is: being filled in, being sent, sent, or refused.
 *
 * @example
 * ```ts
 * import type { FormStatus } from '@exponentialcms/forms';
 *
 * const busy = (status: FormStatus): boolean => status === 'submitting';
 * ```
 */
export type FormStatus = 'idle' | 'submitting' | 'success' | 'error';

/**
 * A form-level error (not a field): what to tell the visitor.
 *
 * @example
 * ```ts
 * import type { FormError } from '@exponentialcms/forms';
 *
 * const error: FormError | null = controller.getState().formError;
 * if (error?.code === 'rate_limited') console.log(`try again in ${error.retryAfterSeconds ?? 60} s`);
 * declare const controller: import('@exponentialcms/forms').FormController;
 * ```
 */
export interface FormError {
  /** The code of {@link FormSubmitError}, or `kernel_piece_missing`, or `unknown`. */
  readonly code: string;
  readonly message: string;
  readonly retryAfterSeconds: number | undefined;
}

/**
 * The state of a form at one moment. A new object after every change, so frameworks can compare by reference.
 *
 * @example
 * ```ts
 * import type { FormState } from '@exponentialcms/forms';
 *
 * controller.subscribe((state: FormState) => console.log(state.status, Object.keys(state.errors), state.submitCount));
 * declare const controller: import('@exponentialcms/forms').FormController;
 * ```
 */
export interface FormState {
  readonly values: FormValues;
  readonly errors: FieldErrors;
  readonly touched: Readonly<Record<string, boolean>>;
  readonly formError: FormError | null;
  readonly status: FormStatus;
  readonly result: SubmitResult | null;
  readonly submitCount: number;
  readonly honeypot: string;
  readonly captchaToken: string | undefined;
}

/**
 * When fields are checked before the submit: on every change, when a field is left (default), or only on submit.
 *
 * @example
 * ```ts
 * import { createFormController, type ValidateMode } from '@exponentialcms/forms';
 *
 * const mode: ValidateMode = 'submit'; // check nothing before the visitor sends
 * const controller = createFormController(form, { submit, validateOn: mode });
 * declare const submit: import('@exponentialcms/forms').SubmitFunction;
 * ```
 */
export type ValidateMode = 'change' | 'blur' | 'submit';

/**
 * Options of {@link createFormController}.
 *
 * @example
 * ```ts
 * import { createCollectionSubmitter, createFormController, type FormControllerOptions } from '@exponentialcms/forms';
 *
 * const options: FormControllerOptions = {
 *   submit: createCollectionSubmitter(client, { contentId: 142, form }),
 *   validateOn: 'change',
 *   onSuccess: (result) => { if (result.redirectUrl) location.assign(result.redirectUrl); },
 * };
 * const controller = createFormController(form, options);
 * ```
 */
export interface FormControllerOptions {
  /** Sends the values (see `createCollectionSubmitter`). */
  submit: SubmitFunction;
  /** Values to start with, over the class defaults. */
  initialValues?: FormValues;
  validateOn?: ValidateMode;
  messages?: KernelMessages;
  /** Called after a successful submit (for example to follow `result.redirectUrl`). */
  onSuccess?: (result: SubmitResult) => void;
}

/**
 * A form controller: read with `getState()`, follow with `subscribe()`, change with the methods.
 *
 * @example
 * ```ts
 * import { createFormController, type FormController } from '@exponentialcms/forms';
 *
 * const controller: FormController = createFormController(form, { submit });
 * const stop = controller.subscribe((state) => console.log(state.status));
 * controller.setValue('email', 'ada@example.com');
 * controller.touch('email');
 * if (controller.validate()) await controller.submit();
 * stop();
 * declare const submit: import('@exponentialcms/forms').SubmitFunction;
 * ```
 */
export interface FormController {
  readonly form: FormDefinition;
  getState(): FormState;
  subscribe(listener: (state: FormState) => void): () => void;
  setValue(identifier: string, value: FieldValue): void;
  /** Marks a field as left by the visitor (checks it in `blur` mode). */
  touch(identifier: string): void;
  setHoneypot(value: string): void;
  setCaptchaToken(token: string | undefined): void;
  /** Checks every field now; returns whether the form may be sent. */
  validate(): boolean;
  /** Sends the form. A second call while one runs returns the same promise. Never throws: read the state. */
  submit(): Promise<FormState>;
  /** Back to the start, with a new idempotency key. */
  reset(): void;
  /** Cancels a running submit. */
  abort(): void;
}

function formErrorOf(error: unknown): FormError {
  if (error instanceof FormSubmitError) return { code: error.code, message: error.message, retryAfterSeconds: error.retryAfterSeconds };
  if (error instanceof KernelPieceMissingError) {
    return { code: 'kernel_piece_missing', message: 'This site cannot take forms over its API yet.', retryAfterSeconds: undefined };
  }
  return { code: 'unknown', message: 'The form could not be sent.', retryAfterSeconds: undefined };
}

/**
 * Makes a form controller for a definition. The idempotency key stays the same for repeated submits until one
 * succeeds (a lost answer is not stored twice) and is renewed after a success and on `reset()`.
 *
 * @example
 * ```ts
 * import { createClient } from '@exponentialcms/client';
 * import { createCollectionSubmitter, createFormController } from '@exponentialcms/forms';
 *
 * const client = createClient({ url: 'https://www.example.com' });
 * const form = createFormController(contact, { submit: createCollectionSubmitter(client, { contentId: 142, form: contact }) });
 * form.subscribe((state) => console.log(state.status, Object.keys(state.errors)));
 * form.setValue('email', 'ada@example.com');
 * await form.submit();
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * ```
 */
export function createFormController(form: FormDefinition, options: FormControllerOptions): FormController {
  const messages = options.messages ?? KERNEL_MESSAGES;
  const mode = options.validateOn ?? 'blur';
  const start = (): FormState => ({
    values: { ...initialValues(form), ...options.initialValues },
    errors: {},
    touched: {},
    formError: null,
    status: 'idle',
    result: null,
    submitCount: 0,
    honeypot: '',
    captchaToken: undefined,
  });
  let state = start();
  let idempotencyKey = createIdempotencyKey();
  // the key was sent and the site may have stored that submission: changed values then need a new key
  let keySent = false;
  // every reset() starts a new generation; a submit of an earlier one settles without touching the state
  let generation = 0;
  let running: Promise<FormState> | undefined;
  let controller: AbortController | undefined;
  const renewKey = (): void => {
    idempotencyKey = createIdempotencyKey();
    keySent = false;
  };
  const listeners = new Set<(state: FormState) => void>();

  const set = (next: Partial<FormState>): void => {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener(state);
  };

  const checkOne = (identifier: string, values: FormValues): FieldErrors => {
    const field = form.fields.find((f) => f.identifier === identifier);
    const errors: Record<string, FieldError> = Object.fromEntries(Object.entries(state.errors).filter(([name]) => name !== identifier));
    const found = field ? validateField(field, own(values, identifier), messages) : undefined;
    if (found) errors[identifier] = found;
    return errors;
  };

  const known = (identifier: string): boolean => form.fields.some((f) => f.identifier === identifier);

  const api: FormController = {
    form,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setValue(identifier, value) {
      if (!known(identifier)) throw new RangeError(`The form ${form.classIdentifier} has no field ${identifier}`);
      if (keySent && !Object.is(own(state.values, identifier), value)) renewKey();
      const values = { ...state.values, [identifier]: value };
      const recheck = mode === 'change' || own(state.errors, identifier) !== undefined || (mode === 'blur' && own(state.touched, identifier) === true);
      set({ values, errors: recheck ? checkOne(identifier, values) : state.errors, ...(state.status === 'success' ? { status: 'idle', result: null } : {}) });
    },
    touch(identifier) {
      if (!known(identifier) || own(state.touched, identifier) === true) return;
      const touched = { ...state.touched, [identifier]: true };
      set({ touched, errors: mode === 'submit' ? state.errors : checkOne(identifier, state.values) });
    },
    setHoneypot(value) {
      set({ honeypot: value });
    },
    setCaptchaToken(token) {
      const errors: Record<string, FieldError> = { ...state.errors };
      if (token) delete errors['captcha'];
      set({ captchaToken: token, errors });
    },
    validate() {
      const errors: Record<string, FieldError> = { ...validateForm(form, state.values, messages) };
      if (form.captcha !== null && !state.captchaToken) errors['captcha'] = { field: 'captcha', code: 'CAPTCHA', message: messages.captcha };
      set({ errors });
      return Object.keys(errors).length === 0;
    },
    submit() {
      if (running) return running;
      const touched: Record<string, boolean> = {};
      for (const f of form.fields) touched[f.identifier] = true;
      set({ touched, submitCount: state.submitCount + 1, formError: null });
      // a bot that filled the honeypot is sent on as it is, so the site can answer it as it answers a person
      if (state.honeypot === '' && !api.validate()) {
        set({ status: 'error' });
        return Promise.resolve(state);
      }
      const mine = new AbortController();
      const own = generation;
      controller = mine;
      const signal = mine.signal;
      set({ status: 'submitting' });
      keySent = true;
      const current = (): boolean => own === generation;
      const attempt: Promise<FormState> = options
        .submit(state.values, { honeypot: state.honeypot, idempotencyKey, captchaToken: state.captchaToken, signal })
        .then(
          (result) => {
            if (!current()) return state;
            renewKey();
            set({ status: 'success', result, errors: {}, formError: null });
            options.onSuccess?.(result);
            return state;
          },
          (error: unknown) => {
            if (!current()) return state;
            if (error instanceof FormValidationError) {
              // nothing was stored: the next submit is a new attempt
              renewKey();
              set({ status: 'error', errors: { ...error.fieldErrors } });
            } else {
              if (!(error instanceof FormSubmitError) || !error.transient) renewKey();
              set({ status: 'error', formError: formErrorOf(error) });
            }
            return state;
          },
        )
        .finally(() => {
          if (running === attempt) running = undefined;
          if (controller === mine) controller = undefined;
        });
      running = attempt;
      return attempt;
    },
    reset() {
      generation++;
      controller?.abort();
      controller = undefined;
      running = undefined;
      renewKey();
      state = start();
      for (const listener of [...listeners]) listener(state);
    },
    abort() {
      controller?.abort();
    },
  };
  return api;
}
