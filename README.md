# @exponentialcms/forms

[![CI](https://github.com/se7enxweb/exponentialcms-forms/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-forms/actions/workflows/ci.yml)

The forms of an [Exponential](https://github.com/se7enxweb/exponential) site in any front end. Exponential collects
form data through **information collection**: a content class marks some of its fields as collectors (the stock
`feedback_form`, contact forms, lead forms, job applications, polls), and visitors fill them in. This package:

- **generates** a form definition, a Zod schema and a Valibot schema per class from the description of the classes
  (`exponential-forms` CLI or `generateForms()`), as TypeScript that type-checks strictly;
- **validates** in the browser by the kernel's own rules (required, max length in characters, the kernel's e-mail
  pattern, integer ranges, options, dates), with the kernel's messages;
- **submits** with typed errors mapped from the server's answer, a honeypot field and an idempotency key;
- has thin adapters: `./react` (a hook), `./vue` (a composable), `./solid` (`createForm`) and `./qwik` (a
  `routeAction$` handler and page helpers).

> Status: 1.0.0, not published yet. Peer: `@exponentialcms/client`; `zod`, `valibot`, `react`, `vue`, `solid-js`
> optional. No runtime dependencies.

**The server's validation is authoritative.** The browser's check spares the visitor a round trip; the site checks
every value again, decides what is spam and what is stored.

```sh
npm install @exponentialcms/forms @exponentialcms/client zod   # or valibot, or neither
```

## What works on Exponential 6.0.15

Exponential 6.0.15 collects forms only through its HTML form (`content/action`). Its GraphQL API has no mutation
that collects, and `contentClasses` does not say which fields collect. Both are proposed kernel pieces
([docs/design.md](docs/design.md), section 4):

| Piece | What it adds | Until the kernel has it |
|---|---|---|
| `submitCollection` | the mutation, open to anonymous callers, with limits, honeypot, captcha and idempotency | `submit()` throws `KernelPieceMissingError` (piece `submitCollection`) |
| `classCollectors` | `ContentClassField.informationCollector` | name collectors: `collectors: { contact_form: [...] }` or `--collector`; the stock `feedback_form` is known |
| `fieldConstraints` | `ContentClassField.constraints` (max length, min, max, multiple, default) | give them with `constraints` / `--constraint`, or leave them to the server |
| `collectionInfo` | `Content.collection` (anonymous allowed, unique answers, captcha site key) | the page decides |
| `trustedProxy` | a server handler may pass the visitor's address for the limits | a server handler counts as one caller |

Everything else (generation, validation, the controller, the adapters) works today, and `@exponentialcms/mock`
carries the pieces so a front end can be built and tested end to end now.

## Generate the forms

```sh
# with a key that may read the schema (contentClasses is introspection); servers and CI only
EXPONENTIAL_API_KEY=expk_... npx exponential-forms --url https://www.example.com --out src/forms

# from a file (a contentClasses answer, exp:graphql:schema --format=summary, or codegen's description)
npx exponential-forms --input classes.json --collector contact_form:name,email,message --out src/forms
```

This writes `src/forms/forms.ts` (definitions and value types), `forms.zod.ts` and `forms.valibot.ts`:

```ts
import { feedbackFormForm, type FeedbackFormValues } from './forms/forms.js';
import { feedbackFormSchema } from './forms/forms.zod.js';

const parsed = feedbackFormSchema.safeParse(values); // the kernel's rules and messages
```

## Quick start: React

```tsx
import { createClient } from '@exponentialcms/client';
import { useExponentialForm } from '@exponentialcms/forms/react';
import { feedbackFormForm } from './forms/forms.js';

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

## Quick start: Vue

```vue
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

## Quick start: Solid

```tsx
import { createForm } from '@exponentialcms/forms/solid';

const form = createForm(feedbackFormForm, { client, contentId: 142 });
<form onSubmit={form.handleSubmit}><input {...form.field('email')} /><input {...form.honeypot()} /></form>;
```

## Quick start: Qwik (server action)

```tsx
import { routeAction$, Form } from '@builder.io/qwik-city';
import { createClient } from '@exponentialcms/client';
import { createFormAction, fieldAttributes, fieldErrorsOf, honeypotAttributes, idempotencyField } from '@exponentialcms/forms/qwik';

const send = createFormAction(feedbackFormForm, { client: createClient({ url: 'https://www.example.com' }), contentId: 142 });
export const useContact = routeAction$((data, ev) => send(data, ev));
// <Form action={action}><input {...fieldAttributes(feedbackFormForm, 'email', action.value)} />
//   <input {...honeypotAttributes()} /><input {...idempotencyField()} /></Form>
```

## API

| Export | What it does |
|---|---|
| `formFromClass(c, options)`, `formsFromDescription(d, options)` | form definitions from the classes (collectors only; warnings for what is left out) |
| `STOCK_COLLECTORS` | the collectors of the stock classes (`feedback_form`) |
| `validateField(field, value)`, `validateForm(form, values)` | the kernel's rules; errors by field with code and message |
| `KERNEL_MESSAGES`, `characterCount`, `isKernelEmail`, `isKernelDate` | the messages and predicates (generated schemas use them) |
| `initialValues`, `toCollectionInput`, `toInputValue`, `parseFormData` | values: defaults, the input format of `submitCollection`, posted forms |
| `inputAttributes`, `inputValue`, `valueFromInput`, `fieldOf` | native inputs for any framework |
| `HONEYPOT_FIELD`, `honeypotProps()` | the honeypot input |
| `optionAttributes`, `own`, `integerOf`, `MAX_VALUE_LENGTH` | options of a multiple select; own-property lookups; integers as the kernel reads them; the value cap |
| `submitCollection(client, options)`, `SUBMIT_COLLECTION` | sends a form (proposed mutation), variables only, never retried |
| `FormValidationError`, `FormSubmitError`, `mapSubmitError` | typed errors from the server's answer |
| `createIdempotencyKey()`, `createCollectionSubmitter()` | keys; a submit function for the controller |
| `createFormController(form, options)`, `controllerFor()` | the framework-neutral form state |
| `KERNEL_PIECES`, `KernelPieceMissingError`, `requireKernelPiece`, `detectKernelPieces` | the missing kernel pieces |
| `./generate`: `generateForms`, `fetchFormsDescription`, `descriptionFromJson`, `runCli` | the generator and the CLI |
| `./react`: `useExponentialForm` | a hook (useSyncExternalStore) with props getters |
| `./vue`: `useExponentialForm` | a composable with a shallow ref |
| `./solid`: `createForm` | a signal, cleaned up with its owner |
| `./qwik`: `createFormAction`, `fieldAttributes`, `fieldErrorsOf`, `actionFormError`, `honeypotAttributes`, `idempotencyField`, `validateFormData` | a server action and page helpers |

## Security notes

- **No key in the browser.** Forms are submitted anonymously (the proposed piece opens only `submitCollection` to
  anonymous callers, as `newsletterSubscribe` is opened today). A server action submits anonymously too.
- **Values only as variables**; never pasted into a document. The mutation is a `POST`, never cached, never retried
  by the client: a repeat uses the same idempotency key, so a lost answer is not stored twice.
- **No values in errors.** Field errors carry the identifier, a code and a message; failures carry codes and the
  request id. Nothing a visitor typed is logged by the package.
- **Honeypot.** A bot that fills it is sent on unchecked and answered as a person is; nothing is stored.
- **Redirects** from the server go through `safeRedirectPath` (paths of the site only).
- **CSRF**: a cookie session needs the form token (`csrfToken`, header `X-CSRF-Token`); cookieless calls need none.
- **The recipient address** of `feedback_form` is an ordinary field: hide it from the API
  (`graphql.ini HiddenFieldList[]`), or an anonymous query reads it.
- The threat model is in [docs/design.md](docs/design.md), section 3.

See [docs/guide.md](docs/guide.md) for the long version.

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).

The peer packages this one works with (`@exponentialcms/client`, and Zod, Valibot, React, Vue or Solid where you use
them) come under their own licenses, which apply to them as you install them.
