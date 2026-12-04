/**
 * Solid: `createForm`, a form controller behind a signal. The listener is removed when the owner (component or
 * root) is cleaned up.
 */

import { createSignal, getOwner, onCleanup, type Accessor } from 'solid-js';
import { controllerFor, type ExponentialFormOptions } from './adapter.js';
import { inputValue, valueFromInput, type InputTargetLike } from './binding.js';
import type { FormController, FormState } from './controller.js';
import type { FormDefinition } from './definition.js';
import { HONEYPOT_FIELD, honeypotProps, inputAttributes, type FieldValue, type InputAttributes } from './rules.js';

/** The attributes and handlers of a field's input for Solid (`<input {...form.field('email')} />`). */
export type SolidFieldProps = InputAttributes & {
  value?: string | string[];
  checked?: boolean;
  onInput: (event: { currentTarget: InputTargetLike }) => void;
  onChange: (event: { currentTarget: InputTargetLike }) => void;
  onBlur: () => void;
  'aria-invalid': boolean;
  'aria-describedby'?: string;
};

/** What {@link createForm} returns. */
export interface SolidExponentialForm {
  state: Accessor<FormState>;
  controller: FormController;
  field(identifier: string): SolidFieldProps;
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
 * ```tsx
 * import { createClient } from '@exponentialcms/client';
 * import { createForm } from '@exponentialcms/forms/solid';
 * import { feedbackFormForm } from './forms/forms.js';
 *
 * const client = createClient({ url: 'https://www.example.com' });
 *
 * export function Contact(props: { contentId: number }) {
 *   const form = createForm(feedbackFormForm, { client, contentId: props.contentId });
 *   return (
 *     <form onSubmit={form.handleSubmit} novalidate>
 *       <input {...form.field('email')} />
 *       <Show when={form.state().errors['email']}>{(e) => <p id={form.errorId('email')}>{e().message}</p>}</Show>
 *       <input {...form.honeypot()} />
 *       <button disabled={form.state().status === 'submitting'}>Send</button>
 *     </form>
 *   );
 * }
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
      const invalid = current.errors[identifier] !== undefined;
      const update = (event: { currentTarget: InputTargetLike }): void => controller.setValue(identifier, valueFromInput(definition, event.currentTarget));
      return {
        ...inputAttributes(definition),
        ...inputValue(definition, current.values[identifier]),
        onInput: update,
        onChange: update,
        onBlur: () => controller.touch(identifier),
        'aria-invalid': invalid,
        ...(invalid ? { 'aria-describedby': errorId(identifier) } : {}),
      };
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
