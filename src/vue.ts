/**
 * Vue: `useExponentialForm`, a composable over the form controller. The state is a shallow ref replaced on every
 * change; the listener is removed when the component's scope ends.
 */

import { getCurrentScope, onScopeDispose, shallowRef, type ShallowRef } from 'vue';
import { controllerFor, type ExponentialFormOptions } from './adapter.js';
import { inputValue, optionAttributes, valueFromInput, type InputTargetLike } from './binding.js';
import type { FormController, FormState } from './controller.js';
import type { FormDefinition } from './definition.js';
import { HONEYPOT_FIELD, honeypotProps, inputAttributes, own, type FieldValue, type InputAttributes } from './rules.js';

/**
 * The attributes and listeners of a field's input for `v-bind` (Vue's names: `onInput`, `onChange`, `onBlur`).
 *
 * @example
 * ```ts
 * import type { VueFieldAttrs } from '@exponentialcms/forms/vue';
 *
 * function describe(attrs: VueFieldAttrs): string {
 *   return `${attrs.name}${attrs['aria-invalid'] ? ' (invalid)' : ''}`;
 * }
 * ```
 */
export type VueFieldAttrs = InputAttributes & {
  value?: string | string[];
  checked?: boolean;
  onInput: (event: { target: InputTargetLike }) => void;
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
 * import { useExponentialForm, type VueExponentialForm } from '@exponentialcms/forms/vue';
 *
 * // in setup(): form.state.value is the current state
 * const contact: VueExponentialForm = useExponentialForm(feedbackFormForm, { client, contentId: 142 });
 * ```
 */
export interface VueExponentialForm {
  state: Readonly<ShallowRef<FormState>>;
  controller: FormController;
  /** `<input v-bind="form.field('email')" />` */
  field(identifier: string): VueFieldAttrs;
  /** The attributes of an `<option>` (`value`, `selected`): bind them on every option of a multiple select. */
  option(identifier: string, optionValue: number | string): { value: string; selected: boolean };
  errorId(identifier: string): string;
  honeypot(): ReturnType<typeof honeypotProps> & { value: string; onInput: (event: { target: { value: string } }) => void };
  setValue(identifier: string, value: FieldValue): void;
  setCaptchaToken(token: string | undefined): void;
  /** `<form @submit.prevent="form.submit">` */
  submit(): Promise<FormState>;
  reset(): void;
}

/**
 * A form of an Exponential site in a Vue component (`setup`).
 *
 * @example
 * ```ts
 * import { createClient } from '@exponentialcms/client';
 * import { useExponentialForm } from '@exponentialcms/forms/vue';
 *
 * // in <script setup lang="ts">; feedbackFormForm comes from src/forms/forms.ts, written by exponential-forms.
 * // The template binds v-bind="form.field('email')" and v-bind="form.honeypot()" on inputs, shows
 * // form.state.value.errors.email?.message, and submits the form element with form.submit (prevent the default).
 * const form = useExponentialForm(feedbackFormForm, { client: createClient({ url: 'https://www.example.com' }), contentId: 142 });
 * ```
 */
export function useExponentialForm(form: FormDefinition, options: ExponentialFormOptions): VueExponentialForm {
  const controller = controllerFor(form, options);
  const state = shallowRef<FormState>(controller.getState());
  const stop = controller.subscribe((next) => {
    state.value = next;
  });
  if (getCurrentScope()) {
    onScopeDispose(() => {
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
      const invalid = own(state.value.errors, identifier) !== undefined;
      const update = (event: { target: InputTargetLike }): void => controller.setValue(identifier, valueFromInput(definition, event.target));
      return {
        ...inputAttributes(definition),
        // a multiple select cannot take an array as its value here: each option says whether it is chosen (option())
        ...(definition.multiple ? {} : inputValue(definition, own(state.value.values, identifier))),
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
      return optionAttributes(definition, own(state.value.values, identifier), optionValue);
    },
    errorId,
    honeypot: () => ({ ...honeypotProps(HONEYPOT_FIELD), value: state.value.honeypot, onInput: (event) => controller.setHoneypot(event.target.value) }),
    setValue: controller.setValue,
    setCaptchaToken: controller.setCaptchaToken,
    submit: controller.submit,
    reset: controller.reset,
  };
}

export type { ExponentialFormOptions } from './adapter.js';
