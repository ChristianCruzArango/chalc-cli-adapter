// Spec 045 (equipar sin escribir a través de enlaces) — tests Red de extremo a extremo.
//
// Contrato fijado por estos tests:
// - R1, R2: con cada asistente, si en CADA ruta que equipar escribe hay un enlace a un archivo «víctima» fuera del
//   proyecto, equipar termina, ninguna víctima cambia y se avisa (console.warn) de las rutas saltadas.
// - R3, R6: una carpeta del asistente enlazada fuera (junction en Windows) no recibe nada.
// - R5: `.mcp.json` y `.claude/settings.json` con 100 000 niveles no hacen abortar el equipamiento y quedan intactos.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const TARGETS = ['claude', 'codex', 'copilot', 'cursor', 'antigravity'];
const PACKAGE = JSON.stringify({ name: 'r045', scripts: { test: 'node --version' } });

async function filesUnder(root) {
  const found = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) found.push(relative(root, full));
    }
  }
  return found.filter((rel) => rel !== 'package.json').sort();
}

async function project(base, name) {
  const root = join(base, name);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'package.json'), PACKAGE);
  return root;
}

function captureWarnings(t) {
  const lines = [];
  t.mock.method(console, 'warn', (...args) => { lines.push(args.join(' ')); });
  t.mock.method(console, 'log', () => {});
  return lines;
}

for (const target of TARGETS) {
  test(`R1, R2: equipar ${target} con un enlace hacia fuera en cada ruta que escribe no toca ninguna víctima`, POSIX_ONLY, async (t) => {
    const base = await tempDir(t, `chalc-045-e2e-${target}-`);
    const clean = await project(base, 'limpio');
    t.mock.method(console, 'log', () => {});
    await equipForSpec(clean, 'lite', target, { specLang: 'es' });
    t.mock.restoreAll();
    const written = await filesUnder(clean);
    assert.ok(written.length > 20, `equipar ${target} debería escribir muchas rutas`);

    const hostile = await project(base, 'hostil');
    const victims = join(base, 'victimas');
    await mkdir(victims, { recursive: true });
    for (const [index, rel] of written.entries()) {
      const victim = join(victims, `v${index}.txt`);
      await writeFile(victim, `VICTIMA ${index}`);
      await mkdir(dirname(join(hostile, rel)), { recursive: true });
      await symlink(victim, join(hostile, rel));
    }

    const warnings = captureWarnings(t);
    await equipForSpec(hostile, 'lite', target, { specLang: 'es' });
    for (const [index] of written.entries()) {
      assert.equal(await readFile(join(victims, `v${index}.txt`), 'utf8'), `VICTIMA ${index}`, written[index]);
    }
    assert.deepEqual((await readdir(victims)).length, written.length, 'no aparecen archivos nuevos junto a las víctimas');
    const text = warnings.join('\n');
    assert.ok(written.some((rel) => text.includes(rel.split('\\').join('/'))), `debe avisar de las rutas saltadas:\n${text.slice(0, 800)}`);
  });
}

test('R3, R6: la carpeta del asistente y .chalc enlazadas fuera no reciben nada', async (t) => {
  const base = await tempDir(t, 'chalc-045-dirlink-');
  const root = await project(base, 'proj');
  const outClaude = join(base, 'fuera-claude');
  const outChalc = join(base, 'fuera-chalc');
  await mkdir(outClaude, { recursive: true });
  await mkdir(outChalc, { recursive: true });
  await symlink(outClaude, join(root, '.claude'), 'junction');
  await symlink(outChalc, join(root, '.chalc'), 'junction');
  captureWarnings(t);
  await equipForSpec(root, 'lite', 'claude', { specLang: 'es' });
  assert.deepEqual(await readdir(outClaude), []);
  assert.deepEqual(await readdir(outChalc), []);
});

test('R5: .mcp.json y .claude/settings.json con 100 000 niveles no abortan el equipamiento y quedan intactos', async (t) => {
  const base = await tempDir(t, 'chalc-045-deep-');
  const root = await project(base, 'proj');
  const deep = `{"mcpServers":{"x":${'{"a":'.repeat(100000)}1${'}'.repeat(100000)}}}`;
  const deepHooks = `{"hooks":${'['.repeat(100000)}${']'.repeat(100000)}}`;
  await writeFile(join(root, '.mcp.json'), deep);
  await mkdir(join(root, '.claude'), { recursive: true });
  await writeFile(join(root, '.claude', 'settings.json'), deepHooks);
  const warnings = captureWarnings(t);
  await equipForSpec(root, 'lite', 'claude', { specLang: 'es' });
  assert.equal(await readFile(join(root, '.mcp.json'), 'utf8'), deep);
  assert.equal(await readFile(join(root, '.claude', 'settings.json'), 'utf8'), deepHooks);
  assert.ok(warnings.some((line) => line.includes('.mcp.json')), warnings.join('\n').slice(0, 800));
});
