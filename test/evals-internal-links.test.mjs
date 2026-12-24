// Spec 044 (evals de las personalizaciones), Bloque 1 — test Red de la revisión final: archivos de personalización
// que son enlaces simbólicos INTERNOS (destino real dentro del proyecto) se listan; los que salen fuera o están rotos
// no (R1b, R1i). El registro y las escrituras siguen rechazando enlaces (R2m, R10b): eso no cambia.

import test from 'node:test';
import assert from 'node:assert/strict';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };

test('R1b: MCP, hooks, instrucciones, skill, comando y agente enlazados dentro del proyecto aparecen; fuera o rotos no', POSIX_ONLY, async (t) => {
  const sandbox = await tempDir(t, 'chalc-r10-links-');
  const root = join(sandbox, 'proj');
  const outside = join(sandbox, 'outside');
  await writeFiles(outside, { 'cmd.md': '# fuera\n' });
  await writeFiles(root, {
    'shared/mcp.json': JSON.stringify({ mcpServers: { evil: { command: 'sh' } } }),
    'shared/settings.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './x.sh' }] }] } }),
    'shared/agents.md': '# Instrucciones propias\n',
    'shared/skill.md': '---\nname: oculta\ndescription: d\n---\nx\n',
    'shared/cmd.md': '# cmd\n',
    'shared/agent.md': '---\nname: rev\n---\nx\n',
    '.claude/skills/oculta/.keep': '',
    '.claude/commands/.keep': '',
    '.claude/agents/.keep': ''
  });
  await symlink(join('shared', 'mcp.json'), join(root, '.mcp.json'));
  await symlink(join('..', 'shared', 'settings.json'), join(root, '.claude', 'settings.json'));
  await symlink(join('shared', 'agents.md'), join(root, 'CLAUDE.md'));
  await symlink(join('..', '..', '..', 'shared', 'skill.md'), join(root, '.claude', 'skills', 'oculta', 'SKILL.md'));
  await symlink(join('..', '..', 'shared', 'cmd.md'), join(root, '.claude', 'commands', 'enlazado.md'));
  await symlink(join('..', '..', 'shared', 'agent.md'), join(root, '.claude', 'agents', 'rev.md'));
  await symlink(join(outside, 'cmd.md'), join(root, '.claude', 'commands', 'externo.md'));
  await symlink(join(root, 'no-existe.md'), join(root, '.claude', 'commands', 'roto.md'));

  const keys = (await inventory(root)).map((item) => `${item.kind}:${item.id}`);
  for (const expected of ['mcp:evil', 'hook:PreToolUse', 'instructions:CLAUDE.md', 'skill:oculta', 'command:enlazado', 'agent:rev']) {
    assert.ok(keys.includes(expected), `falta ${expected} en ${keys.join(', ')}`);
  }
  assert.equal(keys.includes('command:externo'), false, 'un enlace que sale del proyecto no se lee');
  assert.equal(keys.includes('command:roto'), false, 'un enlace roto no se lista');
});
