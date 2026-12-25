import { readFile, access, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions.toSorted(), ['sidePanel', 'storage'].toSorted());
for (const file of [manifest.background.service_worker, manifest.side_panel.default_path, 'styles.css', 'sidepanel.js', 'about.html']) await access(path.join(root, file));
const html = await readFile(path.join(root, manifest.side_panel.default_path), 'utf8');
const script = await readFile(path.join(root, 'sidepanel.js'), 'utf8');
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
assert.equal(ids.length, new Set(ids).size, 'HTML IDs must be unique');
for (const [, id] of script.matchAll(/\$\('([^']+)'\)/g)) assert.ok(ids.includes(id), `Missing DOM element: ${id}`);
for (const tab of ['discover', 'saved', 'channels']) {
  assert.ok(ids.includes(`${tab}-tab`));
  assert.ok(ids.includes(`${tab}-panel`));
}
for (const folder of ['', 'lib', 'tests', 'scripts']) {
  for (const file of await readdir(path.join(root, folder))) {
    if (!/\.(?:js|mjs)$/.test(file)) continue;
    const result = spawnSync(process.execPath, ['--check', path.join(root, folder, file)], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
}
console.log('Manifest, entry points, permissions, and JavaScript syntax checked.');
