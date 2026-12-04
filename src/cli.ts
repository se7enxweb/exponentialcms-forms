#!/usr/bin/env node
/**
 * exponential-forms: writes the forms of a site (definitions, Zod and Valibot schemas) as TypeScript.
 *
 *   exponential-forms --url https://www.example.com --api-key-env EXPONENTIAL_API_KEY --out src/forms
 *   exponential-forms --input classes.json --collector contact_form:name,email,message --out src/forms
 */
import { runCli } from './cli-run.js';

runCli(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
}).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`exponential-forms: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  },
);
