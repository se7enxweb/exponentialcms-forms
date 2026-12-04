/** What every framework adapter takes: a client and a form's content id, or a submit function of your own. */

import type { ExponentialClient } from '@exponentialcms/client';
import { createFormController, type FormController, type FormControllerOptions } from './controller.js';
import type { FormDefinition } from './definition.js';
import type { KernelPieces } from './kernel.js';
import { createCollectionSubmitter, type SubmitFunction } from './submit.js';

/**
 * Options of the adapters (`useExponentialForm`, `createForm`): `client` and `contentId` send with
 * `submitCollection`; `submit` replaces that (a server action, a test).
 *
 * @example
 * ```ts
 * import type { ExponentialFormOptions } from '@exponentialcms/forms';
 *
 * const options: ExponentialFormOptions = { client, contentId: 142, validateOn: 'blur', onSuccess: (r) => console.log(r.status) };
 * declare const client: import('@exponentialcms/client').ExponentialClient;
 * ```
 */
export interface ExponentialFormOptions extends Omit<FormControllerOptions, 'submit'> {
  client?: Pick<ExponentialClient, 'request'>;
  /** The content object id of the form. */
  contentId?: number;
  submit?: SubmitFunction;
  language?: string;
  /** The form token of a cookie session (X-CSRF-Token). */
  csrfToken?: string | (() => string | undefined);
  pieces?: KernelPieces;
}

/**
 * The controller an adapter wraps, made from its options.
 *
 * @example
 * ```ts
 * import { controllerFor } from '@exponentialcms/forms';
 *
 * const controller = controllerFor(contact, { client, contentId: 142 });
 * declare const contact: import('@exponentialcms/forms').FormDefinition;
 * declare const client: import('@exponentialcms/client').ExponentialClient;
 * ```
 */
export function controllerFor(form: FormDefinition, options: ExponentialFormOptions): FormController {
  let submit = options.submit;
  if (!submit) {
    if (!options.client || options.contentId === undefined) throw new TypeError('Pass client and contentId, or submit');
    submit = createCollectionSubmitter(options.client, {
      contentId: options.contentId,
      form,
      ...(options.language !== undefined ? { language: options.language } : {}),
      ...(options.csrfToken !== undefined ? { csrfToken: options.csrfToken } : {}),
      ...(options.pieces ? { pieces: options.pieces } : {}),
    });
  }
  return createFormController(form, {
    submit,
    ...(options.initialValues ? { initialValues: options.initialValues } : {}),
    ...(options.validateOn ? { validateOn: options.validateOn } : {}),
    ...(options.messages ? { messages: options.messages } : {}),
    ...(options.onSuccess ? { onSuccess: options.onSuccess } : {}),
  });
}
