# @exponentialcms/forms: guide

How to show and send the forms of an Exponential site from a front end: setup, generation, validation, sending,
every adapter, spam protection, testing with the mock, and troubleshooting. The design and the threat model are in
[design.md](design.md).

## 1. How Exponential collects forms

A content class marks fields as **information collectors**. A page of that class (an object of `feedback_form`, for
example) shows its other fields as content and its collectors as a form. What a visitor sends is stored as a
**collection** (`ezinformationcollection`), mailed to the receiver the class's mail template names, and listed in
the administration under Setup, Collected information. `settings/collect.ini` decides per class (or per object)
whether anonymous visitors may send (`CollectAnonymousData`), whether a user may answer once, many times, or replace
their answer (`CollectionUserData`), whether a mail goes out, and where the visitor lands afterwards.

Exponential 6.0.15 or later (main) takes these posts over its API with the feature set `forms` of the API contract,
switched on with `rest.ini [ApiOperationSettings] EnabledSetList[]=forms`: send them with `submitContractForm`
(section 5a). The GraphQL mutation `submitCollection` (design.md section 4) is a proposed piece no release has yet;
`submitCollection()` of this package throws `KernelPieceMissingError` on a site without it.

## 2. Setup

```sh
npm install @exponentialcms/forms @exponentialcms/client
npm install zod        # if you want the Zod schemas
npm install valibot    # if you want the Valibot schemas
```

The browser needs no key: forms go out anonymously. The generator needs a key that may read the schema
(`contentClasses` is introspection): keep it in the environment of your build, never in the bundle.

## 3. Generating the forms

```sh
EXPONENTIAL_API_KEY=expk_... npx exponential-forms --url https://www.example.com --siteaccess site --out src/forms
```

| Option | Meaning |
|---|---|
| `--url`, `--siteaccess`, `--api-key-env` | read the classes from a site |
| `--input <file>` | read them from a file: a `contentClasses` answer, `exp:graphql:schema --format=summary`, or codegen's description |
| `--collector class:a,b` | the collectors of a class (until the kernel names them; the stock `feedback_form` is known) |
| `--constraint 'class/field:{"maxLength":100}'` | limits of a field (until the kernel answers them) |
| `--class <id>` | only these classes |
| `--captcha-class <id>` | a class that needs a captcha token |
| `--no-stock-collectors`, `--no-zod`, `--no-valibot`, `--forms-module` | what is written and how it imports |
| `--check` | CI: exit 1 when the files in `--out` are out of date |

In code: `generateForms(description, options)` returns `{ files, forms, warnings }`; `fetchFormsDescription()` reads
the classes, asking for the proposed `informationCollector` and `constraints` first and falling back when the kernel
does not have them (`description.pieces` says which). The answer of `fetchDescription()` of
`@exponentialcms/codegen` fits `generateForms()` as it is.

What is generated, per class:

- `forms.ts`: `<name>Form` (the `FormDefinition`, `as const satisfies FormDefinition`), `<Name>Values` (the type of
  the values), and `FORMS` / `FormValuesByClass` over all classes.
- `forms.zod.ts`: `<name>Schema` (`z.object`) and `<Name>Input`.
- `forms.valibot.ts`: `<name>Schema` (`v.object`) and `<Name>Input`.

The schemas check what the kernel checks, through the package's predicates, so the schemas, `validateForm()` and the
controller agree. Values: text kinds a string, integer `number | null`, checkbox `boolean`, selection the option ids
(`number[]`), country the codes (`string[]`). Datatypes the API cannot take (ezoption of polls, ezproductcategory)
are kept as `unsupported` with a warning and never sent; a captcha datatype makes `form.captcha` say so.

## 4. Validation

`validateField(field, value)` and `validateForm(form, values)` return errors with a code and a message:

| Code | When |
|---|---|
| `REQUIRED` | empty (after trimming), an unchecked required checkbox, no option chosen |
| `TOO_LONG` | more characters than the class allows (characters, not bytes or UTF-16 units) |
| `INVALID_EMAIL` | not an address by the kernel's pattern, or any control character (a line break would start a mail header) |
| `NOT_INTEGER`, `OUT_OF_RANGE` | not an integer; outside the class's min/max or the 32-bit column |
| `UNKNOWN_OPTION` | an option id the class does not have |
| `INVALID_DATE` | not a real date (`YYYY-MM-DD`), time (`HH:MM`) or date and time (`YYYY-MM-DDTHH:MM`) |
| `INVALID_VALUE` | the wrong type, several options for a single choice, a country code not of two capitals |
| `UNKNOWN_FIELD`, `NOT_COLLECTOR`, `CAPTCHA` | only from the server (and `CAPTCHA` from the controller without a token) |

Messages are the kernel's in American English; pass your own (`{ ...KERNEL_MESSAGES, required: '...' }`) to the
controller (`messages`) or the functions.

## 5. Sending

```ts
import { createClient } from '@exponentialcms/client';
import { createIdempotencyKey, submitCollection, FormValidationError, FormSubmitError, KernelPieceMissingError } from '@exponentialcms/forms';

const client = createClient({ url: 'https://www.example.com' });
try {
  const result = await submitCollection(client, { contentId: 142, form: feedbackFormForm, values, idempotencyKey: createIdempotencyKey() });
  if (result.redirectUrl) location.assign(result.redirectUrl);
} catch (error) {
  if (error instanceof FormValidationError) showFieldErrors(error.fieldErrors);      // source: 'client' or 'server'
  else if (error instanceof FormSubmitError) showMessage(error.code, error.retryAfterSeconds);
  else if (error instanceof KernelPieceMissingError) showMessage('not_available');
  else throw error;
}
declare function showFieldErrors(errors: import('@exponentialcms/forms').FieldErrors): void;
declare function showMessage(code: string, retryAfterSeconds?: number): void;
```

`FormSubmitError.code`: `rate_limited` (with `retryAfterSeconds`), `anonymous_not_allowed`, `already_collected`,
`forbidden`, `not_found` (missing, hidden, or not readable), `not_a_form`, `disabled`, `shield_challenge` (the
request shield wants a browser check: reload the page), `network`, `timeout`, `aborted`, `server`. `transient` says
whether trying again may work.

Options: `honeypot`, `captchaToken`, `idempotencyKey`, `language`, `csrfToken` (a cookie session's form token),
`signal`, `pieces` (fail before sending when the site lacks the piece), `validate: false` (leave all checks to the
server), `messages`.

### 5a. Sending through the API contract (feature set `forms`)

A site with the feature set `forms` (Exponential 6.0.15 or later (main), switched on with `rest.ini
[ApiOperationSettings] EnabledSetList[]=forms`) answers the definition of a form at run time, so nothing is
generated. Render only what `formFromContract` gives; it gives no form when the site says `apiSubmittable: false` (a
required field is hidden from the API) and never a field the definition leaves out:

```ts
import { formFromContract, parseFormData, submitContractForm, validateForm } from '@exponentialcms/forms';

// api: createFormsApi({ baseUrl }) of the API package, on the server; no key is needed to submit
const { form } = formFromContract(await api.formsDefinition({ nodeId: 60 }));
if (form) {
  const { values, honeypot } = parseFormData(form, await request.formData());
  const errors = validateForm(form, values);
  if (honeypot === '' && Object.keys(errors).length === 0) {
    const answer = await submitContractForm(api, 60, form, values); // ok, or code + fieldErrors (never a value)
  }
}
```

The contract has no honeypot, idempotency key or per-visitor limit: a server handler keeps those (the full-stack
starters of create-exponentialcms `--forms` do). See docs/design.md, section 3a.

## 6. The form controller

`createFormController(form, { submit, initialValues, validateOn, messages, onSuccess })` keeps one immutable state
(`values`, `errors`, `touched`, `formError`, `status`, `result`, `submitCount`, `honeypot`, `captchaToken`) and tells
its listeners about every change. `validateOn`: `blur` (default: a field is checked when left, and again on each
change once it has an error), `change`, or `submit`. `submit()` never throws: read the state. A second `submit()`
while one runs returns the same promise. The idempotency key stays the same while a submit may have reached the site
(network errors, timeouts, limits) and is renewed after a success, after field errors (nothing was stored), and on
`reset()`. `controllerFor(form, { client, contentId })` makes one that sends with `submitCollection`.

## 7. The adapters

All take `(form, options)` with `client` + `contentId`, or `submit`, plus the controller's options and `language`,
`csrfToken`, `pieces`.

- **React** (`@exponentialcms/forms/react`): `useExponentialForm()` returns `state`, `field(id)` (spread on an input,
  textarea or select: `name`, `id`, `type`, `required`, limits, `value`/`checked`, `onChange`, `onBlur`,
  `aria-invalid`, `aria-describedby`), `errorId(id)`, `honeypot`, `handleSubmit`, `setValue`, `setCaptchaToken`,
  `reset`. The controller is made once per component; give the component a `key` to start a new form.
- **Vue** (`@exponentialcms/forms/vue`): `useExponentialForm()` returns `state` (a shallow ref), `field(id)` for
  `v-bind` (`onInput`, `onChange`, `onBlur`), `honeypot()`, `submit` (use `@submit.prevent`). It stops listening and
  cancels a running submit when the component's scope ends.
- **Solid** (`@exponentialcms/forms/solid`): `createForm()` returns `state()` (a signal), `field(id)` (`onInput`,
  `onChange` reading `currentTarget`), `honeypot()`, `handleSubmit`. Cleaned up with its owner.
- **Qwik** (`@exponentialcms/forms/qwik`): `createFormAction(form, { client, contentId })` is the body of a
  `routeAction$`: it reads the posted fields (`parseFormData`), the honeypot and an idempotency key from the hidden
  field `idempotencyField()`, checks, sends, and answers `{ ok: true, status, redirectUrl }` or calls `fail()` with
  `{ ok: false, fieldErrors, formError }` and 400, 429, 403, 404, 501 (no kernel piece) or 502. The page uses
  `fieldAttributes(form, id, action.value)`, `fieldErrorsOf`, `actionFormError`, `honeypotAttributes()` and
  `validateFormData()` for an `onSubmit$` check. Nothing of Qwik is imported.
- **Multiple selects** in Vue and Solid: a select cannot take an array as its value there, so `field(id)` leaves
  `value` out for a multiple field; bind `option(id, optionValue)` (`value`, `selected`) on every option. React
  takes the array on the select, and has `option()` too.
- **Qwik without JavaScript**: `<Form action={action}>` posts as a plain HTML form when JavaScript has not loaded.
  The action runs on the server as usual, the page renders again with `action.value` (field errors through
  `fieldAttributes()` and `fieldErrorsOf()`), and the values the visitor typed are not echoed back by the package
  (no values in a failure): render them from the posted form yourself if you want them kept. The hidden
  `idempotencyField()` makes a repeated post of the same page count once; a fresh page gets a fresh key.
- **Anything else**: `inputAttributes`, `inputValue`, `valueFromInput` and the controller are framework-neutral;
  `parseFormData` reads any `FormData` in a Web `Request` handler.

## 8. Spam and abuse

- **Honeypot**: render `honeypotProps()` (or the adapter's) inside the form. It is off-screen, out of the tab
  order, hidden from screen readers and never auto-filled. A filled honeypot is sent on unchecked; the site answers
  `COLLECTED` and stores nothing.
- **Captcha**: give the class an `hcaptcha` or `recaptcha` collector (the extensions of the same names), render the
  provider's widget, and pass its token (`setCaptchaToken`, or the provider's own field in a posted form). The site
  verifies it.
- **Limits**: the site limits submissions per caller and per form (`RATE_LIMITED` with `retryAfter`). A server action
  is one caller for the site until the `trustedProxy` piece exists: raise its limit or exempt it on the site.
- **Request shield**: the shield checks form posts of `/content/action`; a rule for the API operation
  `SubmitCollection` belongs to the proposed piece. A shield challenge is `shield_challenge`: the visitor reloads.

## 9. Testing with the mock

`@exponentialcms/mock` carries the proposed piece: `submitCollection` in its default schema, `informationCollector`
and `constraints` in `contentClasses`, and the stock `feedback_form`.

```ts
import { createClient } from '@exponentialcms/client';
import { createMockServer, mockSite } from '@exponentialcms/mock';
import { submitCollection } from '@exponentialcms/forms';

const mock = createMockServer({ site: mockSite().content('feedback_form', { name: 'Contact' }), collections: { perCaller: 5 } });
const client = createClient({ url: 'https://www.example.com', fetch: mock.fetch });
await submitCollection(client, { contentId: 50, form: feedbackFormForm, values });
mock.collections(50); // what was stored
```

Pass a schema without the mutation to test the `KernelPieceMissingError` path.

## 10. Revalidation and caching

A form changes no content, so no cache needs purging when one is sent; the mutation is never cached. When an editor
changes the form's class (a new collector, a new limit), generate the forms again (`exponential-forms --check` in CI
catches it) and deploy.

## 11. Troubleshooting

| Symptom | Cause |
|---|---|
| `KernelPieceMissingError: ... submitCollection` | the site's kernel has no `submitCollection` yet (6.0.15 has not) |
| `exponential-forms: ... INTROSPECTION_DISABLED` | `contentClasses` needs a key with `graphql:read` (`--api-key-env`) |
| warning `no class collects information` | the kernel does not name collectors: pass `--collector class:field,...` |
| `FormValidationError` with `source: 'server'` for a field the browser accepted | the class has a limit the definition does not know (generate again, or the `fieldConstraints` piece) |
| `shield_challenge` | the request shield wants a browser check: reload the page, or exempt the API operation |
| `rate_limited` from a server action | every visitor counts as the server: raise the limit for it |
| `forbidden` with a session cookie | the session's form token is missing: pass `csrfToken` |
