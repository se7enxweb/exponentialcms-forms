/**
 * Solid: `createForm`, a form controller behind a signal. The listener is removed when the owner (component or
 * root) is cleaned up.
 */

import { createSignal, getOwner, onCleanup, type Accessor } from 'solid-js';
import { controllerFor, type ExponentialFormOptions } from './adapter.js';
import { inputValue, optionAttributes, valueFromInput, type InputTargetLike } from './binding.js';
import type { FormController, FormState } from './controller.js';
import type { FormDefinition } from './definition.js';
import { HONEYPOT_FIELD, honeypotProps, inputAttributes, own, type FieldValue, type InputAttributes } from './rules.js';

/**
 * The attributes and handlers of a field's input for Solid (`<input {...form.field('email')} />`).
 *
 * @example
 * ```ts
 * import type { SolidFieldProps } from '@exponentialcms/forms/solid';
 *
 * function describe(props: SolidFieldProps): string {
 *   return `${props.name}${props['aria-invalid'] ? ' (invalid)' : ''}`;
 * }
 * ```
 */
export type SolidFieldProps = InputAttributes & {
  value?: string | string[];
  checked?: boolean;
  onInput: (event: { currentTarget: InputTargetLike }) => void;
  onChange: (event: { currentTarget: InputTargetLike }) => void;
  onBlur: () => void;
  'aria-invalid': boolean;
  'aria-describedby'?: string;
};

/**
 * What {@link createForm} returns.
 *
 * @example
 * ```ts
 * import { createForm, type SolidExponentialForm } from '@exponentialcms/forms/solid';
 *
 * // in a component: form.state() is a signal
 * const contact: SolidExponentialForm = createForm(feedbackFormForm, { client, contentId: 142 });
 * ```
 */
export interface SolidExponentialForm {
  state: Accessor<FormState>;
  controller: FormController;
  field(identifier: string): SolidFieldProps;
  /** The attributes of an `<option>` (`value`, `selected`): bind them on every option of a multiple select. */
  option(identifier: string, optionValue: number | string): { value: string; selected: boolean };
  errorId(identifier: string): string;
  honeypot(): ReturnType<typeof honeypotProps> & { value: string; onInput: (event: { currentTarget: { value: string } }) => void };
  setValue(identifier: string, value: FieldValue): void;
  setCaptchaToken(token: string | undefined): void;
  /** `<form onSubmit={form.handleSubmit}>` */
  handleSubmit(event?: { preventDefault(): void }): Promise<FormState>;
  reset(): void;
}

/**
 * A form of an Exponential site in a Solid component. Read `state()` in JSX: it is a signal.
 *
 * @example
 * ```ts
 * import { createClient } from '@exponentialcms/client';
 * import { createForm } from '@exponentialcms/forms/solid';
 *
 * const client = createClient({ url: 'https://www.example.com' });
 *
 * // in a component; feedbackFormForm comes from src/forms/forms.ts, written by exponential-forms. In JSX:
 * // <form onSubmit={form.handleSubmit}>, <input {...form.field('email')} />, <input {...form.honeypot()} />, and
 * // <p id={form.errorId('email')}> with form.state().errors['email']?.message
 * const form = createForm(feedbackFormForm, { client, contentId: 142 });
 * const sending = () => form.state().status === 'submitting';
 * ```
 */
export function createForm(form: FormDefinition, options: ExponentialFormOptions): SolidExponentialForm {
  const controller = controllerFor(form, options);
  const [state, setState] = createSignal<FormState>(controller.getState(), { equals: false });
  const stop = controller.subscribe((next) => setState(() => next));
  if (getOwner()) {
    onCleanup(() => {
      stop();
      controller.abort();
    });
  }
  const errorId = (identifier: string): string => `exp-${identifier}-error`;
  return {
    state,
    controller,
    field(identifier) {
      const definition = form.fields.find((f) => f.identifier === identifier);
      if (!definition) throw new RangeError(`The form ${form.classIdentifier} has no field ${identifier}`);
      const current = state();
      const invalid = own(current.errors, identifier) !== undefined;
      const update = (event: { currentTarget: InputTargetLike }): void => controller.setValue(identifier, valueFromInput(definition, event.currentTarget));
      return {
        ...inputAttributes(definition),
        // a multiple select cannot take an array as its value here: each option says whether it is chosen (option())
        ...(definition.multiple ? {} : inputValue(definition, own(current.values, identifier))),
        onInput: update,
        onChange: update,
        onBlur: () => controller.touch(identifier),
        'aria-invalid': invalid,
        ...(invalid ? { 'aria-describedby': errorId(identifier) } : {}),
      };
    },
    option(identifier, optionValue) {
      const definition = form.fields.find((f) => f.identifier === identifier);
      if (!definition) throw new RangeError(`The form ${form.classIdentifier} has no field ${identifier}`);
      return optionAttributes(definition, own(state().values, identifier), optionValue);
    },
    errorId,
    honeypot: () => ({ ...honeypotProps(HONEYPOT_FIELD), value: state().honeypot, onInput: (event) => controller.setHoneypot(event.currentTarget.value) }),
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
