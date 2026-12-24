// Spec 044, Bloque 4, T13 — copia temporal aislada y «sin la personalización» (R13, R14).
//
// Contrato (plan.md, «Contrato del bloque 4») sobre `catalog/evals/lib/workspace.mjs`:
// `copyProject(root)` → `{ dir, cleanup }`; `neutralize(dir, item)` → `{ ok, reason? }`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { START, END } from '../lib/targetkit/formats.mjs';
import { copyProject, neutralize } from '../catalog/evals/lib/workspace.mjs';
import { snapshotDir } from '../catalog/evals/lib/casechecks.mjs';

const NO_WIN = { skip: process.platform === 'win32' };

async function project(t) {
  const root = await tempDir(t, 'chalc-044-ws-');
  await writeFiles(root, {
    'package.json': '{"name":"p"}',
    'src/a.js': 'export const a = 1;\n',
    '.git/HEAD': 'ref: refs/heads/main',
    'node_modules/x/index.js': 'x',
    '.chalc/evals-out/runs/r.json': '{}',
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\n---\nx',
    '.agents/skills/release-notes/SKILL.md': '---\nname: release-notes\n---\nx',
    '.claude/agents/auditor.md': '---\nname: auditor\n---\nx',
    '.claude/commands/deploy.md': 'Despliega',
    '.mcp.json': JSON.stringify({ mcpServers: { github: { command: 'gh-mcp' }, db: { command: 'db-mcp' } } }),
    'CLAUDE.md': `Mis reglas propias\n${START}\nbloque de chalc\n${END}\nMás reglas\n`
  });
  return root;
}

test('R13: copyProject copia el proyecto a un temporal sin .git, node_modules ni resultados; cleanup lo borra', async (t) => {
  const root = await project(t);
  const before = await snapshotDir(root);
  const { dir, cleanup } = await copyProject(root);
  t.after(cleanup);
  assert.notEqual(dir, root);
  assert.ok(!dir.startsWith(root), 'la copia no vive dentro del repo');
  assert.equal(await readFile(join(dir, 'src/a.js'), 'utf8'), 'export const a = 1;\n');
  assert.equal(existsSync(join(dir, '.git')), false);
  assert.equal(existsSync(join(dir, 'node_modules')), false);
  assert.equal(existsSync(join(dir, '.chalc/evals-out')), false);
  await writeFile(join(dir, 'src/a.js'), 'cambiado');
  assert.deepEqual(await snapshotDir(root), before, 'el repo del usuario no cambia');
  await cleanup();
  assert.equal(existsSync(dir), false);
});

test('R13: un enlace interno se copia como su contenido; uno que sale del proyecto o roto no se copia', NO_WIN, async (t) => {
  const root = await project(t);
  const outside = await tempDir(t, 'chalc-044-ws-out-');
  await writeFile(join(outside, 'secreto.txt'), 'SECRETO');
  await symlink('AGENTS.md', join(root, 'CLAUDE-link.md'));
  await writeFile(join(root, 'AGENTS.md'), 'reglas compartidas');
  await symlink(join(outside, 'secreto.txt'), join(root, 'fuera.txt'));
  await symlink(outside, join(root, 'carpeta-fuera'));
  await symlink('no-existe', join(root, 'roto.txt'));
  const { dir, cleanup } = await copyProject(root);
  t.after(cleanup);
  assert.equal(await readFile(join(dir, 'CLAUDE-link.md'), 'utf8'), 'reglas compartidas');
  for (const gone of ['fuera.txt', 'carpeta-fuera', 'roto.txt']) assert.equal(existsSync(join(dir, gone)), false, gone);
});

test('R14: neutralize quita en la copia la skill (todas sus carpetas), el agente, el comando y el MCP', async (t) => {
  const root = await project(t);
  const { dir, cleanup } = await copyProject(root);
  t.after(cleanup);
  const skill = { kind: 'skill', id: 'release-notes', paths: ['.claude/skills/release-notes/SKILL.md', '.agents/skills/release-notes/SKILL.md'] };
  assert.deepEqual(await neutralize(dir, skill), { ok: true });
  assert.equal(existsSync(join(dir, '.claude/skills/release-notes')), false);
  assert.equal(existsSync(join(dir, '.agents/skills/release-notes')), false);
  assert.deepEqual(await neutralize(dir, { kind: 'agent', id: 'auditor', paths: ['.claude/agents/auditor.md'] }), { ok: true });
  assert.equal(existsSync(join(dir, '.claude/agents/auditor.md')), false);
  assert.deepEqual(await neutralize(dir, { kind: 'command', id: 'deploy', paths: ['.claude/commands/deploy.md'] }), { ok: true });
  assert.equal(existsSync(join(dir, '.claude/commands/deploy.md')), false);
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 'github', paths: ['.mcp.json'] }), { ok: true });
  assert.deepEqual(JSON.parse(await readFile(join(dir, '.mcp.json'), 'utf8')), { mcpServers: { db: { command: 'db-mcp' } } });
  assert.ok(existsSync(join(root, '.claude/skills/release-notes/SKILL.md')), 'el original sigue intacto');
});

test('R14: neutralize de instrucciones deja solo el bloque de chalc; hook y MCP en TOML no tienen línea base', async (t) => {
  const root = await project(t);
  await writeFiles(root, { '.codex/config.toml': '[mcp_servers.github]\ncommand = "gh"\n' });
  const { dir, cleanup } = await copyProject(root);
  t.after(cleanup);
  assert.deepEqual(await neutralize(dir, { kind: 'instructions', id: 'CLAUDE.md', paths: ['CLAUDE.md'] }), { ok: true });
  const text = await readFile(join(dir, 'CLAUDE.md'), 'utf8');
  assert.ok(text.includes('bloque de chalc'));
  assert.ok(!text.includes('Mis reglas propias') && !text.includes('Más reglas'), text);
  assert.deepEqual(await neutralize(dir, { kind: 'hook', id: 'PreToolUse', paths: ['.claude/settings.json'] }), { ok: false, reason: 'unsupported' });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 'github', paths: ['.codex/config.toml'] }), { ok: false, reason: 'unsupported' });
  assert.equal((await neutralize(dir, { kind: 'skill', id: 'x', paths: ['../../fuera/SKILL.md'] })).ok, false, 'rutas que salen de la copia se rechazan');
});
