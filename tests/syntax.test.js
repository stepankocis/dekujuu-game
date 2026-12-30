import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// The scenery needs a browser to run, so nothing else here would notice a file that does not even parse.
test('every module in src parses', () => {
  const dir = new URL('../src/', import.meta.url), files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js')); assert.ok(files.length > 20);
  for (const f of files) { const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: readFileSync(new URL(f, dir)) }); assert.equal(r.status, 0, `${f}\n${r.stderr}`); }
});
