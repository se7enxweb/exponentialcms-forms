/** Between field values and native inputs: what an input shows and what an input event means, for every adapter. */

import type { FormField } from './definition.js';
import type { FieldValue } from './rules.js';

/** The part of an input, textarea or select element an event's target has (structural: no DOM types needed). */
export interface InputTargetLike {
  value: string;
  checked?: boolean;
  selectedOptions?: ArrayLike<{ value: string }>;
}

/**
 * The value of a field read from an input element: a checkbox's `checked`, a multiple select's chosen options, a
 * number input's integer (null when empty, NaN when not an integer, so the check says so), else the text.
 *
 * @example
 * ```ts
 * import { valueFromInput } from '@exponentialcms/forms';
 *
 * input.addEventListener('input', () => form.setValue(field.identifier, valueFromInput(field, input)));
 * declare const input: HTMLInputElement;
 * declare const field: import('@exponentialcms/forms').FormField;
 * declare const form: import('@exponentialcms/forms').FormController;
 * ```
 */
export function valueFromInput(field: FormField, target: InputTargetLike): FieldValue {
  switch (field.kind) {
    case 'checkbox':
      return target.checked === true;
    case 'integer': {
      const text = target.value.trim();
      return text === '' ? null : /^-?[0-9]+$/.test(text) ? Number(text) : Number.NaN;
    }
    case 'select':
    case 'country': {
      const chosen = target.selectedOptions ? Array.from(target.selectedOptions, (o) => o.value) : [target.value];
      const values = chosen.filter((v) => v !== '');
      return field.kind === 'select' ? values.map((v) => (/^-?[0-9]+$/.test(v) ? Number(v) : Number.NaN)) : values;
    }
    default:
      return target.value;
  }
}

/**
 * What an input shows for a value: the text, an integer as digits, a selection as the option ids (a list for a
 * multiple select, else the first), a checkbox as `checked`.
 *
 * @example
 * ```ts
 * import { inputValue } from '@exponentialcms/forms';
 *
 * inputValue(topicsField, [2]); // { value: '2' }
 * declare const topicsField: import('@exponentialcms/forms').FormField;
 * ```
 */
export function inputValue(field: FormField, value: FieldValue | undefined): { value: string | string[] } | { checked: boolean } {
  switch (field.kind) {
    case 'checkbox':
      return { checked: value === true };
    case 'integer':
      return { value: typeof value === 'number' && Number.isFinite(value) ? String(value) : '' };
    case 'select':
    case 'country': {
      const list = Array.isArray(value) ? (value as readonly (number | string)[]).map(String) : [];
      return { value: field.multiple ? list : (list[0] ?? '') };
    }
    default:
      return { value: typeof value === 'string' ? value : '' };
  }
}
