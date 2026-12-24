// Spec 044 (evals de las personalizaciones), Bloque 1, T3 — clasificación de relevancia y overrides (R2, R3, R4).
//
// Contrato fijado por estos tests para `catalog/evals/lib/relevance.mjs`:
//   classify(items, { root?, equipped?, overrides?, readText?, digestOfItem? }) → Promise<ClassifiedItem[]>
//
// - `items`: elementos producidos por `inventory(root)`.
// - `root`: ruta del proyecto (opcional si se inyectan `readText` y `digestOfItem`; si se pasa, lee del disco).
// - `equipped`: objeto `{ version: 1, items: [{ kind, id, path, digest, mcpKind? }] }` de `.chalc/evals/equipped.json`,
//   o `null` si el proyecto no fue equipado por chalc.
// - `overrides`: `{ include?: string[], exclude?: string[] }` leído de `evals/relevance.json`, o `null`.
// - `readText(relPath)`: opcional (síncrono o asíncrono); devuelve el contenido UTF-8 de `relPath`.
// - `digestOfItem(item)`: opcional (síncrono o asíncrono); devuelve la huella sha256 actual del elemento.
//
// Cada elemento devuelto conserva sus campos y añade:
//   origin:   'own' | 'catalog-modified' | 'catalog-generic'
//   relevant: boolean
//   reason:   clave estable en `MESSAGES[lang].reasons`:
//     'own' | 'catalog-generic' | 'catalog-modified' | 'mcp-node-local' |
//     'instructions-managed' | 'instructions-own' | 'managed-command' |
//     'override-include' | 'override-exclude'
//
// Regla de emparejamiento `item` ↔ `equipped.items`:
// - Para `item.kind === 'mcp'`: empareja solo por `entry.kind === 'mcp' && entry.id === item.id`
//   (un archivo MCP compartido como `.mcp.json` o `.codex/config.toml` puede mezclar servidores
//   de catálogo y propios; en TOML la huella se calcula sobre la config del servidor, no del archivo).
// - Para el resto (`skill`, `command`, `agent`, etc.): empareja con cualquier `entry` con
//   `entry.kind !== 'mcp'`, sea cual sea `item.kind`, si `item.path === entry.path` (p. ej. comandos
//   `chalc-*` escritos en `.claude/skills/<id>/SKILL.md` o `.agents/skills/<id>/SKILL.md`) o si
//   `item.path.startsWith(entry.path + '/')` (p. ej. skills dentro de su carpeta equipada).

import test from 'node:test';
import assert from 'node:assert/strict';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { flipEol } from './helpers/eol.mjs';
import { START, END, TOML_START, TOML_END, MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

const item = (kind, id, path) => ({ kind, id, name: id, description: '', path, assistants: ['claude'] });
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

test('R2, R3: skill del catálogo intacta (`clean-code`) es genérica y no relevante; editada es modificada; no equipada es propia', async () => {
  const items = [
    item('skill', 'clean-code', '.claude/skills/clean-code/SKILL.md'),
    item('skill', 'solid-principles', '.claude/skills/solid-principles/SKILL.md'),
    item('skill', 'notas-version', '.claude/skills/notas-version/SKILL.md')
  ];
  const equipped = {
    version: 1,
    items: [
      { kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code', digest: HASH_A },
      { kind: 'skill', id: 'solid-principles', path: '.claude/skills/solid-principles', digest: HASH_B }
    ]
  };
  const digests = { 'clean-code': HASH_A, 'solid-principles': HASH_C, 'notas-version': HASH_C };

  const out = await classify(items, {
    equipped,
    readText: () => '',
    digestOfItem: (it) => digests[it.id]
  });

  const byId = Object.fromEntries(out.map((entry) => [entry.id, entry]));
  assert.deepEqual(
    [byId['clean-code'].origin, byId['clean-code'].relevant, byId['clean-code'].reason],
    ['catalog-generic', false, 'catalog-generic']
  );
  assert.deepEqual(
    [byId['solid-principles'].origin, byId['solid-principles'].relevant, byId['solid-principles'].reason],
    ['catalog-modified', true, 'catalog-modified']
  );
  assert.deepEqual(
    [byId['notas-version'].origin, byId['notas-version'].relevant, byId['notas-version'].reason],
    ['own', true, 'own']
  );
});

test('R2, R3: MCP del catálogo `node-local` es propio y relevante; MCP normal intacto es genérico; editado es modificado', async () => {
  const items = [
    item('mcp', 'postgres', '.mcp.json'),
    item('mcp', 'next-devtools', '.mcp.json'),
    item('mcp', 'angular-cli', '.mcp.json'),
    item('mcp', 'erp-interno', '.mcp.json')
  ];
  const equipped = {
    version: 1,
    items: [
      // En catalog/mcp/postgres.json, kind es 'node-local': es un servidor propio del proyecto.
      { kind: 'mcp', id: 'postgres', path: '.mcp.json', digest: HASH_A, mcpKind: 'node-local' },
      { kind: 'mcp', id: 'next-devtools', path: '.mcp.json', digest: HASH_B, mcpKind: 'npx' },
      { kind: 'mcp', id: 'angular-cli', path: '.mcp.json', digest: HASH_B, mcpKind: 'npx' }
    ]
  };
  const digests = { postgres: HASH_A, 'next-devtools': HASH_B, 'angular-cli': HASH_C, 'erp-interno': HASH_C };

  const out = await classify(items, {
    equipped,
    readText: () => '',
    digestOfItem: (it) => digests[it.id]
  });

  const byId = Object.fromEntries(out.map((entry) => [entry.id, entry]));
  assert.deepEqual(
    [byId.postgres.origin, byId.postgres.relevant, byId.postgres.reason],
    ['own', true, 'mcp-node-local']
  );
  assert.deepEqual(
    [byId['next-devtools'].origin, byId['next-devtools'].relevant, byId['next-devtools'].reason],
    ['catalog-generic', false, 'catalog-generic']
  );
  assert.deepEqual(
    [byId['angular-cli'].origin, byId['angular-cli'].relevant, byId['angular-cli'].reason],
    ['catalog-modified', true, 'catalog-modified']
  );
  assert.deepEqual(
    [byId['erp-interno'].origin, byId['erp-interno'].relevant, byId['erp-interno'].reason],
    ['own', true, 'own']
  );
});

test('R2, R3: instrucciones solo con bloque gestionado son genéricas (también con CRLF); texto fuera del bloque o bloque TOML en AGENTS.md son propios', async () => {
  const managedOnly = `${START}\n## Chalc\n- clean-code\n${END}\n`;
  const withOwnText = `# Reglas del equipo\n\nNunca borrar migraciones.\n\n${managedOnly}`;
  const tomlOnly = `${TOML_START}\n[mcp_servers.x]\n${TOML_END}\n`;
  const unpaired = `${START}\n## Chalc sin cierre\n`;

  const equipped = { version: 1, items: [] };

  // Solo bloque HTML (LF y CRLF vía flipEol, regla Windows 12) → genérico.
  for (const content of [managedOnly, flipEol(managedOnly)]) {
    const [res] = await classify([item('instructions', 'CLAUDE.md', 'CLAUDE.md')], {
      equipped,
      readText: () => content
    });
    assert.deepEqual([res.origin, res.relevant, res.reason], ['catalog-generic', false, 'instructions-managed']);
  }

  // Texto propio fuera del bloque HTML (LF y CRLF vía flipEol) → propio.
  for (const content of [withOwnText, flipEol(withOwnText)]) {
    const [res] = await classify([item('instructions', 'CLAUDE.md', 'CLAUDE.md')], {
      equipped,
      readText: () => content
    });
    assert.deepEqual([res.origin, res.relevant, res.reason], ['own', true, 'instructions-own']);
  }

  // AGENTS.md usa bloque HTML, nunca el bloque TOML de Codex: un bloque TOML cuenta como texto propio.
  const [agentsHtml] = await classify([item('instructions', 'AGENTS.md', 'AGENTS.md')], {
    equipped,
    readText: () => managedOnly
  });
  assert.deepEqual([agentsHtml.origin, agentsHtml.relevant, agentsHtml.reason], ['catalog-generic', false, 'instructions-managed']);

  const [agentsToml] = await classify([item('instructions', 'AGENTS.md', 'AGENTS.md')], {
    equipped,
    readText: () => tomlOnly
  });
  assert.deepEqual([agentsToml.origin, agentsToml.relevant, agentsToml.reason], ['own', true, 'instructions-own']);

  // Marcadores descabalados sin cierre no se tratan como bloque gestionado vacío.
  const [broken] = await classify([item('instructions', 'CLAUDE.md', 'CLAUDE.md')], {
    equipped,
    readText: () => unpaired
  });
  assert.deepEqual([broken.origin, broken.relevant, broken.reason], ['own', true, 'instructions-own']);
});

test('R2, R3: comandos `chalc-*` con la marca `MANAGED_MARK` son genéricos; comandos propios son relevantes', async () => {
  const items = [
    item('command', 'chalc-live', '.cursor/commands/chalc-live.md'),
    item('command', 'desplegar', '.cursor/commands/desplegar.md')
  ];
  const texts = {
    '.cursor/commands/chalc-live.md': `<!-- ${MANAGED_MARK}: generado por chalc -->\n\nLevanta el tablero.\n`,
    '.cursor/commands/desplegar.md': '# Desplegar\nPasos propios.\n'
  };

  const out = await classify(items, {
    equipped: { version: 1, items: [] },
    readText: (rel) => texts[rel] || ''
  });
  const byId = Object.fromEntries(out.map((entry) => [entry.id, entry]));

  assert.deepEqual(
    [byId['chalc-live'].origin, byId['chalc-live'].relevant, byId['chalc-live'].reason],
    ['catalog-generic', false, 'managed-command']
  );
  assert.deepEqual(
    [byId.desplegar.origin, byId.desplegar.relevant, byId.desplegar.reason],
    ['own', true, 'own']
  );
});

test('R4: `evals/relevance.json` (include/exclude) prevalece sobre la clasificación por defecto y lo indica en `reason`', async () => {
  const items = [
    item('skill', 'clean-code', '.claude/skills/clean-code/SKILL.md'),
    item('skill', 'mi-skill', '.claude/skills/mi-skill/SKILL.md')
  ];
  const equipped = {
    version: 1,
    items: [{ kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code', digest: HASH_A }]
  };
  const overrides = { include: ['clean-code'], exclude: ['mi-skill'] };

  const out = await classify(items, {
    equipped,
    overrides,
    readText: () => '',
    digestOfItem: () => HASH_A
  });
  const byId = Object.fromEntries(out.map((entry) => [entry.id, entry]));

  assert.deepEqual(
    [byId['clean-code'].origin, byId['clean-code'].relevant, byId['clean-code'].reason],
    ['catalog-generic', true, 'override-include']
  );
  assert.deepEqual(
    [byId['mi-skill'].origin, byId['mi-skill'].relevant, byId['mi-skill'].reason],
    ['own', false, 'override-exclude']
  );
});

test('R2, R2d: sin `equipped.json`, lo de chalc se reconoce por sus marcas y el resto es propio', async () => {
  const items = [
    item('skill', 'clean-code', '.claude/skills/clean-code/SKILL.md'),
    item('mcp', 'next-devtools', '.mcp.json'),
    item('instructions', 'CLAUDE.md', 'CLAUDE.md'),
    item('command', 'chalc-live', '.cursor/commands/chalc-live.md')
  ];

  const out = await classify(items, {
    equipped: null,
    readText: (rel) => (rel === 'CLAUDE.md' ? `${START}\n## Chalc\n${END}\n` : `<!-- ${MANAGED_MARK} -->\n`),
    digestOfItem: () => HASH_A
  });

  const byId = Object.fromEntries(out.map((entry) => [entry.id, entry]));
  assert.deepEqual(
    [byId['CLAUDE.md'].origin, byId['CLAUDE.md'].relevant, byId['CLAUDE.md'].reason],
    ['catalog-generic', false, 'instructions-managed']
  );
  assert.deepEqual(
    [byId['chalc-live'].origin, byId['chalc-live'].relevant, byId['chalc-live'].reason],
    ['catalog-generic', false, 'managed-command']
  );
  assert.deepEqual(
    [byId['clean-code'].origin, byId['clean-code'].relevant, byId['clean-code'].reason],
    ['own', true, 'own']
  );
  assert.deepEqual(
    [byId['next-devtools'].origin, byId['next-devtools'].relevant, byId['next-devtools'].reason],
    ['own', true, 'own']
  );
});

test('R2, R3: `classify` con `root` en disco lee instrucciones y archivos reales (con CRLF)', async (t) => {
  const root = await tempDir(t, 'chalc-044-rel-disk-');
  await writeFiles(root, {
    'CLAUDE.md': flipEol(`${START}\n## Chalc\n${END}\n`),
    'AGENTS.md': flipEol(`# Proyecto propio\n\n${START}\n## Chalc\n${END}\n`),
    '.cursor/commands/chalc-live.md': `<!-- ${MANAGED_MARK}: auto -->\n`
  });

  const out = await classify(
    [
      item('instructions', 'CLAUDE.md', 'CLAUDE.md'),
      item('instructions', 'AGENTS.md', 'AGENTS.md'),
      item('command', 'chalc-live', '.cursor/commands/chalc-live.md')
    ],
    { root, equipped: { version: 1, items: [] } }
  );

  const byId = Object.fromEntries(out.map((entry) => [entry.id, entry]));
  assert.equal(byId['CLAUDE.md'].relevant, false);
  assert.equal(byId['AGENTS.md'].relevant, true);
  assert.equal(byId['chalc-live'].relevant, false);
});

test('R2, R3: empareja con `equipped` por `path` exacto o contenido (con frontera `/`) sea cual sea `item.kind`', async () => {
  const items = [
    // Comandos chalc-* escritos como skills en Claude y Codex: inventory los devuelve como `skill`,
    // pero equipped.json los registra con `kind: 'command'` y el mismo `path`.
    item('skill', 'chalc-live', '.claude/skills/chalc-live/SKILL.md'),
    item('skill', 'chalc-spec', '.agents/skills/chalc-spec/SKILL.md'),
    // Skill de catálogo dentro de la carpeta registrada en equipped y otra carpeta propia con prefijo parecido.
    item('skill', 'clean-code', '.claude/skills/clean-code/SKILL.md'),
    item('skill', 'clean-code-extra', '.claude/skills/clean-code-extra/SKILL.md')
  ];
  const equipped = {
    version: 1,
    items: [
      { kind: 'command', id: 'chalc-live', path: '.claude/skills/chalc-live/SKILL.md', digest: HASH_A },
      { kind: 'command', id: 'chalc-spec', path: '.agents/skills/chalc-spec/SKILL.md', digest: HASH_B },
      { kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code', digest: HASH_A }
    ]
  };
  const digests = {
    'chalc-live': HASH_A,
    'chalc-spec': HASH_C,
    'clean-code': HASH_A,
    'clean-code-extra': HASH_A
  };

  const out = await classify(items, {
    equipped,
    readText: () => '',
    digestOfItem: (it) => digests[it.id]
  });

  const byId = Object.fromEntries(out.map((entry) => [entry.id, entry]));
  assert.deepEqual(
    [byId['chalc-live'].origin, byId['chalc-live'].relevant, byId['chalc-live'].reason],
    ['catalog-generic', false, 'catalog-generic']
  );
  assert.deepEqual(
    [byId['chalc-spec'].origin, byId['chalc-spec'].relevant, byId['chalc-spec'].reason],
    ['catalog-modified', true, 'catalog-modified']
  );
  assert.deepEqual(
    [byId['clean-code'].origin, byId['clean-code'].relevant, byId['clean-code'].reason],
    ['catalog-generic', false, 'catalog-generic']
  );
  assert.deepEqual(
    [byId['clean-code-extra'].origin, byId['clean-code-extra'].relevant, byId['clean-code-extra'].reason],
    ['own', true, 'own'],
    'un prefijo de carpeta sin frontera `/` no debe emparejar con la skill del catálogo'
  );
});
