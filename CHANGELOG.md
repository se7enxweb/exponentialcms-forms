# Changelog

## 1.0.0 (not released yet)

- Updated: `submitContractForm` maps 422 `unknown_field` of `formsSubmit` (a field the site does not offer, refused
  since the fix of kernel PR #419): code `unknown_field`, and `UNKNOWN_FIELD` with a fixed message for each field of the
  form the site names; a field that is not in the form is left out, and no value is repeated.
- Added: forms on the API contract's feature set `forms` (kernel PR #419): `formFromContract` (the fields of
  `formsDefinition` it can send; no form when the site says `apiSubmittable: false`, a required field cannot be sent or
  the app hides it), `toContractValues` and `submitContractForm` (the answer of `formsSubmit` mapped: 422 `invalid`
  with field errors that never carry a value, 409 `not_api_submittable` and `already_submitted`, 401, 403, 404, 429).
- Added: form definitions from the description of the content classes (`formFromClass`, `formsFromDescription`):
  collector fields only, a kind per datatype, constraints, options, defaults, captcha, warnings for what is left out;
  `STOCK_COLLECTORS` for the stock `feedback_form` on kernels that do not name collectors.
- Added: the kernel's validation rules for collected values (`validateField`, `validateForm`, `KERNEL_MESSAGES`,
  `characterCount`, `isKernelEmail`, `isKernelDate`) with the codes of the proposed `submitCollection`.
- Added: values in the input format of `submitCollection` (`toCollectionInput`, `toInputValue`, `initialValues`),
  posted forms (`parseFormData`) and native inputs (`inputAttributes`, `inputValue`, `valueFromInput`).
- Added: `submitCollection()` with typed errors (`FormValidationError`, `FormSubmitError`, `mapSubmitError`), a
  honeypot (`HONEYPOT_FIELD`, `honeypotProps`), idempotency keys (`createIdempotencyKey`), CSRF tokens for cookie
  sessions and safe redirects.
- Added: the framework-neutral form controller (`createFormController`, `controllerFor`, `createCollectionSubmitter`).
- Added: the missing kernel pieces (`KERNEL_PIECES`, `KernelPieceMissingError`, `requireKernelPiece`,
  `detectKernelPieces`): `submitCollection`, `classCollectors`, `fieldConstraints`, `collectionInfo`, `trustedProxy`.
- Added: `./generate`: `generateForms` (definitions, Zod and Valibot schemas as TypeScript), `fetchFormsDescription`,
  `descriptionFromJson`, `runCli`, and the CLI `exponential-forms`.
- Added: `optionAttributes()` and `option()` on the React, Vue and Solid adapters, for multiple selects bound per
  option; `own()`, `integerOf()`, `MAX_VALUE_LENGTH`.
- Updated: after review: `reset()` starts a new generation, so a submit right after it runs and an earlier submit
  settles without touching the state; `aborted` is transient (the key is kept), and changed values after a failed
  attempt get a new idempotency key; field-error maps have no prototype and every lookup reads own properties
  (a field named `constructor`); only an unknown `submitCollection` (or its types) means the piece is missing,
  other `VALIDATION` errors stay errors; the generated banner strips control characters and U+2028/U+2029, and a
  schema hash is taken only when it looks like one; integers drop spaces as the kernel does, years 1 to 99 are
  real years, values are capped at 65535 characters; React cancels a running submit on unmount.
- Added: `./react` (`useExponentialForm`), `./vue` (`useExponentialForm`), `./solid` (`createForm`) and `./qwik`
  (`createFormAction`, `fieldAttributes`, `fieldErrorsOf`, `actionFormError`, `honeypotAttributes`,
  `idempotencyField`, `validateFormData`).
