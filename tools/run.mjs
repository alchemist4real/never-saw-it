// Runs a TypeScript tool with nothing but what Vite already ships: node tools/run.mjs balance [args]
import { rolldown } from 'rolldown';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const name = process.argv[2] ?? 'balance';
const dir = mkdtempSync(join(import.meta.dirname, '../node_modules/.tool-'));
try {
  const b = await rolldown({ input: join(import.meta.dirname, `${name}.ts`), platform: 'node', logLevel: 'silent' });
  await b.write({ file: join(dir, 'out.mjs'), format: 'esm' });
  const m = await import(pathToFileURL(join(dir, 'out.mjs')).href);
  await m.main(process.argv.slice(3));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
