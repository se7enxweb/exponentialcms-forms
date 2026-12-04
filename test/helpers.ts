/** The mock site most submit tests use, and fake clients. */
import { createClient, apiKey, type ExponentialClient } from '@exponentialcms/client';
import { DEFAULT_SCHEMA, createMockServer, mockSite, type MockServer, type MockServerOptions } from '@exponentialcms/mock';

export const BASE = 'https://www.example.com';
export const READ_KEY = 'expk_read_test';
export const WRITE_KEY = 'expk_write_test';

/**
 * Whether the installed mock carries the proposed kernel piece (submitCollection). The pinned mock may predate it;
 * the end-to-end tests are skipped then, with a note to move the pin.
 */
export const MOCK_HAS_PIECE = DEFAULT_SCHEMA.includes('submitCollection(');
export const SKIP_WITHOUT_PIECE = MOCK_HAS_PIECE ? false : 'the installed @exponentialcms/mock has no submitCollection yet: move its pin to the commit that adds it';

/** The default schema without the proposed piece (a kernel of today). */
export const SCHEMA_WITHOUT_PIECE = DEFAULT_SCHEMA.replace(/\n {2}"Proposed kernel piece \(not in Exponential 6\.0\.15\)[\s\S]*?\): CollectionPayload\n/, '\n');

/**
 * The collection options and accessor of the mock, typed here so the tests compile against a mock that predates
 * them (the tests that use them are skipped then).
 */
export interface CollectionOptions {
  anonymous?: boolean | Record<string, boolean>;
  userData?: 'multiple' | 'unique' | 'overwrite' | Record<string, 'multiple' | 'unique' | 'overwrite'>;
  perCaller?: number;
  perObject?: number;
  windowSeconds?: number;
  captchaClasses?: string[];
  redirects?: Record<string, string>;
}

export type FormMock = MockServer & { collections(contentId?: number): { values: Record<string, string>; creator: string; contentId: number }[] };

/** Contact (object 50, a feedback form), Hidden form (51, hidden), Not a form (52, a folder). */
export function formMock(options: MockServerOptions & { collections?: CollectionOptions } = {}): FormMock {
  const all = {
    site: mockSite()
      .content('feedback_form', { name: 'Contact' })
      .content('feedback_form', { name: 'Hidden form', hidden: true })
      .folder({ name: 'Not a form' }),
    keys: [
      { key: READ_KEY, scopes: ['graphql:read'] },
      { key: WRITE_KEY, scopes: ['graphql:read', 'graphql:write'] },
    ],
    ...options,
  };
  return createMockServer(all as MockServerOptions) as FormMock;
}

export function clientOf(mock: MockServer, options: { key?: string; headers?: Record<string, string> } = {}): ExponentialClient {
  const fetchWith = options.headers
    ? (input: RequestInfo | URL, init?: RequestInit) => mock.fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), ...options.headers } })
    : mock.fetch;
  return createClient({ url: BASE, fetch: fetchWith, retry: { attempts: 2, baseDelayMs: 1, maxDelayMs: 5 }, ...(options.key ? { auth: apiKey(options.key) } : {}) });
}

/** A client whose request() does what the test says. */
export function fakeClient(answer: (document: string, variables: Record<string, unknown> | undefined, options: unknown) => Promise<unknown>): Pick<ExponentialClient, 'request'> & { calls: { document: string; variables: Record<string, unknown> | undefined; options: unknown }[] } {
  const calls: { document: string; variables: Record<string, unknown> | undefined; options: unknown }[] = [];
  return {
    calls,
    request: (async (document: string, variables?: Record<string, unknown>, options?: unknown) => {
      calls.push({ document, variables, options });
      return answer(document, variables, options);
    }) as ExponentialClient['request'],
  };
}
