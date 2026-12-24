// Spec 044 (evals de las personalizaciones), Bloque 1 — pruebas unitarias de `equipped.mjs` (R2, R25).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { EQUIPPED_REL, buildEquipped, readEquipped, writeEquipped } from '../catalog/evals/lib/equipped.mjs';

test('R2, R25: `buildEquipped` con opciones por defecto o target desconocido devuelve registro válido', async (t) => {
  const root = await tempDir(t, 'chalc-044-eq-defaults-');
  assert.deepEqual(await buildEquipped(root), { version: 1, items: [] });
  assert.deepEqual(await buildEquipped(root, {}), { version: 1, items: [] });

  await writeFiles(root, { '.claude/skills/clean-code/SKILL.md': '# Clean Code\n' });
  const fallback = await buildEquipped(root, { targetName: 'desconocido', skills: ['clean-code'] });
  assert.equal(fallback.items.length, 1);
  assert.equal(fallback.items[0].path, '.claude/skills/clean-code');
});

test('R2, R25: `buildEquipped` omite skills sin carpeta, archivos ausentes o directorios y MCP ausente, y conserva `mcpKind` solo si existe', async (t) => {
  const root = await tempDir(t, 'chalc-044-eq-missing-');
  await writeFiles(root, {
    '.claude/skills/valida/SKILL.md': '# Valida\n',
    '.claude/skills/archivo-no-carpeta': 'no soy una carpeta',
    '.claude/skills/chalc-live/SKILL.md': '# Live\n',
    '.claude/agents/revisor.md': '# Revisor\n',
    '.mcp.json': JSON.stringify({
      mcpServers: {
        postgres: { command: 'node', args: ['pg.js'] },
        'sin-kind': { command: 'node', args: ['other.js'] }
      }
    })
  });
  // Regla Windows 6: directorios en lugar de archivos regulares deben omitirse.
  await mkdir(join(root, '.claude', 'agents', 'dir-agente.md'), { recursive: true });
  await mkdir(join(root, '.cursor', 'commands', 'dir-cmd.md'), { recursive: true });

  const result = await buildEquipped(root, {
    targetName: 'claude',
    skills: ['valida', 'valida', 'inexistente', 'archivo-no-carpeta'],
    commands: [
      { id: 'chalc-live', path: '.claude/skills/chalc-live/SKILL.md' },
      { id: 'ausente', path: '.claude/skills/ausente/SKILL.md' },
      { id: 'dir-cmd', path: '.cursor/commands/dir-cmd.md' }
    ],
    agents: [
      { id: 'revisor', path: '.claude/agents/revisor.md' },
      { id: 'ausente', path: '.claude/agents/ausente.md' },
      { id: 'dir-agente', path: '.claude/agents/dir-agente.md' }
    ],
    mcps: [
      { id: 'postgres', mcpKind: 'node-local' },
      { id: 'sin-kind' },
      { id: 'no-en-archivo', mcpKind: 'npx' }
    ]
  });

  assert.deepEqual(
    result.items.map((item) => `${item.kind}:${item.id}`),
    ['agent:revisor', 'command:chalc-live', 'mcp:postgres', 'mcp:sin-kind', 'skill:valida']
  );

  const pg = result.items.find((item) => item.id === 'postgres');
  const plain = result.items.find((item) => item.id === 'sin-kind');
  assert.equal(pg.mcpKind, 'node-local');
  assert.equal(Object.hasOwn(plain, 'mcpKind'), false, 'no debe añadir mcpKind si no venía informado');
});

test('R2, R25: `buildEquipped` produce un orden estable por kind y luego por id sin depender del orden de entrada', async (t) => {
  const root = await tempDir(t, 'chalc-044-eq-order-');
  await writeFiles(root, {
    '.claude/skills/zeta/SKILL.md': '# Zeta\n',
    '.claude/skills/alfa/SKILL.md': '# Alfa\n',
    '.claude/skills/media/SKILL.md': '# Media\n',
    '.claude/skills/chalc-teams/SKILL.md': '# Teams\n',
    '.claude/skills/chalc-live/SKILL.md': '# Live\n',
    '.claude/agents/seguridad.md': '# Seguridad\n',
    '.claude/agents/analista.md': '# Analista\n',
    '.mcp.json': JSON.stringify({
      mcpServers: {
        'z-mcp': { command: 'node', args: ['z.js'] },
        'a-mcp': { command: 'node', args: ['a.js'] }
      }
    })
  });

  const first = await buildEquipped(root, {
    targetName: 'claude',
    skills: ['zeta', 'alfa', 'media'],
    commands: [
      { id: 'chalc-teams', path: '.claude/skills/chalc-teams/SKILL.md' },
      { id: 'chalc-live', path: '.claude/skills/chalc-live/SKILL.md' }
    ],
    agents: [
      { id: 'seguridad', path: '.claude/agents/seguridad.md' },
      { id: 'analista', path: '.claude/agents/analista.md' }
    ],
    mcps: [{ id: 'z-mcp' }, { id: 'a-mcp' }]
  });

  const reversed = await buildEquipped(root, {
    targetName: 'claude',
    skills: ['media', 'alfa', 'zeta'],
    commands: [
      { id: 'chalc-live', path: '.claude/skills/chalc-live/SKILL.md' },
      { id: 'chalc-teams', path: '.claude/skills/chalc-teams/SKILL.md' }
    ],
    agents: [
      { id: 'analista', path: '.claude/agents/analista.md' },
      { id: 'seguridad', path: '.claude/agents/seguridad.md' }
    ],
    mcps: [{ id: 'a-mcp' }, { id: 'z-mcp' }]
  });

  assert.deepEqual(first.items.map((item) => `${item.kind}:${item.id}`), [
    'agent:analista',
    'agent:seguridad',
    'command:chalc-live',
    'command:chalc-teams',
    'mcp:a-mcp',
    'mcp:z-mcp',
    'skill:alfa',
    'skill:media',
    'skill:zeta'
  ]);
  assert.deepEqual(reversed, first);
});

test('R2, R25: `writeEquipped` devuelve `{ rel, data }` y `readEquipped` rechaza ausente, directorio, JSON inválido, versión distinta o items inválidos', async (t) => {
  const root = await tempDir(t, 'chalc-044-eq-io-');
  assert.equal(await readEquipped(root), null, 'sin archivo debe devolver null');

  // Directorio en la ruta de equipped.json → null.
  const dirCase = await tempDir(t, 'chalc-044-eq-dir-');
  await mkdir(join(dirCase, ...EQUIPPED_REL.split('/')), { recursive: true });
  assert.equal(await readEquipped(dirCase), null);

  for (const bad of ['{ json roto', 'null', JSON.stringify({ version: 2, items: [] }), JSON.stringify({ version: 1, items: 'no-array' })]) {
    await writeFiles(root, { [EQUIPPED_REL]: bad });
    assert.equal(await readEquipped(root), null, `contenido inválido debe devolver null: ${bad}`);
  }

  await writeFiles(root, { '.claude/skills/clean-code/SKILL.md': '# Clean\n' });
  const written = await writeEquipped(root, { targetName: 'claude', skills: ['clean-code'] });
  assert.equal(written.rel, EQUIPPED_REL);
  assert.equal(written.data.version, 1);
  assert.equal(written.data.items.length, 1);
  assert.deepEqual(await readEquipped(root), written.data);
});
