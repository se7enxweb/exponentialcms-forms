# Changelog

## 1.0.0 (not released yet)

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
- Added: `./react` (`useExponentialForm`), `./vue` (`useExponentialForm`), `./solid` (`createForm`) and `./qwik`
  (`createFormAction`, `fieldAttributes`, `fieldErrorsOf`, `actionFormError`, `honeypotAttributes`,
  `idempotencyField`, `validateFormData`).
