/**
 * React: `useExponentialForm`, a hook over the form controller (useSyncExternalStore), with props getters for native
 * inputs, the honeypot and the form element.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { controllerFor, type ExponentialFormOptions } from './adapter.js';
import { inputValue, optionAttributes, valueFromInput, type InputTargetLike } from './binding.js';
import type { FormController, FormState } from './controller.js';
import type { FormDefinition } from './definition.js';
import { HONEYPOT_FIELD, honeypotProps, inputAttributes, own, type FieldValue, type InputAttributes } from './rules.js';

/**
 * The props of a field's input, textarea or select.
 *
 * @example
 * ```ts
 * import type { ReactFieldProps } from '@exponentialcms/forms/react';
 *
 * function describe(props: ReactFieldProps): string {
 *   return `${props.name}${props['aria-invalid'] ? ' (invalid)' : ''}`;
 * }
 * ```
 */
export type ReactFieldProps = InputAttributes & {
  value?: string | string[];
  checked?: boolean;
  onChange: (event: { target: InputTargetLike }) => void;
  onBlur: () => void;
  'aria-invalid': boolean;
  'aria-describedby'?: string;
};

/**
 * What {@link useExponentialForm} returns.
 *
 * @example
 * ```ts
 * import { useExponentialForm, type ReactExponentialForm } from '@exponentialcms/forms/react';
 *
 * function useContact(): ReactExponentialForm {
 *   return useExponentialForm(feedbackFormForm, { client, contentId: 142 });
 * }
 * ```
 */
export interface ReactExponentialForm {
  state: FormState;
  controller: FormController;
  /** The props of a field's input (spread them: `<input {...form.field('email')} />`). */
  field(identifier: string): ReactFieldProps;
  /** The props of an `<option>` of a select or country field (`value`, `selected`); React's `value` on the select does the same. */
  option(identifier: string, optionValue: number | string): { value: string; selected: boolean };
  /** The id of a field's error message element (`aria-describedby` points to it while there is an error). */
  errorId(identifier: string): string;
  /** The props of the honeypot input (render it inside the form). */
  honeypot: ReturnType<typeof honeypotProps> & { value: string; onChange: (event: { target: { value: string } }) => void };
  setValue(identifier: string, value: FieldValue): void;
  setCaptchaToken(token: string | undefined): void;
  /** `<form onSubmit={form.handleSubmit}>`: prevents the browser's submit and sends the form. */
  handleSubmit(event?: { preventDefault(): void }): Promise<FormState>;
  reset(): void;
}

/**
 * A form of an Exponential site in a React component. The controller is made once per component; later changes of
 * `options` are not picked up (use a `key` to start a new form).
 *
 * @example
 * ```tsx
 * import { createClient } from '@exponentialcms/client';
 * import { useExponentialForm } from '@exponentialcms/forms/react';
 * // feedbackFormForm: from src/forms/forms.ts, written by exponential-forms
 *
 * const client = createClient({ url: 'https://www.example.com' });
 *
 * export function Contact({ contentId }: { contentId: number }) {
 *   const form = useExponentialForm(feedbackFormForm, { client, contentId });
 *   if (form.state.status === 'success') return <p>Thank you.</p>;
 *   return (
 *     <form onSubmit={form.handleSubmit} noValidate>
 *       <label htmlFor="exp-email">Email</label>
 *       <input {...form.field('email')} />
 *       {form.state.errors['email'] && <p id={form.errorId('email')}>{form.state.errors['email'].message}</p>}
 *       <input {...form.honeypot} />
 *       <button disabled={form.state.status === 'submitting'}>Send</button>
 *     </form>
 *   );
 * }
 * ```
 */
export function useExponentialForm(form: FormDefinition, options: ExponentialFormOptions): ReactExponentialForm {
  const [controller] = useState(() => controllerFor(form, options));
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  // a submit still running when the component goes away is cancelled
  useEffect(() => () => controller.abort(), [controller]);
  const idPrefix = useRef(`exp-`);
  const errorId = useCallback((identifier: string) => `${idPrefix.current}${identifier}-error`, []);

  const fieldOrThrow = (identifier: string) => {
    const definition = form.fields.find((f) => f.identifier === identifier);
    if (!definition) throw new RangeError(`The form ${form.classIdentifier} has no field ${identifier}`);
    return definition;
  };
  const field = (identifier: string): ReactFieldProps => {
    const definition = fieldOrThrow(identifier);
    const invalid = own(state.errors, identifier) !== undefined;
    return {
      ...inputAttributes(definition, idPrefix.current),
      ...inputValue(definition, own(state.values, identifier)),
      onChange: (event) => controller.setValue(identifier, valueFromInput(definition, event.target)),
      onBlur: () => controller.touch(identifier),
      'aria-invalid': invalid,
      ...(invalid ? { 'aria-describedby': errorId(identifier) } : {}),
    };
  };

  return {
    state,
    controller,
    field,
    option: (identifier, optionValue) => optionAttributes(fieldOrThrow(identifier), own(state.values, identifier), optionValue),
    errorId,
    honeypot: { ...honeypotProps(HONEYPOT_FIELD), value: state.honeypot, onChange: (event) => controller.setHoneypot(event.target.value) },
    setValue: controller.setValue,
    setCaptchaToken: controller.setCaptchaToken,
    handleSubmit: (event) => {
      event?.preventDefault();
      return controller.submit();
    },
    reset: controller.reset,
  };
}

export type { ExponentialFormOptions } from './adapter.js';
