/**
 * Vue: `useExponentialForm`, a composable over the form controller. The state is a shallow ref replaced on every
 * change; the listener is removed when the component's scope ends.
 */

import { getCurrentScope, onScopeDispose, shallowRef, type ShallowRef } from 'vue';
import { controllerFor, type ExponentialFormOptions } from './adapter.js';
import { inputValue, valueFromInput, type InputTargetLike } from './binding.js';
import type { FormController, FormState } from './controller.js';
import type { FormDefinition } from './definition.js';
import { HONEYPOT_FIELD, honeypotProps, inputAttributes, type FieldValue, type InputAttributes } from './rules.js';

/** The attributes and listeners of a field's input for `v-bind` (Vue's names: `onInput`, `onChange`, `onBlur`). */
export type VueFieldAttrs = InputAttributes & {
  value?: string | string[];
  checked?: boolean;
  onInput: (event: { target: InputTargetLike }) => void;
  onChange: (event: { target: InputTargetLike }) => void;
  onBlur: () => void;
  'aria-invalid': boolean;
  'aria-describedby'?: string;
};

/** What {@link useExponentialForm} returns. */
export interface VueExponentialForm {
  state: Readonly<ShallowRef<FormState>>;
  controller: FormController;
  /** `<input v-bind="form.field('email')" />` */
  field(identifier: string): VueFieldAttrs;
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
 * ```vue
 * <script setup lang="ts">
 * import { createClient } from '@exponentialcms/client';
 * import { useExponentialForm } from '@exponentialcms/forms/vue';
 * import { feedbackFormForm } from './forms/forms.js';
 *
 * const form = useExponentialForm(feedbackFormForm, { client: createClient({ url: 'https://www.example.com' }), contentId: 142 });
 * </script>
 *
 * <template>
 *   <p v-if="form.state.value.status === 'success'">Thank you.</p>
 *   <form v-else @submit.prevent="form.submit" novalidate>
 *     <input v-bind="form.field('email')" />
 *     <p v-if="form.state.value.errors.email" :id="form.errorId('email')">{{ form.state.value.errors.email.message }}</p>
 *     <input v-bind="form.honeypot()" />
 *     <button :disabled="form.state.value.status === 'submitting'">Send</button>
 *   </form>
 * </template>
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
      const invalid = state.value.errors[identifier] !== undefined;
      const update = (event: { target: InputTargetLike }): void => controller.setValue(identifier, valueFromInput(definition, event.target));
      return {
        ...inputAttributes(definition),
        ...inputValue(definition, state.value.values[identifier]),
        onInput: update,
        onChange: update,
        onBlur: () => controller.touch(identifier),
        'aria-invalid': invalid,
        ...(invalid ? { 'aria-describedby': errorId(identifier) } : {}),
      };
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
