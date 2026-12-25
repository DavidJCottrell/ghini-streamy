import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildOpenApi } from '../src/api/openapi.js';
import { VERSION } from '../src/version.js';

it('has up-to-date documentation. If this fails, run: npm run openapi', () => {
  const written = readFileSync(new URL('../../docs/openapi.json', import.meta.url), 'utf8');
  expect(JSON.parse(written)).toEqual(JSON.parse(JSON.stringify(buildOpenApi(VERSION))));
});
