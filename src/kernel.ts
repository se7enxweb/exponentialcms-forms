/**
 * The kernel API pieces forms need and Exponential 6.0.15 does not offer yet (docs/design.md, "Missing kernel
 * pieces"). A feature that needs one throws {@link KernelPieceMissingError} naming the piece until the site offers
 * it: {@link detectKernelPieces} reads the site's schema, the application declares the pieces it knows the site has,
 * or the first submit finds out from the schema's answer.
 */

import type { ExponentialClient } from '@exponentialcms/client';

/**
 * The missing pieces, with the API proposed for each.
 *
 * @example
 * ```ts
 * import { KERNEL_PIECES } from '@exponentialcms/forms';
 *
 * console.log(KERNEL_PIECES.classCollectors); // the proposed API of the piece
 * ```
 */
export const KERNEL_PIECES = {
  submitCollection:
    'submitCollection(contentId: Int!, fields: [CollectionFieldInput!]!, language: String, honeypot: String, captchaToken: String, idempotencyKey: String): CollectionPayload, open to anonymous callers (anonymousMutationFields), policy content/collect',
  classCollectors: 'ContentClassField.informationCollector: Boolean! in contentClasses and exp:graphql:schema --format=summary',
  fieldConstraints: 'ContentClassField.constraints: FieldConstraints! (maxLength, minValue, maxValue, multiple, defaultValue)',
  collectionInfo: 'Content.collection: CollectionInfo (anonymous, userData, captcha { provider siteKey })',
  trustedProxy: 'a key scope collect:proxy that lets a server-side form handler pass the visitor address (X-Forwarded-For) for the per-caller limits',
} as const;

/**
 * The name of a missing kernel piece.
 *
 * @example
 * ```ts
 * import type { KernelPieceName } from '@exponentialcms/forms';
 *
 * const needed: KernelPieceName[] = ['classCollectors', 'fieldConstraints'];
 * ```
 */
export type KernelPieceName = keyof typeof KERNEL_PIECES;

/**
 * The pieces a site offers (from {@link detectKernelPieces}, or set by hand once the kernel ships one).
 *
 * @example
 * ```ts
 * import { submitCollection, type KernelPieces } from '@exponentialcms/forms';
 *
 * const pieces: KernelPieces = new Set(['submitCollection']); // what you know the site offers
 * await submitCollection(client, { contentId: 142, form, values, pieces });
 * ```
 */
export type KernelPieces = ReadonlySet<KernelPieceName>;

/**
 * A feature needs a kernel piece the site does not offer yet. `piece` is its name, `signature` the proposed API.
 *
 * @example
 * ```ts
 * import { KernelPieceMissingError } from '@exponentialcms/forms';
 *
 * try { await form.submit(); }
 * catch (error) { if (error instanceof KernelPieceMissingError) console.log(error.piece); } // submitCollection
 * declare const form: { submit(): Promise<unknown> };
 * ```
 */
export class KernelPieceMissingError extends Error {
  readonly piece: KernelPieceName;
  readonly signature: string;

  constructor(piece: KernelPieceName, feature: string) {
    super(`${feature} is not available until the kernel offers ${piece}: ${KERNEL_PIECES[piece]}`);
    this.name = 'KernelPieceMissingError';
    this.piece = piece;
    this.signature = KERNEL_PIECES[piece];
  }
}

/**
 * Throws {@link KernelPieceMissingError} unless every named piece is in `available`. Without `available` (the
 * application did not say), nothing is thrown: the server's answer decides.
 *
 * @example
 * ```ts
 * import { requireKernelPiece } from '@exponentialcms/forms';
 *
 * requireKernelPiece(new Set(['classCollectors']), 'submitCollection', 'Sending a form'); // throws
 * ```
 */
export function requireKernelPiece(available: KernelPieces | undefined, pieces: KernelPieceName | readonly KernelPieceName[], feature: string): void {
  if (available === undefined) return;
  for (const piece of typeof pieces === 'string' ? [pieces] : pieces) {
    if (!available.has(piece)) throw new KernelPieceMissingError(piece, feature);
  }
}

interface TypeFields {
  fields: { name: string }[] | null;
}

interface PieceAnswer {
  __schema: { mutationType: TypeFields | null };
  classField: TypeFields | null;
  content: TypeFields | null;
}

/**
 * Reads the site's schema (introspection: a user or key that may read it) and returns the pieces it offers.
 * `trustedProxy` cannot be seen in a schema and is never detected. A site that refuses introspection makes this
 * throw the client's error: declare the pieces instead.
 *
 * @example
 * ```ts
 * import { createClient, apiKey } from '@exponentialcms/client';
 * import { detectKernelPieces } from '@exponentialcms/forms';
 *
 * const client = createClient({ url: 'https://www.example.com', auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing') });
 * const pieces = await detectKernelPieces(client);
 * console.log(pieces.has('submitCollection'));
 * ```
 */
export async function detectKernelPieces(client: Pick<ExponentialClient, 'request'>): Promise<KernelPieces> {
  const answer = await client.request<PieceAnswer>(
    `query ExponentialFormsPieces {
  __schema { mutationType { fields { name } } }
  classField: __type(name: "ContentClassField") { fields { name } }
  content: __type(name: "Content") { fields { name } }
}`,
  );
  const names = (type: TypeFields | null | undefined): Set<string> => new Set((type?.fields ?? []).map((f) => f.name));
  const mutations = names(answer.__schema.mutationType);
  const classField = names(answer.classField);
  const content = names(answer.content);
  const pieces = new Set<KernelPieceName>();
  if (mutations.has('submitCollection')) pieces.add('submitCollection');
  if (classField.has('informationCollector')) pieces.add('classCollectors');
  if (classField.has('constraints')) pieces.add('fieldConstraints');
  if (content.has('collection')) pieces.add('collectionInfo');
  return pieces;
}
