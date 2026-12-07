# @exponentialcms/forms: design

Status: 1.0.0. Written before the code (phase 1), updated where the build taught us something.

This package lets a front end built on the TypeScript SDK show and submit the forms of an Exponential site:
information collection, the kernel feature behind feedback forms, contact forms, lead forms, job applications and
polls. It generates a form definition, a Zod schema and a Valibot schema per content class from the description of
the classes, validates in the browser by the kernel's own rules, and submits with typed errors, in React, Vue, Solid
and Qwik.

The one rule that shapes everything: **the server's validation is authoritative.** Everything the browser checks is
a convenience for the visitor; the kernel checks every value again, decides what is spam and what is stored, and the
package maps its answer back onto the fields.

## 1. What the kernel offers today (Exponential 6.0.15)

Read from the kernel source: `kernel/private/classes/views/content/collectinformation.php` (the view behind
`content/action` with `ActionCollectInformation`), `kernel/classes/ezinformationcollection.php`,
`ezinformationcollectionattribute.php`, `kernel/content/module.php`, `kernel/infocollector/*`, `settings/collect.ini`,
the datatypes in `kernel/classes/datatypes/*`, the GraphQL API in `kernel/classes/graphql/*`
(`expgraphqlclasscatalogue.php`, `expgraphqltypes.php`, `expgraphqlmutations.php`,
`expgraphqlmutationextension.php`, `expgraphqlerror.php`), `extension/cjw_newsletter/classes/graphql/*`,
`extension/hcaptcha`, `extension/recaptcha` and `extension/exp_request_shield` (rules and README), and the class
packages in `var/storage/packages/7x/*` (`feedback_form`, `poll`, `ng_contact_form`, `ng_lead_form`,
`ng_job_application_form`, `cjw_feedback_form`).

### 1.1 Information collection

| Piece | Today | Notes |
|---|---|---|
| Which fields collect | **yes**, per class attribute: `is_information_collector` | Set in the class editor. `feedback_form`: `sender_name`, `subject`, `message`, `email` collect; `name`, `description`, `recipient` do not. `ng_contact_form`: first and last name, email, message, `gdpr_consent` (required checkbox), `newsletter_1_consent`, `referer`. |
| Datatypes that can collect | **yes** | `isInformationCollector()` is true for ezstring, eztext, ezemail, ezinteger, ezboolean, ezselection, ezdate, ezdatetime, eztime, ezcountry, ezoption, ezproductcategory, and the captcha datatypes of the `hcaptcha` and `recaptcha` extensions. ezfloat cannot collect. |
| Submitting | **web form only**: `POST /content/action` with `ActionCollectInformation`, `ContentObjectID`, `ContentNodeID` and one POST variable per attribute, named by the **object attribute id** (`ContentObjectAttribute_ezstring_data_text_<id>`) | The view checks `can_read` on the object (policy `content/read`; there is no policy of its own), then `CollectAnonymousData`, then the user data handling, then validates each collector with `validateCollectionAttributeHTTPInput()`. |
| Anonymous visitors | **yes**, by default | `collect.ini [CollectionSettings] CollectAnonymousData=enabled`, per type in `CollectAnonymousDataList[]` or per object through the attribute `collection_anonymous`. |
| One answer per user | **yes** | `CollectionUserData=multiple` (default), `unique` (refused when the user has one) or `overwrite`; polls default to `unique`. An anonymous user is identified by **the session id** (`eZInformationCollection::generateUserIdentifier()`), so `unique` means nothing for a caller without a session cookie. |
| Mail | **yes** | `SendEmail=enabled` (polls: disabled); the template `content/collectedinfomail/<type>.tpl` sets subject, receiver, cc, bcc, sender, reply-to and `redirect_to_node_id`. The receiver falls back to `[InformationCollectionSettings] EmailReceiver`, then `AdminEmail`. Every address is checked with `eZMail::validate()`, header values are stripped of line breaks. |
| After the post | redirect or result page | `DisplayHandling` (`result`, `redirect`, `node`), `RedirectURL`; `content/collectedinfo/<node>` shows the result. The view stores the collection id in the session (`InformationCollectionMap`). |
| Reading the collections | admin only | `infocollector/overview`, `collectionlist`, `view`, `export` (policy `infocollector/read`). Not on any API. |
| An order quirk | -- | The view creates and stores the `ezinformationcollection` row **before** it validates; an invalid post leaves an empty collection row behind. The API piece below must validate first. |

### 1.2 Validation rules of the datatypes (what the browser must mirror)

| Datatype | Collection rule (`validateCollectionAttributeHTTPInput`) |
|---|---|
| ezstring | Must be a string. Empty after trim: invalid when required. Longer than the class's **max length** in characters (`data_int1`, 0 = none): invalid. Optional "trim the stored value". |
| eztext | Empty after trim: invalid when required. No length limit (column limit only). |
| ezemail | Empty after trim: invalid when required. Else `eZMail::validate()` (a strict pattern: dot-atom or quoted local part, a domain with a TLD of 2+ letters or an IPv4 literal) **and no control character at all** (a line break in an address would start a mail header). |
| ezinteger | Must be an integer (leading zeros allowed, must fit the 32 bit signed column). Optional **min** and/or **max** (`HAS_MIN_VALUE`, `HAS_MAX_VALUE`, `HAS_MIN_MAX_VALUE`), inclusive. |
| ezboolean | Required means **must be checked** (`1`, `true`, `on`); `0`/`false` from a hidden field does not fill it. Optional: always valid. |
| ezselection | Only ids of the class's options count; one id unless the class is multi-select (`is_multiselect`); required: at least one known id. |
| ezdate | Year, month and day all given or all empty; required: all given; then a real calendar date. |
| ezdatetime, eztime | As ezdate with hour and minute. |
| ezcountry | One (or, multi-select, several) country codes of the site's country list. |
| ezoption, ezproductcategory | Shop and poll datatypes with forms of their own: left to the site's templates (see 2.5). |
| hcaptcha, recaptcha | The token of the provider, verified against its API with the site's secret. |

The messages are the kernel's ("Input required.", "The input text is too long. The maximum number of characters
allowed is %1.", "The email address is not valid.", "The number is not within the required range %1 - %2" ...). The
package uses the same wording in American English.

### 1.3 The GraphQL API

| Piece | Today | Notes |
|---|---|---|
| A mutation that collects | **no** | No mutation of the kernel or of an extension names collection (`grep collect|submit` over `kernel/classes/graphql`: none). REST v1/v2 have none either. |
| `contentClasses` (the summary codegen reads) | **yes**, introspection only | Per field: `identifier fieldName name description datatype graphqlType mapped required translatable searchable options`. **Not** `is_information_collector`, **not** max length, min/max, multi-select or the date/time options. Anonymous callers are refused (`INTROSPECTION_DISABLED`) unless `Introspection=enabled`. |
| Mutations for anonymous callers | **yes, by extension** | `expGraphQLMutationExtension::anonymousMutationFields()`: an operation whose every root field is named there passes the anonymous rule without `AnonymousMutations=enabled`; all other rules stay (`MutationsEnabled`, POST only, the key scope `graphql:write`, the session's `X-CSRF-Token`). The resolver must guard itself: policy, rate limits. |
| The precedent | `cjw_newsletter`: `newsletterSubscribe(email, lists, consentVersion, ...)` | Open to anonymous callers, its own guard (`CjwNewsletterGraphQLGuard::refusal()`: the kernel's rules in the same order and codes, then the policy `newsletter/subscribe`), limits per caller and per address (`CjwNewsletterSignupLimits`, answering `RATE_LIMITED` with the seconds to wait), **the same answer for every address** (no account enumeration), refusals audited without the address. The forms piece follows it rule for rule. |
| Errors | `extensions.code`: `BAD_USER_INPUT`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `DISABLED`, `VALIDATION` (a document the schema rejects) ... | A code once released stays. Field validation of `createContent` is reported as one `BAD_USER_INPUT` message without the field in `extensions`. |
| Rate limits | **yes** | `RateLimitAnonymous=120` per IP and minute, `RateLimit=600` per user or key, `RateLimitPublicKey=3000`, answered `429 RATE_LIMITED` with `Retry-After`. |
| CORS | **yes** | `kernel/private/rest/classes/cors.php`: `AllowedOrigins[]`, credentials only when configured. |

### 1.4 Spam protection around forms

- **Request shield** (`exp_request_shield`, enforcing as installed): `EXP-POST` allows POST only to known form
  paths (`/content/action`, `/api/**` ...); `EXP-ORIGIN` refuses a form posted from another website (403);
  `EXP-FORMS` puts the browser check in front of `/content/action` once per half hour; `/api/**` is an API path
  (`EXP-API`), so a `fetch()` from a script gets `429` with `Request-Shield-Challenge` (the client's
  `ExponentialShieldChallengeError`) when a challenge rule covers it, which it cannot solve. A browser that solved
  the check on a page of the site carries its pass cookie on a same-origin call.
- **Captcha**: `hcaptcha` and `recaptcha` are collector datatypes: add an attribute of that type to the class and
  the view verifies the token. Their libraries still post over plain HTTP in places; the API piece verifies over
  HTTPS only.
- **Honeypot**: none in the kernel.
- **CSRF**: `ezformtoken` protects the web form; the GraphQL end point requires `X-CSRF-Token` for a mutation sent
  with a session cookie, and requires nothing of a cookieless anonymous call (there is no session to ride on).

### 1.5 How the SDK sends mutations

`@exponentialcms/client` sends a mutation as `POST`, never retries it unless `retryMutations`, and signs in with
`anonymous()` (no header), `apiKey()` (servers only) or `bearerToken()`. **An anonymous call or a public read key
cannot run a mutation today**: `refusal()` answers `FORBIDDEN` ("Sign in to change content.") and a public key never
has `graphql:write`. Turning on `AnonymousMutations` would open every content mutation to the role Anonymous, so it
is not an option. Hence the kernel piece below, open to anonymous callers by `anonymousMutationFields()` exactly as
`newsletterSubscribe` is.

A personal API key with `graphql:write` in a server action would work technically, but every submission would then
run as the key's owner (one identity for every visitor: the per-caller limits and `unique` handling see one caller,
and the key's owner may hold far more than `content/read`). The package supports a server handler (Qwik
`routeAction$`, any Web `Request` handler), but it submits **anonymously** from the server too, forwarding nothing
it cannot vouch for.

## 2. The flow the SDK uses

### 2.1 Description -> definitions -> schemas (build time)

1. Read the classes: `contentClasses` (with a key that may introspect: `fetchFormsDescription()` or the CLI's
   `--url`), or a summary file (`exp:graphql:schema --format=summary`, or the answer of codegen's
   `fetchDescription()`, which the generator accepts as it is).
2. Pick the collectors: `informationCollector` from the summary when the kernel answers it (piece
   `classCollectors`); until then the caller names them (`collectors: { feedback_form: ['sender_name', ...] }`, CLI
   `--collector feedback_form:sender_name,subject,message,email`). The package ships the collectors of the stock
   classes (`feedback_form`) as `STOCK_COLLECTORS` for the common case, and never guesses for other classes.
3. Constraints (max length, min/max, multi-select): from `constraints` when the kernel answers it (piece
   `fieldConstraints`), else from `constraints` the caller gives per field; without either the field has none and
   the server alone enforces them.
4. Generate per class: a `FormDefinition` (fields, kinds, labels, options, constraints, captcha), the TypeScript
   type of its values, a Zod schema and a Valibot schema (both optional peers; the generated code imports only the
   one it needs).

### 2.2 In the browser (runtime)

1. A framework adapter makes a form controller from the definition: values, errors, touched, status.
2. Client validation runs the kernel rules of 1.2 (`validateForm`), field by field and on submit.
3. Submit sends `submitCollection` (piece `submitCollection`) with the values in the input format of 2.4, the
   honeypot field's value, a captcha token when the class has a captcha field, and an **idempotency key** made once
   per attempt (kept when a network error makes the visitor press the button again, renewed after a success).
4. The answer: `COLLECTED` -> success (redirect target if any); `BAD_USER_INPUT` with `extensions.fieldErrors` ->
   errors on the fields; `RATE_LIMITED` -> "try again in N seconds"; `FORBIDDEN` (anonymous not allowed, policy,
   CSRF) -> a form-level error; shield challenge -> reload the page; the schema rejecting the mutation
   (`VALIDATION`: `Cannot query field "submitCollection"`) -> `KernelPieceMissingError`.

### 2.3 On a server (Qwik `routeAction$`, a Web handler)

The same controller-free path: `parseFormData()` reads the posted fields (with the honeypot), validates, submits
with an anonymous client of the server, and returns a serializable result (`{ ok, fieldErrors, formError }`) the
page renders. The server forwards neither cookies nor the visitor's IP: the site's limits then count the server as
one caller, so the site should exempt or raise the limit for its own front end (see 4, `trustedProxy`).

### 2.4 The input format (`CollectionFieldInput`)

`{ identifier, value }` with `value` a string in a fixed, documented format per kind (not the CSV import format,
whose selection takes option **names** and dates timestamps): text kinds as typed; integer `-?[0-9]+`; boolean `1`
or `0`; selection the option ids joined by `,`; date `YYYY-MM-DD`; time `HH:MM`; datetime `YYYY-MM-DDTHH:MM`;
country the codes joined by `,`. The package converts typed values (`boolean`, `number`, `number[]`) to it.

### 2.5 What is left out

ezoption (polls' answers: a poll is a selection of option ids with its own result view) and ezproductcategory are
generated as `kind: 'unsupported'` with a warning and are not submitted; the class's own template remains the way
to show them. File uploads cannot be collected by the kernel at all.

## 3. Threat model

| Threat | Defense |
|---|---|
| Spam bots posting the form | Honeypot field (the kernel piece answers `COLLECTED` and stores nothing, so the bot learns nothing); captcha datatype verified server-side; per-caller and per-object rate limits in the piece; the request shield's `EXP-FORMS` check covering the GraphQL path for the operation (a challenge rule by operation name `SubmitCollection`). The SDK's client checks are not a defense. |
| Floods from one address | `RateLimitAnonymous` of the end point plus the piece's own limit (default 5 submissions per caller and object per 10 minutes, 50 per object per minute) answering `RATE_LIMITED` with `retryAfter`. |
| CSRF on cookie sessions | The end point already requires `X-CSRF-Token` for a mutation sent with a session; the adapters send the token when the page gives one (`csrfToken` option). A cookieless anonymous call has no ambient authority to abuse. CORS stays restricted by `AllowedOrigins[]`. |
| Replays and double submits | Idempotency key: the piece keeps `(caller, contentId, key) -> answer` for 24 hours and answers the first answer again; the controller blocks a second submit while one runs. |
| Account or data enumeration | The answer is the same for anonymous callers whatever was submitted: never a collection id, never a stored value, never whether an address exists. |
| PII in logs, errors, caches | The package never puts a value into an error message or a log; errors carry field identifiers and codes only. The mutation is never cached (POST, no cache tags). Audit entries of the piece record the object id and the reason, never values. Values stay in `ezinformationcollection_attribute`; retention is the site's job (`infocollector` export and removal). |
| PII leaked by the class | `feedback_form.recipient` (an ezemail that is not a collector) is an ordinary readable field: an anonymous GraphQL query reads the receiver's address. Sites must list it in `graphql.ini HiddenFieldList[]`; the piece should hide non-collector ezemail fields of collector classes by default. |
| Header injection in mail | The datatype refuses control characters in addresses; `eZMail` strips line breaks from header values. The client rule refuses them too. |
| Validation bypass | The server validates everything; unknown identifiers and non-collector fields are refused (`BAD_USER_INPUT`), never silently stored. |
| Keys in browsers | The browser submits anonymously; a key with `graphql:write` never goes into client code (the server handler does not need one either). |
| Hidden content | The piece checks `content/read` on the object (and the new `content/collect` policy), so a draft, a hidden node or a section the visitor may not read cannot be posted to. |

## 3a. The API contract's feature set `forms` (Exponential 6.0.15 or later, main)

The kernel's answer to pieces 1 and 4 below is the feature set `forms` of the API contract, not `submitCollection`:
`formsDefinition` (`GET /api/content/v1/forms/forms/{nodeId}`: name, `anonymous`, `handling`, the fields with
`supported` and `choices`, the JSON Schema of `values`, and `apiSubmittable`) and `formsSubmit` (`POST
.../submissions` with `{values: {identifier: value}}`; text, numbers, booleans and choice ids). It runs the same code
as the form view (collect.ini, the datatypes' validation, the collector's mail). The fields graphql.ini
`HiddenFieldList[]` and `HiddenDatatypeList[]` hide are left out of the definition; when a required one is hidden the
definition says `apiSubmittable: false` and `formsSubmit` answers 409 `not_api_submittable`.

How this package follows it (`src/contract.ts`):

- `formFromContract(definition, { hiddenFields })` gives a `FormDefinition` of the fields it can send, or null (fail
  closed) when the form is not apiSubmittable, a required field has a datatype the package does not send yet
  (`unsupported_required`: `ezfloat`, which has no kind of its own yet, and every `supported: false` field), or the
  app hides a required field itself (`hidden_required`). Optional fields of those kinds are left out. It never adds a
  field the definition leaves out.
- `toContractValues(form, values)` writes the contract's value format; `submitContractForm(api, nodeId, form,
  values)` maps the answer: success (`collectionId`, `handling`, `mailSent`), or the problem's `code`
  (`invalid` with `fieldErrors` of code `INVALID_VALUE` and the site's message, `not_api_submittable`,
  `already_submitted`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `bad_request`, `network`).
- The client rules (`validateForm`, codes `REQUIRED`, `INVALID_EMAIL` ...) still run first, in the browser or on the
  server, so most refusals never reach the site.

What the contract does not have, so an app (or a server handler of it) keeps doing it: the honeypot, idempotency keys,
the per-visitor limits (the contract has the API's rate limits per caller; a server handler is one caller), a
captcha, `redirectUrl`. 422 `invalid` carries the datatype's message, not one of the codes above. The contract
details found while aligning are fixed in the kernel (Exponential 6.0.15 or later, main; switched on with
`rest.ini [ApiOperationSettings] EnabledSetList[]=forms`): `formsSubmit` lists 401, 403,
404, 409 (`not_api_submittable`, `already_submitted`) and 422 (`invalid`, `unknown_field`), `Problem.code` has those
codes and `Problem` has `errors[]`, and a value for any field the definition does not offer (a hidden recipient too)
is refused with 422 `unknown_field` before anything is stored or mailed. `submitContractForm` maps it to
`UNKNOWN_FIELD` for the form's own fields (one the site hid after the form was read) and never repeats a value.

## 4. Missing kernel pieces (proposed; the kernel is not changed by this package)

All of them fit the schema extension mechanism; the first could ship as a kernel extension class like
`CjwNewsletterGraphQLExtension`.

1. **`submitCollection`** (piece `submitCollection`), open to anonymous callers via `anonymousMutationFields()`:

   ```graphql
   submitCollection(
     contentId: Int!
     fields: [CollectionFieldInput!]!
     language: String
     honeypot: String          # the value of the hidden field; non-empty: answered COLLECTED, nothing stored
     captchaToken: String      # for a class with an hcaptcha/recaptcha collector
     idempotencyKey: String    # 8-128 of [A-Za-z0-9_-]; the same key answers the first answer again for 24 h
   ): CollectionPayload

   input CollectionFieldInput { identifier: String!  value: String }
   enum CollectionStatus { COLLECTED UPDATED }
   type CollectionPayload {
     status: CollectionStatus!
     collectionId: Int        # null for anonymous callers
     redirectUrl: String      # from DisplayHandling=redirect / redirect_to_node_id, a path of the site
   }
   ```

   Rules, in this order (each as `CjwNewsletterGraphQLGuard` does): mutations enabled; POST; key scope
   `graphql:write` (a public read key: refused); session `X-CSRF-Token`; the object exists and the caller may read it
   (`NOT_FOUND` either way, so a hidden form is not revealed); policy **`content/collect`** (new function, limitable
   by class, section and subtree, given to Anonymous by the upgrade where `CollectAnonymousData` is enabled);
   `CollectAnonymousData` for anonymous callers (`FORBIDDEN`, `extensions.reason: "anonymous"`); rate limits
   (`RATE_LIMITED`, `extensions.retryAfter` seconds); honeypot; captcha; **validation of every field before anything
   is stored** (`BAD_USER_INPUT`, `extensions.fieldErrors: [{ field, code, message }]` with `code` one of
   `REQUIRED TOO_LONG INVALID_EMAIL NOT_INTEGER OUT_OF_RANGE UNKNOWN_OPTION INVALID_DATE INVALID_VALUE
   UNKNOWN_FIELD NOT_COLLECTOR CAPTCHA`); user data handling (`unique` with an existing collection: `BAD_USER_INPUT`,
   `extensions.reason: "already_collected"`); store, mail, journal event `collect` (no values in the event), audit.
   Anonymous identity for `unique`: the session when there is one, else nothing (`unique` then acts as `multiple`
   for cookieless calls, documented).

2. **`classCollectors`**: `ContentClassField.informationCollector: Boolean!` in `contentClasses` and in
   `exp:graphql:schema --format=summary` (`expGraphQLClassCatalogue` adds `is_information_collector`).

3. **`fieldConstraints`**: `ContentClassField.constraints: FieldConstraints!`:

   ```graphql
   type FieldConstraints {
     maxLength: Int        # ezstring data_int1 (null: none)
     minValue: Float       # ezinteger / ezfloat, inclusive (null: none)
     maxValue: Float
     multiple: Boolean!    # ezselection is_multiselect, ezcountry multiple
     defaultValue: String  # in the input format of CollectionFieldInput
   }
   ```

4. **`collectionInfo`**: `Content.collection: CollectionInfo` (null when the class collects nothing), so a page
   knows before the visitor types: `{ anonymous: Boolean!, userData: CollectionUserData! (MULTIPLE UNIQUE
   OVERWRITE), captcha: CaptchaInfo (provider, siteKey: the public key only) }`.

5. **`trustedProxy`**: a key scope `collect:proxy` that lets a server-side handler pass the visitor's address
   (`X-Forwarded-For`) for the per-caller limits, instead of being counted as one caller. Until then a server
   handler is one caller.

6. **Request shield rule**: `[EXP-API-FORMS] challenge POST /api/graphql operation SubmitCollection max-age 30m`
   (or the shield's equivalent by body match) so the form check covers the API path as it covers `/content/action`.

The package detects pieces 1 to 4 from the schema (`detectKernelPieces(client)`, introspection: a key that may read
it), takes them from the application (`pieces: new Set([...])`), or finds out on the first submit: the schema's
`VALIDATION` answer naming `submitCollection` becomes `KernelPieceMissingError`.

## 5. Package shape

- `.` the core: kernel rules (`validateField`, `validateForm`), definitions (`formFromClass`, `formsFromDescription`),
  values conversion (`toCollectionInput`, `parseFormData`), submit (`submitCollection`, typed errors), the form
  controller (`createFormController`), the honeypot (`HONEYPOT_FIELD`, `honeypotProps`), idempotency keys, kernel
  pieces.
- `./generate` the generator (`generateForms`, `fetchFormsDescription`) and the CLI `exponential-forms`.
- `./react` `useExponentialForm`; `./vue` `useExponentialForm`; `./solid` `createForm`; `./qwik`
  `createFormAction` (a `routeAction$` handler) and `qwikFormHelpers` (client helpers).
- Peers: `@exponentialcms/client` (required), `zod`, `valibot`, `react`, `vue`, `solid-js` (each optional). No
  runtime dependency. Qwik is structural (no `@builder.io/qwik` import).

### Where the browser's rules differ from the kernel's on purpose

- **Integers**: the kernel removes spaces from a posted number (`postedNumber()`), so `1 000` is 1000; the package
  does the same (`integerOf()`).
- **Selections**: the kernel's web form silently drops unknown option ids and keeps the first id of a single
  select. The package and the proposed piece refuse both (`UNKNOWN_OPTION`, `INVALID_VALUE`): an API caller should
  learn that its value was not taken rather than have part of it stored.
- **Countries**: the kernel checks codes against the site's country list; the package checks only the form (two
  capital letters). The server decides whether the code exists.
- **Text length**: `ezinformationcollection_attribute.data_text` is a longtext and eztext has no limit; the
  proposed piece caps every value at 65535 characters (`MAX_VALUE_LENGTH`) so one request cannot carry megabytes,
  and the package checks the same cap.
- **Dates**: years 1 to 9999 as PHP's `checkdate()` takes them (no year 0); years 1 to 99 are not read as
  1901 to 1999.
- **Idempotency keys**: the proposed piece should bind a key to a hash of the payload (content id and fields), and
  answer a key sent again with other values as a conflict, not with the first answer. The controller already sends a
  new key once the values change after a failed attempt.

### Learned while building

- Zod 4 narrows a refinement whose arrow function TypeScript reads as a type predicate (`(x) => x !== null`), so the
  schema's output type stopped matching the form's value type. The generated checks declare `: boolean`.
- A generated `interface` of values is not assignable to `Record<string, FieldValue>` (no index signature); the
  values are a `type` alias, which is.
- Anonymous callers of an API have no session id, the identity the kernel uses for `unique` and `overwrite`; the mock
  (and the proposal) treat them as `multiple`.
- The mock gained the stock class `feedback_form` (without `recipient`), `submitCollection`, `informationCollector`
  and `constraints`, so the whole path runs end to end before a kernel has the pieces.
