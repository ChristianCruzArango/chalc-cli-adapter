// Spec 044 (evals de las personalizaciones), Bloque 1 — pruebas de endurecimiento de comportamiento
// para digest, inventory, relevance, evals CLI, evalsemit, equip, integrityemit y commands (R1–R5, R25).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { START, END, MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';
import { configDigest, stableJson, treeDigest } from '../catalog/evals/lib/digest.mjs';
import { EQUIPPED_REL } from '../catalog/evals/lib/equipped.mjs';
import { inventory, readMcpServersFromFile } from '../catalog/evals/lib/inventory.mjs';
import { RELEVANCE_REL, classify, readOverrides, updateOverrides } from '../catalog/evals/lib/relevance.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { emitEvals } from '../lib/evalsemit.mjs';
import { emitIntegrity } from '../lib/integrityemit.mjs';
import { applyEquipment, emitRepoTools, loadTargetModule, resolveMcps } from '../lib/commands/equip.mjs';
import { detectContext } from '../lib/detect.mjs';
import { commandEntries } from '../lib/targetkit/commands.mjs';

const HASH_A = 'a'.repeat(64);
const item = (kind, id, path) => ({ kind, id, name: id, description: '', path, assistants: ['claude'] });

async function runCli(root, ...args) {
  const lines = [];
  const code = await main({
    argv: ['node', 'evals.mjs', ...args],
    cwd: root,
    write: (line) => lines.push(line),
    launch: async () => null
  });
  return { code, text: lines.join('\n'), lines };
}

test('R2: `stableJson`, `configDigest` y `treeDigest` ordenan claves, omiten undefined y cumplen la fórmula exacta del árbol', async (t) => {
  assert.equal(stableJson({ b: 2, a: 1, skip: undefined, nested: { z: true, a: [3, 1] } }), '{"a":1,"b":2,"nested":{"a":[3,1],"z":true}}');
  assert.equal(configDigest({ b: 2, a: 1 }), configDigest({ a: 1, b: 2 }));

  const missingDir = join(await tempDir(t, 'chalc-044-dig-miss-'), 'no-existe');
  assert.equal(await treeDigest(missingDir), digestOf(''), 'carpeta inexistente devuelve huella vacía sin lanzar');

  const dir = await tempDir(t, 'chalc-044-dig-exact-');
  await writeFiles(dir, {
    'z.md': 'ultimo\n',
    'a/uno.md': 'primero\n',
    'm.md': 'medio\n'
  });
  const expected = digestOf([
    `a/uno.md\n${digestOf('primero\n')}`,
    `m.md\n${digestOf('medio\n')}`,
    `z.md\n${digestOf('ultimo\n')}`
  ].join('\n'));
  assert.equal(await treeDigest(dir), expected);
});

test('R2: `treeDigest` ignora enlaces simbólicos rotos sin fallar', { skip: process.platform === 'win32' }, async (t) => {
  const dir = await tempDir(t, 'chalc-044-dig-sym-');
  await writeFiles(dir, { 'ok.md': 'contenido\n' });
  await symlink(join(dir, 'no-existe-destino'), join(dir, 'roto.md'));
  assert.equal(await treeDigest(dir), digestOf(`ok.md\n${digestOf('contenido\n')}`));
});

test('R1: `inventory` y `readMcpServersFromFile` filtran extensiones, nombres vacíos, hooks vacíos y tipos inválidos', async (t) => {
  const root = await tempDir(t, 'chalc-044-inv-hard-');
  assert.deepEqual(await readMcpServersFromFile(root, 'desconocido.json'), {});

  await writeFiles(root, {
    '.mcp.json': JSON.stringify({ mcpServers: ['no-es-objeto', 'otro'] }),
    '.cursor/mcp.json': JSON.stringify({ mcpServers: 'texto' }),
    '.claude/agents/notas.txt': '# No es markdown\n',
    '.claude/agents/.md': '# Id vacio\n',
    '.github/agents/readme.md': '# Sufijo incorrecto\n',
    '.github/agents/.agent.md': '# Id vacio\n',
    '.github/instructions/readme.md': '# No es .instructions.md\n',
    '.github/instructions/valid.instructions.md': '# Valida\n',
    '.claude/settings.json': JSON.stringify({
      hooks: {
        Vacio: [],
        Nulo: null,
        Falso: false,
        Activo: [{ matcher: 'Edit' }],
        Objeto: { enabled: true }
      }
    })
  });
  await mkdir(join(root, '.github', 'instructions', 'dir.instructions.md'), { recursive: true });

  const items = await inventory(root);
  assert.deepEqual(items.map((i) => `${i.kind}:${i.id}`), [
    'hook:Activo',
    'hook:Objeto',
    'instructions:.github/instructions/valid.instructions.md'
  ]);

  // `hooks` no objeto (array o primitivo) se ignora sin error.
  for (const hooks of [[], 'invalido', null]) {
    await writeFiles(root, { '.claude/settings.json': JSON.stringify({ hooks }) });
    const out = await inventory(root);
    assert.deepEqual(out.filter((i) => i.kind === 'hook'), []);
  }
});

test('R2, R3, R4: `classify`, `readOverrides` y `updateOverrides` cubren casos límite de marcadores, emparejamiento y overrides', async (t) => {
  // Sin `equipped`, `reason` es exactamente 'own' y las opciones por defecto funcionan.
  const [noEq] = await classify([item('skill', 'mi-skill', '.claude/skills/mi-skill/SKILL.md')]);
  assert.deepEqual([noEq.origin, noEq.relevant, noEq.reason], ['own', true, 'own']);

  // Sin `root` ni `readText`/`digestOfItem`: no falla y clasifica seguro.
  const withoutRoot = await classify(
    [
      item('skill', 'clean-code', '.claude/skills/clean-code/SKILL.md'),
      item('instructions', 'CLAUDE.md', 'CLAUDE.md'),
      item('instructions', 'vacia', '')
    ],
    { equipped: { version: 1, items: [{ kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code', digest: HASH_A }] } }
  );
  assert.equal(withoutRoot[0].origin, 'catalog-modified');
  assert.equal(withoutRoot[1].reason, 'instructions-own');
  assert.equal(withoutRoot[2].reason, 'instructions-own');

  // Marcadores HTML invertidos, duplicados o texto nulo → propios.
  const badInstructions = [
    `${END}\n${START}\n`,
    `${START}\n${START}\n${END}\n`,
    `${START}\n${END}\n${END}\n`,
    `${START}\n${END}\n${START}\n${END}\n`,
    null
  ];
  for (const text of badInstructions) {
    const [res] = await classify([item('instructions', 'CLAUDE.md', 'CLAUDE.md')], {
      equipped: { version: 1, items: [] },
      readText: () => text
    });
    assert.deepEqual([res.origin, res.relevant, res.reason], ['own', true, 'instructions-own']);
  }

  // Emparejamiento estricto: MCP nunca empareja con entradas no-MCP y viceversa.
  const cross = await classify(
    [
      item('mcp', 'compartido', '.mcp.json'),
      item('instructions', '.mcp.json', '.mcp.json')
    ],
    {
      equipped: {
        version: 1,
        items: [
          { kind: 'skill', id: 'compartido', path: '.claude/skills/compartido', digest: HASH_A },
          { kind: 'mcp', id: 'otro', path: '.mcp.json', digest: HASH_A }
        ]
      },
      readText: () => '# Propio\n',
      digestOfItem: () => HASH_A
    }
  );
  assert.equal(cross[0].origin, 'own', 'MCP no debe emparejar con una skill del mismo id');
  assert.equal(cross[1].origin, 'own', 'instrucciones no deben emparejar con una entrada MCP');

  // Comandos `chalc-*` (incluidas skills `chalc-*` con marca, R2d): genéricos solo con prefijo `chalc-` Y `MANAGED_MARK`.
  const cmdEdge = await classify(
    [
      item('command', 'chalc-propio', '.cursor/commands/chalc-propio.md'),
      item('command', 'propio-con-marca', '.cursor/commands/propio.md'),
      item('skill', 'chalc-skill', '.claude/skills/chalc-skill/SKILL.md'),
      item('command', 'chalc-nulo', '.cursor/commands/chalc-nulo.md')
    ],
    {
      equipped: { version: 1, items: [] },
      readText: (rel) => {
        if (rel.endsWith('chalc-nulo.md')) return null;
        if (rel.endsWith('chalc-propio.md')) return '# Comando propio sin marca\n';
        return `<!-- ${MANAGED_MARK} -->\n`;
      }
    }
  );
  const cmdById = Object.fromEntries(cmdEdge.map((entry) => [entry.id, entry]));
  assert.deepEqual(
    [cmdById['chalc-skill'].origin, cmdById['chalc-skill'].relevant, cmdById['chalc-skill'].reason],
    ['catalog-generic', false, 'managed-command']
  );
  for (const id of ['chalc-propio', 'propio-con-marca', 'chalc-nulo']) {
    assert.deepEqual([cmdById[id].origin, cmdById[id].relevant, cmdById[id].reason], ['own', true, 'own'], id);
  }

  // Si CLAUDE.md es un directorio en disco, classify no falla y lo trata como propio.
  const dirInstRoot = await tempDir(t, 'chalc-044-rel-dir-');
  await mkdir(join(dirInstRoot, 'CLAUDE.md'), { recursive: true });
  const [dirInst] = await classify([item('instructions', 'CLAUDE.md', 'CLAUDE.md')], {
    root: dirInstRoot,
    equipped: { version: 1, items: [] }
  });
  assert.deepEqual([dirInst.origin, dirInst.relevant, dirInst.reason], ['own', true, 'instructions-own']);

  // `readOverrides` y `updateOverrides` con casos límite en disco.
  const root = await tempDir(t, 'chalc-044-ovr-');
  assert.equal(await readOverrides(root), null);

  for (const bad of ['{roto', 'null', '[]', '"texto"']) {
    await writeFiles(root, { [RELEVANCE_REL]: bad });
    assert.equal(await readOverrides(root), null, `override inválido debe devolver null: ${bad}`);
  }

  await writeFiles(root, {
    [RELEVANCE_REL]: JSON.stringify({ include: ['a', 42, null], exclude: ['b', false] })
  });
  // R4h: listas con elementos que no son textos invalidan el archivo (se avisa; no se limpia en silencio).
  assert.equal(await readOverrides(root), null);

  await writeFiles(root, { [RELEVANCE_REL]: JSON.stringify({}) });
  assert.deepEqual(await readOverrides(root), { include: [], exclude: [] });

  // Deduplicación en exclude conservando otros ids, y acción desconocida solo limpia el id.
  await updateOverrides(root, 'exclude', 'uno');
  await updateOverrides(root, 'exclude', 'dos');
  assert.deepEqual(await updateOverrides(root, 'exclude', 'uno'), { include: [], exclude: ['dos', 'uno'] });
  assert.deepEqual(await updateOverrides(root, 'desconocida', 'uno'), { include: [], exclude: ['dos'] });
});

test('R1, R5: CLI `inventory` filtra evals/corridas inválidas, compara fechas y formatea secciones sin ruido', async (t) => {
  const root = await tempDir(t, 'chalc-044-cli-hard-');
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/con-eval-sin-run/SKILL.md': '---\nname: Sin Run\n---\n',
    '.claude/skills/con-runs/SKILL.md': '---\nname: Con Runs\n---\n',
    '.mcp.json': JSON.stringify({
      mcpServers: {
        '../escape': { command: 'node', args: ['x.js'] },
        '..\\escape-win': { command: 'node', args: ['y.js'] }
      }
    }),
    'escape/trampa.eval.yaml': 'name: trampa\n',
    'escape-win/trampa.eval.yaml': 'name: trampa-win\n',
    'evals/con-eval-sin-run/z.eval.yaml': 'name: z\n',
    'evals/con-eval-sin-run/a.eval.json': '{}',
    'evals/con-eval-sin-run/notas.txt': 'ignorar',
    '.chalc/evals-out/runs/ignorado.txt': JSON.stringify({ target: { id: 'con-runs' }, finishedAt: '2099-01-01T00:00:00Z', passRate: 1 }),
    '.chalc/evals-out/runs/corrupto.json': '{roto',
    '.chalc/evals-out/runs/nulo.json': 'null',
    '.chalc/evals-out/runs/sin-target.json': JSON.stringify({ finishedAt: '2099-01-01T00:00:00Z', passRate: 1 }),
    '.chalc/evals-out/runs/id-num.json': JSON.stringify({ target: { id: 123 }, finishedAt: '2099-01-01T00:00:00Z', passRate: 1 }),
    '.chalc/evals-out/runs/fecha-num.json': JSON.stringify({ target: { id: 'con-runs' }, finishedAt: 999, passRate: 1 }),
    '.chalc/evals-out/runs/rate-str.json': JSON.stringify({ target: { id: 'con-runs' }, finishedAt: '2099-01-01T00:00:00Z', passRate: '1' }),
    // 11:30Z es más reciente que 12:00+02:00 (10:00Z), aunque léxicamente '11:30' < '12:00'.
    '.chalc/evals-out/runs/01-utc.json': JSON.stringify({ target: { id: 'con-runs' }, finishedAt: '2026-12-18T11:30:00Z', passRate: 0.7 }),
    '.chalc/evals-out/runs/02-offset.json': JSON.stringify({ target: { id: 'con-runs' }, finishedAt: '2026-12-18T12:00:00+02:00', passRate: 0.2 }),
    // Empate exacto de fecha: conserva la primera corrida (0.7) y no la pisa con 0.1.
    '.chalc/evals-out/runs/03-tie.json': JSON.stringify({ target: { id: 'con-runs' }, finishedAt: '2026-12-18T11:30:00Z', passRate: 0.1 })
  });
  await mkdir(join(root, 'evals', 'con-eval-sin-run', 'carpeta.eval.yaml'), { recursive: true });
  await mkdir(join(root, '.chalc', 'evals-out', 'runs', 'carpeta.json'), { recursive: true });

  const jsonOut = await runCli(root, 'inventory', '--json');
  assert.equal(jsonOut.code, 0, jsonOut.text);
  const byId = Object.fromEntries(JSON.parse(jsonOut.text).items.map((entry) => [entry.id, entry]));

  assert.deepEqual(byId['../escape'].evals, [], 'id con .. y / no debe leer fuera de evals/');
  assert.deepEqual(byId['..\\escape-win'].evals, [], 'id con .. y \\ no debe leer fuera de evals/');
  assert.deepEqual(byId['con-eval-sin-run'].evals, [
    'evals/con-eval-sin-run/a.eval.json',
    'evals/con-eval-sin-run/z.eval.yaml'
  ]);
  assert.equal(byId['con-eval-sin-run'].lastRun, null);
  assert.deepEqual(byId['con-runs'].lastRun, { finishedAt: '2026-12-18T11:30:00Z', passRate: 0.7 });

  // Solo relevantes → no muestra encabezado de genéricos ni línea separadora; muestra evals sin lastRun.
  const onlyRel = await runCli(root, 'inventory');
  assert.equal(onlyRel.code, 0);
  assert.ok(onlyRel.text.includes(MESSAGES.es.inventoryRelevant));
  assert.equal(onlyRel.text.includes(MESSAGES.es.inventoryGeneric), false);
  const sinRunLine = onlyRel.lines.find((line) => line.includes('con-eval-sin-run'));
  assert.ok(sinRunLine && sinRunLine.endsWith(MESSAGES.es.evalsCount(2)), sinRunLine);

  // Corrida con finishedAt no string se descarta incluso si es la única corrida del elemento.
  const badDateRoot = await tempDir(t, 'chalc-044-cli-baddate-');
  await writeFiles(badDateRoot, {
    '.claude/skills/s/SKILL.md': '# S\n',
    '.chalc/evals-out/runs/a.json': JSON.stringify({ target: { id: 's' }, finishedAt: 123456, passRate: 0.9 })
  });
  assert.equal(JSON.parse((await runCli(badDateRoot, 'inventory', '--json')).text).items[0].lastRun, null);

  // Fechas no parseables por Date.parse usan comparación lexicográfica (y empate conserva la primera).
  const nonIsoRoot = await tempDir(t, 'chalc-044-cli-noniso-');
  await writeFiles(nonIsoRoot, {
    '.claude/skills/s/SKILL.md': '# S\n',
    '.chalc/evals-out/runs/01-b.json': JSON.stringify({ target: { id: 's' }, finishedAt: 'beta', passRate: 0.8 }),
    '.chalc/evals-out/runs/02-a.json': JSON.stringify({ target: { id: 's' }, finishedAt: 'alpha', passRate: 0.2 }),
    '.chalc/evals-out/runs/03-tie.json': JSON.stringify({ target: { id: 's' }, finishedAt: 'beta', passRate: 0.1 }),
    '.chalc/evals-out/runs/04-z.json': JSON.stringify({ target: { id: 's' }, finishedAt: 'zeta', passRate: 0.95 })
  });
  const nonIso = JSON.parse((await runCli(nonIsoRoot, 'inventory', '--json')).text);
  assert.deepEqual(nonIso.items[0].lastRun, { finishedAt: 'zeta', passRate: 0.95 });

  // Mezcla de una fecha ISO válida y otra no parseable cae al orden lexicográfico.
  const mixDateRoot = await tempDir(t, 'chalc-044-cli-mixdate-');
  await writeFiles(mixDateRoot, {
    '.claude/skills/s/SKILL.md': '# S\n',
    '.chalc/evals-out/runs/01-iso.json': JSON.stringify({ target: { id: 's' }, finishedAt: '2026-12-18T00:00:00Z', passRate: 0.4 }),
    '.chalc/evals-out/runs/02-raw.json': JSON.stringify({ target: { id: 's' }, finishedAt: 'zzz-custom', passRate: 0.9 })
  });
  const mixDate = JSON.parse((await runCli(mixDateRoot, 'inventory', '--json')).text);
  assert.deepEqual(mixDate.items[0].lastRun, { finishedAt: 'zzz-custom', passRate: 0.9 });

  // Solo genéricos → no muestra encabezado de relevantes ni línea en blanco inicial.
  const onlyGenRoot = await tempDir(t, 'chalc-044-cli-onlygen-');
  await writeFiles(onlyGenRoot, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.chalc/evals/equipped.json': JSON.stringify({ version: 1, items: [] }),
    'CLAUDE.md': `${START}\n## Chalc\n${END}\n`
  });
  const onlyGen = await runCli(onlyGenRoot, 'inventory');
  assert.equal(onlyGen.code, 0);
  assert.equal(onlyGen.lines[0], MESSAGES.es.inventoryGeneric);
  assert.equal(onlyGen.text.includes(MESSAGES.es.inventoryRelevant), false);

  // Relevantes + genéricos → línea en blanco exacta entre ambas secciones.
  await writeFiles(onlyGenRoot, { '.claude/skills/propia/SKILL.md': '# Propia\n' });
  const both = await runCli(onlyGenRoot, 'inventory');
  const genIdx = both.lines.indexOf(MESSAGES.es.inventoryGeneric);
  assert.ok(genIdx > 1 && both.lines[genIdx - 1] === '', `debe haber una línea vacía antes de genéricos: ${JSON.stringify(both.lines)}`);

  // `relevance` rechaza --include y --exclude a la vez, y rechaza ids que empiezan por `-`.
  for (const args of [
    ['relevance', '--include', 'propia', '--exclude', 'propia'],
    ['relevance', '--include', '-propia']
  ]) {
    const res = await runCli(onlyGenRoot, ...args);
    assert.deepEqual([res.code, res.text], [1, MESSAGES.es.usage], args.join(' '));
  }
});

test('R2, R25: `emitEvals` sin equipped no escribe equipped.json; con equipped resuelve mcpKind y respeta targetName', async (t) => {
  const plain = await tempDir(t, 'chalc-044-emit-plain-');
  await emitEvals(plain);
  assert.equal(existsSync(join(plain, ...EQUIPPED_REL.split('/'))), false);

  // Target desconocido cae a claude; MCP sin kind lo resuelve desde el catálogo; MCP desconocido no rompe.
  const fallback = await tempDir(t, 'chalc-044-emit-fb-');
  await writeFiles(fallback, {
    '.claude/skills/clean-code/SKILL.md': '# Clean\n',
    '.claude/agents/revisor.md': '# Revisor\n',
    '.mcp.json': JSON.stringify({
      mcpServers: {
        postgres: { command: 'node', args: ['pg.js'] },
        'propio-kind': { command: 'node', args: ['k.js'] },
        'propio-mcpkind': { command: 'node', args: ['mk.js'] },
        'custom-no-cat': { command: 'node', args: ['c.js'] }
      }
    })
  });
  await emitEvals(fallback, {
    equipped: {
      targetName: 'desconocido',
      skills: ['clean-code'],
      roles: [{ id: 'revisor' }],
      mcps: [
        { id: 'postgres' },
        { id: 'propio-kind', kind: 'node-local' },
        { id: 'propio-mcpkind', mcpKind: 'http' },
        { id: 'custom-no-cat' }
      ]
    }
  });
  const saved = JSON.parse(await readFile(join(fallback, ...EQUIPPED_REL.split('/')), 'utf8'));
  const pg = saved.items.find((entry) => entry.kind === 'mcp' && entry.id === 'postgres');
  const pk = saved.items.find((entry) => entry.kind === 'mcp' && entry.id === 'propio-kind');
  const pmk = saved.items.find((entry) => entry.kind === 'mcp' && entry.id === 'propio-mcpkind');
  const custom = saved.items.find((entry) => entry.kind === 'mcp' && entry.id === 'custom-no-cat');
  assert.equal(pg.mcpKind, 'node-local');
  assert.equal(pk.mcpKind, 'node-local');
  assert.equal(pmk.mcpKind, 'http');
  assert.equal(Object.hasOwn(custom, 'mcpKind'), false);
  assert.ok(saved.items.find((entry) => entry.kind === 'agent' && entry.id === 'revisor'));

  // Target claude sin `roles` ni `skills` ni `mcps` no falla y deja lista vacía.
  const emptyClaude = await tempDir(t, 'chalc-044-emit-empty-claude-');
  await emitEvals(emptyClaude, { equipped: { targetName: 'claude' } });
  const emptySaved = JSON.parse(await readFile(join(emptyClaude, ...EQUIPPED_REL.split('/')), 'utf8'));
  assert.deepEqual(emptySaved.items, []);

  // Target distinto de claude (cursor) no registra agentes de `.claude/agents`, y tolera listas omitidas.
  const cursorDir = await tempDir(t, 'chalc-044-emit-cursor-');
  await writeFiles(cursorDir, { '.claude/agents/revisor.md': '# Revisor\n' });
  await emitEvals(cursorDir, { equipped: { targetName: 'cursor', roles: [{ id: 'revisor' }] } });
  const cursorSaved = JSON.parse(await readFile(join(cursorDir, ...EQUIPPED_REL.split('/')), 'utf8'));
  assert.deepEqual(cursorSaved.items.filter((entry) => entry.kind === 'agent'), []);
});

test('R2, R25: `resolveMcps`, `applyEquipment` (dryRun y omisiones) y `emitRepoTools` con valores por defecto', async (t) => {
  const resolved = await resolveMcps(['postgres', 'next-devtools']);
  assert.equal(resolved[0].kind, 'node-local');
  assert.equal(resolved[0].server.args[0], './.chalc/mcp/postgres/dist/index.js');
  assert.equal(resolved[0].server.env.DB_ENV_FILE, './.env.local');
  assert.equal(resolved[1].kind, 'npx');

  // dryRun: true no escribe herramientas ni equipped.json.
  const dryDir = await tempDir(t, 'chalc-044-dry-');
  await writeFiles(dryDir, { 'package.json': JSON.stringify({ name: 'dry' }) });
  const target = await loadTargetModule('claude');
  await applyEquipment(dryDir, target, {
    targetName: 'claude',
    ctx: await detectContext(dryDir),
    dryRun: true,
    skills: [],
    mcps: [],
    methods: [],
    stacks: []
  });
  assert.equal(existsSync(join(dryDir, '.chalc', 'gate.json')), false);
  assert.equal(existsSync(join(dryDir, ...EQUIPPED_REL.split('/'))), false);

  // applyEquipment con dryRun: false y campos opcionales omitidos no falla, deja skills vacías y hereda language.
  const minDir = await tempDir(t, 'chalc-044-min-');
  await writeFiles(minDir, { 'package.json': JSON.stringify({ name: 'min' }) });
  const stubTarget = { apply: async () => ({ plan: [] }) };
  await applyEquipment(minDir, stubTarget, {
    targetName: 'claude',
    ctx: await detectContext(minDir),
    emit: { language: 'en' }
  });
  assert.equal(existsSync(join(minDir, ...EQUIPPED_REL.split('/'))), true);
  const minTeam = JSON.parse(await readFile(join(minDir, '.chalc', 'team.json'), 'utf8'));
  assert.deepEqual(minTeam.roles.desarrollador.skills, []);
  const minRevisor = await readFile(join(minDir, '.chalc', 'roles', 'revisor.md'), 'utf8');
  assert.ok(minRevisor.includes('reviewer') || minRevisor.includes('You are'), 'sin specLang debe heredar language=en');

  // applyEquipment reenvía `skills` y `specLang` a `emitRepoTools` (se refleja en team.json y roles).
  const langDir = await tempDir(t, 'chalc-044-lang-');
  await writeFiles(langDir, { 'package.json': JSON.stringify({ name: 'lang' }) });
  await applyEquipment(langDir, stubTarget, {
    targetName: 'claude',
    ctx: await detectContext(langDir),
    skills: ['clean-code'],
    specLang: 'en',
    emit: { language: 'es' }
  });
  const teamCfg = JSON.parse(await readFile(join(langDir, '.chalc', 'team.json'), 'utf8'));
  assert.deepEqual(teamCfg.roles.desarrollador.skills, ['clean-code']);
  const revisorRole = await readFile(join(langDir, '.chalc', 'roles', 'revisor.md'), 'utf8');
  assert.ok(revisorRole.includes('reviewer') || revisorRole.includes('You are'), 'specLang en debe emitir roles en inglés');

  // emitRepoTools con opciones por defecto no crea workflow CI ni equipped.json y usa valores base limpios.
  const toolsDir = await tempDir(t, 'chalc-044-tools-');
  await writeFiles(toolsDir, { 'package.json': JSON.stringify({ name: 'tools' }) });
  const cfg = await emitRepoTools(toolsDir);
  assert.equal(existsSync(join(toolsDir, '.chalc', 'gate.json')), true);
  assert.equal(existsSync(join(toolsDir, '.github', 'workflows')), false);
  assert.equal(existsSync(join(toolsDir, ...EQUIPPED_REL.split('/'))), false);
  assert.equal(cfg.role || '', '');
  assert.equal(cfg.language, '');
  const defTeam = JSON.parse(await readFile(join(toolsDir, '.chalc', 'team.json'), 'utf8'));
  assert.deepEqual(defTeam.roles.desarrollador.skills, []);
  const defRevisor = await readFile(join(toolsDir, '.chalc', 'roles', 'revisor.md'), 'utf8');
  assert.ok(defRevisor.includes('revisor'), 'sin specLang ni language debe emitir roles en español');
});

test('R25: `emitIntegrity` excluye `.chalc/evals/equipped.json` y `.chalc/gate.json` del manifiesto de integridad', async (t) => {
  const root = await tempDir(t, 'chalc-044-integrity-');
  await writeFiles(root, {
    '.chalc/evals.mjs': '// herramienta\n',
    '.chalc/gate.json': '{"language":"es"}\n',
    [EQUIPPED_REL]: '{"version":1,"items":[]}\n'
  });
  await emitIntegrity(root, ['.chalc/evals.mjs', '.chalc/gate.json', EQUIPPED_REL]);
  const manifest = JSON.parse(await readFile(join(root, '.chalc', 'integrity.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.files), ['.chalc/evals.mjs']);
});

test('R25: `commandEntries` devuelve los comandos de targets conocidos y lista vacía para un target inexistente', () => {
  assert.ok(commandEntries('claude').length > 0);
  assert.deepEqual(commandEntries('target-inexistente'), []);
});
