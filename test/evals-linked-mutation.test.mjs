// Spec 044, R40 (brief 44). Refuerzo de la ruta real de un elemento enlazado: qué enlaces se siguen, cuáles se rechazan y
// cuándo la ruta se deja como está. Carpetas con `junction`, que también existe en Windows.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { realItem, realItemPath, withRealPaths } from '../catalog/evals/lib/itemlinks.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const SKILL = '.claude/skills/notas/SKILL.md';
const at = (root, path) => join(root, ...path.split('/'));

async function repo(t, files = {}) {
  const root = await tempDir(t, 'chalc-044-links-');
  await writeFiles(root, { 'real/notas/SKILL.md': 'x', ...files });
  return root;
}
async function link(target, path, type = 'junction') {
  await mkdir(dirname(path), { recursive: true });
  await symlink(target, path, type);
}

test('R40: una skill enlazada da su ruta real y qué parte era el enlace', async (t) => {
  const root = await repo(t);
  await link(at(root, 'real/notas'), at(root, '.claude/skills/notas'));
  assert.deepEqual(await realItemPath(root, 'skill', SKILL), { ok: true, path: 'real/notas/SKILL.md', from: '.claude/skills/notas', to: 'real/notas' });
  const item = { kind: 'skill', id: 'notas', paths: [SKILL, 'real/notas/SKILL.md'] };
  assert.deepEqual(await realItem(root, item), {
    ok: true, item: { ...item, paths: ['real/notas/SKILL.md'] }, aliases: [{ from: '.claude/skills/notas', to: 'real/notas' }]
  });
  assert.deepEqual((await withRealPaths(root, { ...item, paths: [SKILL] })).paths, [SKILL, 'real/notas/SKILL.md']);
});

test('R40: sin enlaces, o si no se sabe qué parte lo sería, la ruta queda igual y sin alias', async (t) => {
  const root = await repo(t, { [SKILL]: 'x', '.claude/agents/a.md': 'x', 'SKILL.md': 'x' });
  for (const [kind, path] of [['skill', SKILL], ['agent', '.claude/agents/a.md'], ['agent', '.claude/agents/falta.md'], ['skill', 'SKILL.md'], ['skill', '../fuera/SKILL.md'], ['skill', 5], ['agent', null]]) {
    assert.deepEqual(await realItemPath(root, kind, path), { ok: true, path }, `${kind} ${path}`);
  }
  const item = { kind: 'skill', id: 'notas', paths: [SKILL] };
  assert.deepEqual(await realItem(root, item), { ok: true, item, aliases: [] });
  for (const odd of [undefined, null, {}, { paths: 'x' }]) assert.equal(await withRealPaths(root, odd), odd);
});

test('R40: solo se resuelve lo que puede ser un enlace en cada tipo', async (t) => {
  const root = await repo(t, { 'real/notas/README.md': 'x' });
  await link(at(root, 'real/notas'), at(root, '.claude/skills/notas'));
  for (const [kind, path] of [['skill', '.claude/skills/notas/README.md'], ['mcp', SKILL], ['instructions', SKILL]]) {
    assert.deepEqual(await realItemPath(root, kind, path), { ok: true, path }, `${kind} ${path}`);
  }
});

test('R40: un enlace que sale del proyecto se rechaza con su causa, y no se añade ninguna ruta', async (t) => {
  const root = await repo(t);
  const outside = await tempDir(t, 'chalc-044-outside-');
  await writeFiles(outside, { 'SKILL.md': 'x' });
  await link(outside, at(root, '.claude/skills/notas'));
  const refused = { ok: false, reason: 'unsafe', cause: 'link-outside' };
  assert.deepEqual(await realItemPath(root, 'skill', SKILL), refused);
  const item = { kind: 'skill', id: 'notas', paths: [SKILL] };
  assert.deepEqual(await realItem(root, item), refused);
  assert.deepEqual(await withRealPaths(root, item), item);
});

test('R40: un enlace roto deja la ruta como estaba', async (t) => {
  const root = await repo(t);
  await link(at(root, 'real/notas'), at(root, '.claude/skills/notas'));
  await rm(at(root, 'real'), { recursive: true });
  assert.deepEqual(await realItemPath(root, 'skill', SKILL), { ok: true, path: SKILL });
});

test('R40: la carpeta de una skill enlazada a un archivo se rechaza', NO_WIN, async (t) => {
  const root = await repo(t, { 'archivo.txt': 'x' });
  await link(at(root, 'archivo.txt'), at(root, '.claude/skills/notas'), 'file');
  assert.deepEqual(await realItemPath(root, 'skill', SKILL), { ok: false, reason: 'unsafe' });
});

test('R40: un agente o una orden enlazados se siguen si solo el archivo es un enlace', NO_WIN, async (t) => {
  const root = await repo(t, { 'real/a.md': 'x' });
  for (const [kind, path] of [['agent', '.claude/agents/a.md'], ['command', '.claude/commands/a.md'], ['agent', 'a.md']]) {
    await link(at(root, 'real/a.md'), at(root, path), 'file');
    assert.deepEqual(await realItemPath(root, kind, path), { ok: true, path: 'real/a.md', from: path, to: 'real/a.md' }, path);
  }
  // La carpeta también es un enlace: no se reescribe; quien lea aplicará sus comprobaciones.
  await writeFiles(root, { 'otros/x.md': 'x' });
  await link(at(root, 'real/a.md'), at(root, 'otros/b.md'), 'file');
  await link(at(root, 'otros'), at(root, '.github/agents'));
  assert.deepEqual(await realItemPath(root, 'agent', '.github/agents/b.md'), { ok: true, path: '.github/agents/b.md' });
});
