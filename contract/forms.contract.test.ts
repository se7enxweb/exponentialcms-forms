// Read-only checks against a live Exponential site: it reads the description of the classes, never sends a form.
// Runs when EXPONENTIAL_CONTRACT_URL is set (EXPONENTIAL_CONTRACT_KEY: a key with graphql:read, optional), e.g.
// EXPONENTIAL_CONTRACT_URL=https://www.example.com npm run test:contract
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { fetchFormsDescription, generateForms } from '../src/generate.js';

const url = process.env['EXPONENTIAL_CONTRACT_URL'];
const key = process.env['EXPONENTIAL_CONTRACT_KEY'];

test('the classes of a live site: read with a key, or refused to anonymous callers with a hint', { skip: !url }, async () => {
  const site = url ?? '';
  let description;
  try {
    description = await fetchFormsDescription({ url: site, ...(key ? { apiKey: key } : {}) });
  } catch (error) {
    assert.ok(!key, `with a key the classes must be readable: ${String(error)}`);
    assert.match(String(error), /INTROSPECTION_DISABLED[\s\S]*graphql:read/);
    return;
  }
  assert.ok(description.classes.length > 0);
  const { files, forms } = generateForms(description);
  assert.ok(files['forms.ts']);
  for (const form of forms) {
    for (const field of form.fields) assert.ok(field.identifier !== '' && field.kind !== undefined);
  }
});

test('an anonymous read of the site works (forms are submitted anonymously; reading must not need a key)', { skip: !url }, async () => {
  const client = createClient({ url: url ?? '' });
  const answer = await client.request<{ siteaccess: { name: string } }>('{ siteaccess { name } }');
  assert.ok(answer.siteaccess.name.length > 0);
});
