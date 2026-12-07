# @exponentialcms/forms

[![CI](https://github.com/se7enxweb/exponentialcms-forms/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-forms/actions/workflows/ci.yml)
[![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue.svg)](LICENSING.md)

The forms of an [Exponential](https://github.com/se7enxweb/exponential) site in any front end, for developers who
build a React, Vue, Solid or Qwik front end (or a server handler) on top of an Exponential site. Exponential collects
form data through **information collection**: a content class marks some of its fields as collectors (the stock
`feedback_form`, contact forms, lead forms, job applications, polls), and visitors fill them in. This package
generates a form definition, a Zod schema and a Valibot schema per class (`exponential-forms` CLI or
`generateForms()`); validates in the browser by the kernel's own rules (required, max length in characters, the
kernel's e-mail pattern, integer ranges, options, dates) with the kernel's messages; reads a form's definition from
the site at run time through the API contract (`formFromContract`); and submits with typed errors, a honeypot field
and an idempotency key. Thin adapters: `./react` (a hook), `./vue` (a composable), `./solid` (`createForm`) and
`./qwik` (a `routeAction$` handler and page helpers).

**The server's validation is authoritative.** The browser's check spares the visitor a round trip; the site checks
every value again, decides what is spam and what is stored.

## Install

> Not on npm yet: until the first release, install from GitHub with
> `npm i github:se7enxweb/exponentialcms-forms github:se7enxweb/exponentialcms-client`.

```bash
npm i @exponentialcms/forms @exponentialcms/client
npm i zod        # or valibot, or neither: only for the generated schemas
```

| Peer dependency | Version | Needed for |
|---|---|---|
| `@exponentialcms/client` | ^1.0.0 | always (sending with `submitCollection`, `detectKernelPieces`) |
| `zod` | ^3.25.0 or ^4.0.0 (optional) | the generated `forms.zod.ts` |
| `valibot` | ^1.0.0 (optional) | the generated `forms.valibot.ts` |
| `react` | >=18 (optional) | `@exponentialcms/forms/react` |
| `vue` | ^3.4.0 (optional) | `@exponentialcms/forms/vue` |
| `solid-js` | ^1.8.0 (optional) | `@exponentialcms/forms/solid` |

No runtime dependencies. The Qwik adapter uses structural types and imports nothing of Qwik.

### What the site needs

| Exponential | What works |
|---|---|
| 6.0.15 or later (main) with the feature set `forms` of the API contract (`rest.ini [ApiOperationSettings] EnabledSetList[]=forms`) | the definition of a form at run time (`formsDefinition`) and sending it (`formsSubmit`): `formFromContract`, `submitContractForm` |
| any 6.0.15 or later | generation from `contentClasses` (with the collectors named: `collectors` or `--collector`; the stock `feedback_form` is known), validation, the controller and every adapter |

The GraphQL mutation `submitCollection` and the class fields `informationCollector` and `constraints` are proposed
kernel pieces that no release has yet ([docs/design.md](docs/design.md), section 4). Until a site has one,
`submitCollection()` throws `KernelPieceMissingError` naming it, and `@exponentialcms/mock` carries the pieces so a
front end can be built and tested end to end now:

| Piece | What it adds | Until the kernel has it |
|---|---|---|
| `submitCollection` | the mutation, open to anonymous callers, with limits, honeypot, captcha and idempotency | send through the API contract (`submitContractForm`); `submitCollection()` throws `KernelPieceMissingError` |
| `classCollectors` | `ContentClassField.informationCollector` | name collectors: `collectors: { contact_form: [...] }` or `--collector`; the stock `feedback_form` is known |
| `fieldConstraints` | `ContentClassField.constraints` (max length, min, max, multiple, default) | give them with `constraints` / `--constraint`, or leave them to the server |
| `collectionInfo` | `Content.collection` (anonymous allowed, unique answers, captcha site key) | the page decides |
| `trustedProxy` | a server handler may pass the visitor's address for the limits | a server handler counts as one caller |

## Quick start

A server route that reads the form's definition from the site, checks what a visitor posted by the kernel's rules,
and sends it (the API contract; no key is needed to submit):

```ts
import { formFromContract, parseFormData, submitContractForm, validateForm } from '@exponentialcms/forms';

// api: createFormsApi({ baseUrl: 'https://www.example.com' }) of the API package
export async function POST(request: Request): Promise<Response> {
  const { form } = formFromContract(await api.formsDefinition({ nodeId: 60 }));
  if (!form) return new Response('This form cannot be sent here.', { status: 409 });
  const { values, honeypot } = parseFormData(form, await request.formData());
  if (honeypot !== '') return Response.json({ ok: true }); // a bot: answered as a person is, nothing is sent
  const errors = validateForm(form, values);
  if (Object.keys(errors).length > 0) return Response.json({ ok: false, errors }, { status: 422 });
  const answer = await submitContractForm(api, 60, form, values); // never repeats a value in an error
  return Response.json(answer, { status: answer.ok ? 200 : answer.status || 502 });
}
```

### Generate the forms

```bash
# with a key that may read the schema (contentClasses is introspection); servers and CI only
EXPONENTIAL_API_KEY=expk_... npx exponential-forms --url https://www.example.com --out src/forms

# from a file (a contentClasses answer, exp:graphql:schema --format=summary, or codegen's description)
npx exponential-forms --input classes.json --collector contact_form:name,email,message --out src/forms
```

This writes `src/forms/forms.ts` (definitions and value types), `forms.zod.ts` and `forms.valibot.ts`. In the blocks
below `feedbackFormForm` is the definition `forms.ts` exports for the stock `feedback_form`.

### React

```tsx
import { createClient } from '@exponentialcms/client';
import { useExponentialForm } from '@exponentialcms/forms/react';

const client = createClient({ url: 'https://www.example.com' }); // anonymous: never a key in the browser

export function Contact({ contentId }: { contentId: number }) {
  const form = useExponentialForm(feedbackFormForm, { client, contentId });
  if (form.state.status === 'success') return <p>Thank you.</p>;
  return (
    <form onSubmit={form.handleSubmit} noValidate>
      <label htmlFor="exp-email">Email</label>
      <input {...form.field('email')} />
      {form.state.errors['email'] && <p id={form.errorId('email')}>{form.state.errors['email'].message}</p>}
      <input {...form.honeypot} />
      {form.state.formError && <p role="alert">{form.state.formError.message}</p>}
      <button disabled={form.state.status === 'submitting'}>Send</button>
    </form>
  );
}
```

### Vue

```html
<script setup lang="ts">
import { createClient } from '@exponentialcms/client';
import { useExponentialForm } from '@exponentialcms/forms/vue';
import { feedbackFormForm } from './forms/forms.js';

const form = useExponentialForm(feedbackFormForm, { client: createClient({ url: 'https://www.example.com' }), contentId: 142 });
</script>

<template>
  <form @submit.prevent="form.submit" novalidate>
    <input v-bind="form.field('email')" />
    <p v-if="form.state.value.errors.email" :id="form.errorId('email')">{{ form.state.value.errors.email.message }}</p>
    <input v-bind="form.honeypot()" />
    <button :disabled="form.state.value.status === 'submitting'">Send</button>
  </form>
</template>
```

### Solid and Qwik

```ts
import { createForm } from '@exponentialcms/forms/solid';
import { createFormAction } from '@exponentialcms/forms/qwik';

// Solid, in a component: <form onSubmit={contact.handleSubmit}><input {...contact.field('email')} /> ...
const contact = createForm(feedbackFormForm, { client, contentId: 142 });

// Qwik City: export const useContact = routeAction$((data, ev) => send(data, ev));
// the page spreads fieldAttributes(), honeypotAttributes() and idempotencyField() on its inputs
const send = createFormAction(feedbackFormForm, { client, contentId: 142 });
```

The long version, with every adapter, spam protection, testing with the mock and troubleshooting, is
[docs/guide.md](docs/guide.md).

## API reference

Every export of every entry point, with its signature and an example, is in
**[docs/api-reference.md](docs/api-reference.md)** (generated from the TSDoc of `src/` by `npm run docs:api`; CI
fails when it is out of date). The main exports:

| Export | What it does |
|---|---|
| `formFromContract(definition, options)`, `submitContractForm(api, nodeId, form, values)`, `toContractValues` | forms of the API contract's feature set `forms`: the fields that can be sent, and the answer mapped |
| `formFromClass(c, options)`, `formsFromDescription(d, options)`, `STOCK_COLLECTORS` | form definitions from the classes (collectors only; warnings for what is left out) |
| `validateField(field, value)`, `validateForm(form, values)` | the kernel's rules; errors by field with code and message |
| `KERNEL_MESSAGES`, `characterCount`, `isKernelEmail`, `isKernelDate` | the messages and predicates (generated schemas use them) |
| `initialValues`, `toCollectionInput`, `toInputValue`, `parseFormData` | values: defaults, the input format of `submitCollection`, posted forms |
| `inputAttributes`, `inputValue`, `valueFromInput`, `optionAttributes`, `fieldOf` | native inputs for any framework |
| `HONEYPOT_FIELD`, `honeypotProps()`, `createIdempotencyKey()` | spam protection and repeat-safe submits |
| `submitCollection(client, options)`, `createCollectionSubmitter()`, `SUBMIT_COLLECTION` | sends a form with the proposed mutation, variables only, never retried |
| `createFormController(form, options)`, `controllerFor()` | the framework-neutral form state |
| `KERNEL_PIECES`, `KernelPieceMissingError`, `requireKernelPiece`, `detectKernelPieces` | the proposed kernel pieces |
| `./generate`: `generateForms`, `fetchFormsDescription`, `descriptionFromJson`, `runCli` | the generator and the CLI |
| `./react`, `./vue`: `useExponentialForm`; `./solid`: `createForm` | the adapters |
| `./qwik`: `createFormAction`, `fieldAttributes`, `fieldErrorsOf`, `actionFormError`, `honeypotAttributes`, `idempotencyField`, `validateFormData` | a server action and page helpers |

## Configuration

Options of the form controller (`createFormController`) and of the adapters (`useExponentialForm`, `createForm`,
which take the same options plus `client` and `contentId`):

| Option | Type | Default | Meaning |
|---|---|---|---|
| `client` | `Pick<ExponentialClient, 'request'>` | (adapters) | the client that sends with `submitCollection`; anonymous in a browser |
| `contentId` | `number` | (adapters) | the content object id of the form |
| `submit` | `SubmitFunction` | `createCollectionSubmitter(client, ...)` | sends the values: your own route, a server action, `submitContractForm`, a test |
| `initialValues` | `FormValues` | the class defaults | values to start with |
| `validateOn` | `'change' \| 'blur' \| 'submit'` | `'blur'` | when fields are checked before the submit |
| `messages` | `KernelMessages` | `KERNEL_MESSAGES` (American English) | the messages of the browser's check |
| `onSuccess` | `(result: SubmitResult) => void` | none | called after a successful submit |
| `language` | `string` | the site's | the language of the server's messages |
| `csrfToken` | `string \| (() => string \| undefined)` | none | the form token of a cookie session (header `X-CSRF-Token`) |
| `pieces` | `KernelPieces` | unknown: the server decides | the kernel pieces the site offers; without `submitCollection` nothing is sent |

`submitCollection(client, options)` takes `contentId`, `form`, `values` and `honeypot`, `captchaToken`,
`idempotencyKey`, `language`, `csrfToken`, `signal`, `pieces`, `validate` (default `true`) and `messages`.
`formFromClass` / `formsFromDescription` take `collectors`, `stockCollectors` (default `true`), `constraints` and
`captchaClasses`; `formFromContract` takes `hiddenFields`. The CLI options are listed by `exponential-forms --help`
and in [docs/guide.md](docs/guide.md), section 3.

## Errors

| Error | When |
|---|---|
| `FormValidationError` (`fieldErrors`, `source: 'client' \| 'server'`) | fields were refused, by the browser's check (nothing was sent) or by the site; codes `REQUIRED`, `TOO_LONG`, `INVALID_EMAIL`, `NOT_INTEGER`, `OUT_OF_RANGE`, `UNKNOWN_OPTION`, `INVALID_DATE`, `INVALID_VALUE`, `UNKNOWN_FIELD`, `NOT_COLLECTOR`, `CAPTCHA` |
| `FormSubmitError` (`code`, `transient`, `retryAfterSeconds`, `requestId`) | the form was not sent for another reason: `rate_limited`, `anonymous_not_allowed`, `already_collected`, `forbidden`, `not_found`, `not_a_form`, `disabled`, `shield_challenge`, `network`, `timeout`, `aborted`, `server` |
| `KernelPieceMissingError` (`piece`, `signature`) | a feature needs a proposed kernel piece the site does not offer (`submitCollection` ...) |
| `TypeError` | a programming mistake: a `contentId` that is not a positive integer, an adapter without `client` and `contentId` or `submit` |

The form controller and the adapters never throw from `submit()`: they put the error into `state.formError` (and
the field errors into `state.errors`). `submitContractForm` never throws either: it answers `{ ok: false, code,
status, fieldErrors }` with the codes `invalid`, `unknown_field`, `not_api_submittable`, `already_submitted`,
`unauthorized`, `forbidden`, `not_found`, `rate_limited`, `bad_request`, `network` or `error`. No error carries a value
the visitor typed. Every code is explained in [docs/guide.md](docs/guide.md).

## Runtime compatibility

| Runtime | Supported | Tested in CI |
|---|---|---|
| Node.js | 20, 22, 24 | yes (unit tests, docs; runtime cases on 22) |
| Bun | 1.x | yes (runtime cases, Bun 1.4) |
| Deno | 2.x | yes (runtime cases, Deno 2.9) |
| Cloudflare Workers (workerd) | current | yes (runtime cases in workerd through Miniflare: the main entry and `./qwik`; `./generate` and the CLI need `node:fs` and are not for Workers) |
| Vercel / Netlify edge, Deno Deploy | current | not tested in CI (the same standard `fetch`, `FormData`, `AbortSignal` and Web Crypto as workerd and Deno) |
| Browsers | current Chrome, Firefox, Safari, Edge | not tested in CI (standard Web APIs only; the adapters are unit-tested under Node) |
| React, Vue, Solid | React 18 and later, Vue 3.4 and later, Solid 1.8 and later | yes (unit tests with React 19, Vue 3.5 and Solid 1.9 in Node) |
| Qwik | Qwik City 1.x (`routeAction$`) | not tested in CI with Qwik itself (structural types; the action handler is unit-tested with plain objects and in the runtime cases) |
| Zod, Valibot | Zod 3.25 and 4, Valibot 1 | yes (the generated schemas are compiled and run with Zod 4 and Valibot 1) |
| TypeScript | 5.x (built with 5.9) | yes |
| Module formats | ESM and CommonJS, both typed | yes (publint, arethetypeswrong) |
| Exponential | 6.0.15 or later (main) | not tested in CI against a site (the API contract and the proposed pieces are tested with `@exponentialcms/mock`) |

The runtime cases ([test/runtime/cases.mjs](test/runtime/cases.mjs)) cover, over real HTTP in each runtime: the
kernel's rules, posted forms read from the runtime's own `FormData` and `Request`, idempotency keys from Web Crypto,
sending through the client (variables only, never retried, `AbortSignal`), the form controller and the Qwik action.

## Security

- **No key in the browser.** Forms are submitted anonymously: through the API contract (`formsSubmit` needs no key)
  or the proposed `submitCollection`, which is open to anonymous callers. A browser bundle may hold the site's URL
  and the form's content id, nothing else. A server action submits anonymously too.
- **The generator's key stays on the server.** `exponential-forms --url` and `fetchFormsDescription` need a key that
  may read the schema (`contentClasses` is introspection): keep it in the environment of the build or CI
  (`EXPONENTIAL_API_KEY`, `--api-key-env`), never in a file the bundle includes. The generated files hold no key.
- **Values only as variables**, never pasted into a document. The mutation is a `POST`, never cached, never retried
  by the client: a repeat uses the same idempotency key, so a lost answer is not stored twice.
- **The honeypot and the idempotency key are not authentication.** The honeypot only turns away simple bots (one
  that fills it is answered as a person is, and nothing is stored); the idempotency key only stops one submission
  being stored twice. Who may send a form is decided by the site (`collect.ini`, the `content/read` policy, the
  API's rate limits), and a captcha where the class has one.
- **No values in errors.** Field errors carry the identifier, a code and a message; failures carry codes and the
  request id. Nothing a visitor typed is logged by the package.
- **Redirects** from the server go through `safeRedirectPath` (paths of the site only).
- **CSRF**: a cookie session needs the form token (`csrfToken`, header `X-CSRF-Token`); cookieless calls need none.
- **The recipient address** of `feedback_form` is an ordinary field: hide it from the API
  (`graphql.ini HiddenFieldList[]`), or an anonymous query reads it. `formFromContract` never renders a field the
  site leaves out, and `hiddenFields` hides more on the app's side.
- The threat model is in [docs/design.md](docs/design.md), section 3.

## Related packages

- [@exponentialcms/client](https://github.com/se7enxweb/exponentialcms-client): the GraphQL client that sends the forms
- [@exponentialcms/api](https://github.com/se7enxweb/exponentialcms-api): the API contract's clients
  (`createFormsApi`: `formsDefinition`, `formsSubmit`)
- [@exponentialcms/codegen](https://github.com/se7enxweb/exponentialcms-codegen): the description of the classes
  (`fetchDescription()` fits `generateForms()`)
- [@exponentialcms/mock](https://github.com/se7enxweb/exponentialcms-mock): a mock site that carries the proposed
  pieces, for tests
- [@exponentialcms/react](https://github.com/se7enxweb/exponentialcms-react),
  [@exponentialcms/vue](https://github.com/se7enxweb/exponentialcms-vue): the framework integrations
- [create-exponentialcms](https://github.com/se7enxweb/create-exponentialcms): full-stack starters with forms
  (`--forms`)

## Documentation

| | |
|---|---|
| [docs/guide.md](docs/guide.md) | setup, generation, validation, sending, every adapter, spam protection, testing, troubleshooting |
| [docs/design.md](docs/design.md) | the design, the threat model and the proposed kernel pieces |
| [docs/api-reference.md](docs/api-reference.md) | every export, generated from the source |
| [CHANGELOG.md](CHANGELOG.md) | what changed |

Exponential itself: [doc.exponential.earth](https://doc.exponential.earth/) and
[github.com/se7enxweb/exponential](https://github.com/se7enxweb/exponential).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).

The peer packages this one works with (`@exponentialcms/client`, and Zod, Valibot, React, Vue or Solid where you use
them) come under their own licenses, which apply to them as you install them.
