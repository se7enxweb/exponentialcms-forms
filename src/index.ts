/**
 * @exponentialcms/forms: the forms of an Exponential site (information collection) for any front end.
 *
 *   import { createClient } from '@exponentialcms/client';
 *   import { createCollectionSubmitter, createFormController } from '@exponentialcms/forms';
 *   import { feedbackFormForm } from './forms/forms.js'; // written by exponential-forms
 *
 *   const client = createClient({ url: 'https://www.example.com' });
 *   const form = createFormController(feedbackFormForm, { submit: createCollectionSubmitter(client, { contentId: 142, form: feedbackFormForm }) });
 */

export { STOCK_COLLECTORS, fieldOf, formFromClass, formsFromDescription } from './definition.js';
export type {
  CaptchaKind,
  FieldConstraintsInput,
  FieldKind,
  FormDefinition,
  FormField,
  FormOption,
  FormOptions,
  FormsClassDescription,
  FormsClassFieldDescription,
  FormsDescription,
} from './definition.js';
export {
  HONEYPOT_FIELD,
  KERNEL_MESSAGES,
  characterCount,
  honeypotProps,
  MAX_VALUE_LENGTH,
  initialValues,
  inputAttributes,
  integerOf,
  isKernelDate,
  isKernelEmail,
  own,
  parseFormData,
  toCollectionInput,
  toInputValue,
  validateField,
  validateForm,
} from './rules.js';
export type { CollectionFieldInput, FieldError, FieldErrorCode, FieldErrors, FieldValue, FormValues, InputAttributes, KernelMessages, PostedForm } from './rules.js';
export {
  FormSubmitError,
  FormValidationError,
  SUBMIT_COLLECTION,
  createCollectionSubmitter,
  createIdempotencyKey,
  mapSubmitError,
  submitCollection,
} from './submit.js';
export type { CollectionSubmitterOptions, FormSubmitErrorCode, SubmitCollectionOptions, SubmitExtras, SubmitFunction, SubmitResult } from './submit.js';
export { createFormController } from './controller.js';
export type { FormController, FormControllerOptions, FormError, FormState, FormStatus, ValidateMode } from './controller.js';
export { KERNEL_PIECES, KernelPieceMissingError, detectKernelPieces, requireKernelPiece } from './kernel.js';
export type { KernelPieceName, KernelPieces } from './kernel.js';
export { formFromContract, submitContractForm, toContractValues } from './contract.js';
export type { ContractFormDefinition, ContractFormField, ContractFormOptions, ContractFormRefusal, ContractFormsApi, ContractSubmitResult } from './contract.js';
export { controllerFor } from './adapter.js';
export type { ExponentialFormOptions } from './adapter.js';
export { inputValue, optionAttributes, valueFromInput } from './binding.js';
export type { InputTargetLike } from './binding.js';
