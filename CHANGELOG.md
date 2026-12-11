# Changelog

## 1.0.3 (2026-12-10)

- Updated: Published from GitHub Actions with npm provenance: the package page on npmjs.com links the commit
  and the workflow run that built this version. The code is the same as in 1.0.2.

## 1.0.2 (2026-12-09)

The first release on npm. The GitHub tag v1.0.0 marks an earlier state of this work and was never published
to npm; everything since the start of the package is listed here.

- Added: `npm run docs:api` writes docs/api-reference.md from the TSDoc of every entry point (`.`, `./generate`,
  `./react`, `./vue`, `./solid`, `./qwik`); every export has a summary and a type-checked example, and
  `npm run docs:check` type-checks every TypeScript block of the README and docs/ against the built package.
- Updated: the README follows the package standard (install with peers, quick start, API reference, configuration,
  errors, runtime compatibility, security, related packages, documentation); the doc examples compile.
- Updated: what a site needs is said as "Exponential 6.0.15 or later (main)" with the feature set `forms` of the API
  contract, switched on with `rest.ini [ApiOperationSettings] EnabledSetList[]=forms`, instead of kernel pull request
  numbers (README, docs, source comments).
- Added: runtime cases (test/runtime/cases.mjs) run in Node.js, Bun, Deno and workerd by CI against an echo server:
  the kernel rules, posted `FormData`, idempotency keys, sending through the client (variables only, never retried,
  `AbortSignal`), the form controller and the Qwik action.
- Updated: CI runs the runtime matrix, and the release gates block a merge.
- Updated: the development pin of `@exponentialcms/client` follows its main branch, whose fetch is called as a plain
  function: the old pin called the runtime's fetch as a method of the client, which workerd refuses ("Illegal
  invocation"), so every send failed there as `network`. The forms code itself calls no stored fetch as a method.
- Updated: The license expression is `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`, in that order everywhere.
  LICENSING.md explains the choice, the texts are in the root (LICENSE-*) and in LICENSES/ with REUSE.toml, so
  GitHub and npm both detect the licenses.
- Added: CONTRIBUTING.md, and the release workflow: a tag `v<version>` on main publishes the package to npm with
  provenance after the release gates (metadata, license, docs, npm pack contents, publint, Are the types wrong?).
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
