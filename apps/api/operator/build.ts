import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, verifyBackup } from '../../../packages/engine/data/catalog';
import { referenceSchema } from './reference';
import { readBackup } from '../sources';

const [file, ...extra] = process.argv.slice(2);
if (!file?.endsWith('.json') || file.includes('://') || extra.length)
  throw new Error('Expected one local catalog backup');
const backup = readBackup(file);
const data = await verifyBackup(backup);
if (JSON.parse(data.current).id !== catalog.id)
  throw new Error('Expected the approved full catalog');

const schema = await referenceSchema();
mkdirSync('.cache', { recursive: true });
const directory = mkdtempSync('.cache/catalog-operator-');
const entry = join(directory, 'entry.ts');
const output = join(directory, 'operator.mjs');
writeFileSync(
  entry,
  `import {operator} from '../../apps/api/operator/worker';
export default operator(${JSON.stringify(backup)},${JSON.stringify(schema)});`,
);
try {
  execFileSync('bun', [
    'build',
    entry,
    '--target=browser',
    '--format=esm',
    '--minify-whitespace',
    '--outfile',
    output,
  ]);
  console.log('Operator', output);
} finally {
  unlinkSync(entry);
}
