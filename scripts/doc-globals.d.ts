// Ambient names the documentation's code blocks may use without setting them up first (scripts/check-doc-blocks.mjs
// type-checks every block with this file). Each stands for something your own application has.
import type { ExponentialClient } from '@exponentialcms/client';
import type { ContractFormDefinition, ContractFormsApi, FormDefinition, FormValues } from '@exponentialcms/forms';

declare global {
  /** A client of your site, as `createClient({ url })` makes it (anonymous in a browser). */
  const client: ExponentialClient;
  /** The Web Request a route or server action of your framework received. */
  const request: Request;
  /** The form definition `exponential-forms` writes to src/forms/forms.ts for the stock class feedback_form. */
  const feedbackFormForm: FormDefinition;
  /** A form definition: generated, from `formFromClass()` or from `formFromContract()`. */
  const form: FormDefinition;
  /** The values a visitor entered, by field identifier. */
  const values: FormValues;
  /** A client of `@exponentialcms/api` with the feature set `forms` (`createFormsApi({ baseUrl })`). */
  const api: ContractFormsApi & { formsDefinition(params: { nodeId: number }): Promise<ContractFormDefinition> };
}

export {};
