import { writeFileSync } from 'node:fs';
import { buildOpenApi } from '../api/openapi.js';
import { VERSION } from '../version.js';

const target = new URL('../../../docs/openapi.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(buildOpenApi(VERSION), null, 2)}\n`);
console.log('Wrote docs/openapi.json');
