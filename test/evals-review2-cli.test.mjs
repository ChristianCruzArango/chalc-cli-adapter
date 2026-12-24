// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 3 — tests Red de la segunda revisión
// sobre determinismo de orden, precedencia/limpieza de decisiones y atribución por tipo en CLI (R2h, R4c, R4d, R2f, R27).
//
// Contratos fijados por estos tests sobre `catalog/evals/evals.mjs`, `catalog/evals/lib/relevance.mjs`
// y `catalog/evals/lib/i18n.mjs`:
// - R2h (orden independiente del sistema de archivos):
//   * `catalog/evals/evals.mjs` exporta `latestRunsById(root, { readdir } = {})` para permitir probar
//     desempates con entradas de directorio devueltas en cualquier orden (también en macOS/APFS).
//   * Ante dos corridas del mismo elemento con idéntica `finishedAt`, gana la de nombre de archivo
//     lexicográficamente menor (desempate determinista por nombre), sin depender del orden en que se
//     crearon los archivos ni del orden que devuelva `readdir`.
//   * `inventory(root)` y `treeDigest(dir)` devuelven resultados idénticos aunque los archivos se creen
//     en orden inverso.
// - R4c (última decisión y precedencia `kind:id` sobre `id` a secas):
//   * Con un elemento único `skill:solo`:
//     1. `relevance --include solo` guarda `{ include: ['skill:solo'], exclude: [] }` (R4e: siempre tipo:id).
//     2. `relevance --exclude skill:solo` elimina la entrada previa contradictoria (`'solo'` de `include`),
//        deja la skill excluida (`relevant: false`, `reason: 'override-exclude'`) y `evals/relevance.json`
//        sin contradicciones para ese elemento.
//     3. `relevance --include solo` vuelve a incluirla (`relevant: true`, `reason: 'override-include'`)
//        eliminando `'skill:solo'` de `exclude`, sin contradicciones.
//   * En `classify`, si un archivo escrito a mano tiene `kind:id` e `id` a secas en listas opuestas,
//     `kind:id` gana siempre sobre `id` a secas (tanto en `exclude` como en `include`).
// - R4d (evals y corridas por tipo cuando varios tipos comparten `id`):
//   * Con `skill:postgres` y `mcp:postgres` (id compartido `'postgres'`):
//     - `evals/skill.postgres/a.eval.json` se atribuye SOLO a `skill:postgres` (nunca a `mcp:postgres`).
//     - `evals/postgres/*.eval.json` (sin tipo) NO se atribuye a ninguno (ambiguo).
//     - Una corrida `{ target: { id: 'postgres' }, finishedAt, passRate }` sin `kind` NO se atribuye a ninguno.
//     - Una corrida `{ target: { kind: 'mcp', id: 'postgres' }, finishedAt, passRate }` se atribuye SOLO a `mcp:postgres`.
//   * Con un elemento de id único (`skill:unica`), siguen funcionando `evals/unica/*.eval.yaml` y las
//     corridas sin `kind` (`{ target: { id: 'unica' } }`).
// - R2f, R27 (i18n de `managed-hook`):
//   * `MESSAGES.es.reasons['managed-hook']` y `MESSAGES.en.reasons['managed-hook']` existen con paridad
//     exacta de claves es/en y `inventory` imprime ese texto para un hook gestionado por chalc.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { treeDigest } from '../catalog/evals/lib/digest.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import * as evalsCli from '../catalog/evals/evals.mjs';

const { main } = evalsCli;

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

async function writeInOrder(root, entries) {
  for (const [rel, content] of entries) {
    const full = join(root, ...rel.split('/'));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content, 'utf8');
  }
}

test('R2h: `latestRunsById` desempata misma fecha por nombre de archivo menor aunque los archivos se creen o listen en orden inverso; `inventory` y `treeDigest` son independientes del orden', async (t) => {
  const root = await tempDir(t, 'chalc-044-rev2-order-runs-');
  const sameDate = '2026-12-18T12:00:00.000Z';

  // Crear los archivos en orden INVERSO al alfabético: primero `z-run.json`, después `a-run.json`.
  await writeInOrder(root, [
    ['.chalc/gate.json', JSON.stringify({ language: 'es' })],
    ['.claude/skills/mi-skill/SKILL.md', '---\nname: Mi Skill\n---\n# Skill\n'],
    ['.chalc/evals-out/runs/z-run.json', JSON.stringify({ target: { id: 'mi-skill' }, finishedAt: sameDate, passRate: 0.2 })],
    ['.chalc/evals-out/runs/a-run.json', JSON.stringify({ target: { id: 'mi-skill' }, finishedAt: sameDate, passRate: 0.9 })]
  ]);

  // 1) Vía CLI en disco: debe ganar `a-run.json` (passRate 0.9), nunca `z-run.json` (0.2).
  const cliOut = await runCli(root, 'inventory', '--json');
  assert.equal(cliOut.code, 0, cliOut.text);
  const skillItem = JSON.parse(cliOut.text).items.find((entry) => entry.kind === 'skill' && entry.id === 'mi-skill');
  assert.deepEqual(skillItem.lastRun, { finishedAt: sameDate, passRate: 0.9 });

  // 2) Simulación directa de un sistema de archivos (p. ej. ext4/tmpfs) que devuelve `readdir` en orden inverso:
  //    `latestRunsById` debe exportar soporte de `readdir` inyectable y seguir eligiendo `a-run.json`.
  assert.equal(typeof evalsCli.latestRunsById, 'function', 'evals.mjs debe exportar latestRunsById');
  const fromReverse = await evalsCli.latestRunsById(root, { readdir: async () => ['z-run.json', 'a-run.json'] });
  const fromForward = await evalsCli.latestRunsById(root, { readdir: async () => ['a-run.json', 'z-run.json'] });
  assert.equal(fromReverse.get('mi-skill')?.passRate, 0.9, 'con readdir en orden inverso debe ganar el nombre menor (a-run.json)');
  assert.equal(fromForward.get('mi-skill')?.passRate, 0.9);
  assert.deepEqual(fromReverse.get('mi-skill'), fromForward.get('mi-skill'));

  // 3) Inventario y huellas `treeDigest` idénticos aunque los archivos se creen en orden inverso.
  const filesForward = [
    ['.claude/skills/alfa/SKILL.md', '---\nname: Alfa\n---\n# Alfa\n'],
    ['.claude/skills/alfa/refs/a.md', 'uno\n'],
    ['.claude/skills/alfa/refs/z.md', 'dos\n'],
    ['.claude/skills/zeta/SKILL.md', '---\nname: Zeta\n---\n# Zeta\n'],
    ['.claude/agents/a-rol.md', '# A\n'],
    ['.claude/agents/z-rol.md', '# Z\n'],
    ['.cursor/commands/a-cmd.md', '# A\n'],
    ['.cursor/commands/z-cmd.md', '# Z\n']
  ];
  const dirA = await tempDir(t, 'chalc-044-rev2-ord-fwd-');
  const dirB = await tempDir(t, 'chalc-044-rev2-ord-rev-');
  await writeInOrder(dirA, filesForward);
  await writeInOrder(dirB, [...filesForward].reverse());

  assert.deepEqual(await inventory(dirA), await inventory(dirB), 'inventory debe ser idéntico sin importar el orden de creación');
  assert.equal(
    await treeDigest(join(dirA, '.claude', 'skills', 'alfa')),
    await treeDigest(join(dirB, '.claude', 'skills', 'alfa')),
    'treeDigest debe ser idéntico sin importar el orden de creación'
  );
});

for (const lang of ['es', 'en']) {
  test(`R4c (${lang}): \`relevance\` aplica la última decisión entre id a secas y \`kind:id\` sin contradicciones y mantiene compatibilidad con id a secas`, async (t) => {
    const root = await tempDir(t, `chalc-044-rev2-r4c-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/solo/SKILL.md': '---\nname: Solo\n---\n# Skill única\n'
    });
    const relPath = join(root, 'evals', 'relevance.json');
    const readRel = async () => JSON.parse(await readFile(relPath, 'utf8'));
    const soloState = async () => {
      const inv = await runCli(root, 'inventory', '--json');
      assert.equal(inv.code, 0, inv.text);
      return JSON.parse(inv.text).items.find((entry) => entry.kind === 'skill' && entry.id === 'solo');
    };

    // 1) Compatibilidad: con id único y sin entradas previas, `--include solo` guarda el id a secas.
    const step1 = await runCli(root, 'relevance', '--include', 'solo');
    assert.equal(step1.code, 0, step1.text);
    assert.deepEqual(await readRel(), { include: ['skill:solo'], exclude: [] });
    let state = await soloState();
    assert.deepEqual([state.relevant, state.reason], [true, 'override-include']);

    // 2) Luego `--exclude skill:solo` → la skill queda excluida y el archivo no deja `'solo'` en `include`.
    const step2 = await runCli(root, 'relevance', '--exclude', 'skill:solo');
    assert.equal(step2.code, 0, step2.text);
    const afterExclude = await readRel();
    assert.equal(afterExclude.include.includes('solo'), false, `no debe quedar 'solo' en include: ${JSON.stringify(afterExclude)}`);
    assert.equal(afterExclude.include.includes('skill:solo'), false, `no debe quedar 'skill:solo' en include: ${JSON.stringify(afterExclude)}`);
    assert.ok(afterExclude.exclude.includes('skill:solo'), `exclude debe incluir 'skill:solo': ${JSON.stringify(afterExclude)}`);
    state = await soloState();
    assert.deepEqual([state.relevant, state.reason], [false, 'override-exclude']);

    // 3) Después `--include solo` → vuelve a incluida y el archivo no deja `'skill:solo'` en `exclude`.
    const step3 = await runCli(root, 'relevance', '--include', 'solo');
    assert.equal(step3.code, 0, step3.text);
    const afterReinclude = await readRel();
    assert.equal(afterReinclude.exclude.includes('solo'), false, `no debe quedar 'solo' en exclude: ${JSON.stringify(afterReinclude)}`);
    assert.equal(afterReinclude.exclude.includes('skill:solo'), false, `no debe quedar 'skill:solo' en exclude: ${JSON.stringify(afterReinclude)}`);
    assert.ok(afterReinclude.include.includes('skill:solo'), `include debe incluir 'skill:solo': ${JSON.stringify(afterReinclude)}`);
    state = await soloState();
    assert.deepEqual([state.relevant, state.reason], [true, 'override-include']);
  });
}

test('R4c: en un `evals/relevance.json` escrito a mano con entradas opuestas, `kind:id` prevalece sobre `id` a secas', async () => {
  const items = [
    { kind: 'skill', id: 'compartido', name: 'compartido', description: '', path: '.claude/skills/compartido/SKILL.md', assistants: ['claude'] },
    { kind: 'mcp', id: 'compartido', name: 'compartido', description: '', path: '.mcp.json', assistants: ['claude'] }
  ];
  const byKey = (list) => Object.fromEntries(list.map((entry) => [`${entry.kind}:${entry.id}`, entry]));

  // `include: ['compartido']` + `exclude: ['skill:compartido']` → skill excluida, MCP incluido.
  const case1 = byKey(await classify(items, {
    equipped: null,
    overrides: { include: ['compartido'], exclude: ['skill:compartido'] }
  }));
  assert.deepEqual([case1['skill:compartido'].relevant, case1['skill:compartido'].reason], [false, 'override-exclude']);
  assert.deepEqual([case1['mcp:compartido'].relevant, case1['mcp:compartido'].reason], [true, 'override-include']);

  // `include: ['mcp:compartido']` + `exclude: ['compartido']` → MCP incluido, skill excluida.
  const case2 = byKey(await classify(items, {
    equipped: null,
    overrides: { include: ['mcp:compartido'], exclude: ['compartido'] }
  }));
  assert.deepEqual([case2['mcp:compartido'].relevant, case2['mcp:compartido'].reason], [true, 'override-include']);
  assert.deepEqual([case2['skill:compartido'].relevant, case2['skill:compartido'].reason], [false, 'override-exclude']);
});

test('R4d: con id compartido (`skill:postgres` + `mcp:postgres`), evals y corridas se atribuyen por tipo (`evals/<tipo>.<id>/` y `target.kind`); con id único sigue igual', async (t) => {
  const root = await tempDir(t, 'chalc-044-rev2-r4d-');
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    // Dos tipos que comparten id: `skill:postgres` y `mcp:postgres`.
    '.claude/skills/postgres/SKILL.md': '---\nname: Postgres Skill\n---\n# Skill postgres\n',
    '.mcp.json': JSON.stringify({ mcpServers: { postgres: { command: 'node', args: ['pg.js'] } } }),
    // Un elemento con id único: `skill:unica`.
    '.claude/skills/unica/SKILL.md': '---\nname: Unica\n---\n# Unica\n',
    // Eval tipada para la skill `postgres` → cuenta SOLO para `skill:postgres`.
    'evals/skill.postgres/a.eval.json': JSON.stringify({ name: 'a', target: 'skill:postgres' }),
    // Eval sin tipo `evals/postgres/` → ambigua, NO debe atribuirse ni a la skill ni al MCP.
    'evals/postgres/ambigua.eval.json': JSON.stringify({ name: 'ambigua', target: 'postgres' }),
    // Eval con id único → sigue funcionando como `evals/<id>/`.
    'evals/unica/caso.eval.yaml': 'name: caso\ntarget: unica\n',
    // Corrida sin `kind` para id compartido → ambigua, NO se atribuye a ninguno (aunque sea más reciente).
    '.chalc/evals-out/runs/01-pg-sin-kind.json': JSON.stringify({
      target: { id: 'postgres' },
      finishedAt: '2026-12-19T12:00:00.000Z',
      passRate: 0.99
    }),
    // Corrida con `kind: 'mcp'` → se atribuye SOLO a `mcp:postgres`.
    '.chalc/evals-out/runs/02-pg-mcp.json': JSON.stringify({
      target: { kind: 'mcp', id: 'postgres' },
      finishedAt: '2026-12-18T12:00:00.000Z',
      passRate: 0.65
    }),
    // Corrida sin `kind` para id único → sigue atribuyéndose a `skill:unica`.
    '.chalc/evals-out/runs/03-unica.json': JSON.stringify({
      target: { id: 'unica' },
      finishedAt: '2026-12-18T10:00:00.000Z',
      passRate: 0.85
    })
  });

  const out = await runCli(root, 'inventory', '--json');
  assert.equal(out.code, 0, out.text);
  const byKey = Object.fromEntries(JSON.parse(out.text).items.map((entry) => [`${entry.kind}:${entry.id}`, entry]));

  // `skill:postgres`: solo recibe `evals/skill.postgres/a.eval.json`; no recibe `evals/postgres/...` ni la corrida sin kind.
  assert.deepEqual(byKey['skill:postgres'].evals, ['evals/skill.postgres/a.eval.json']);
  assert.equal(byKey['skill:postgres'].lastRun, null, 'una corrida sin kind no debe atribuirse a skill:postgres cuando el id es compartido');

  // `mcp:postgres`: no recibe ni `evals/skill.postgres/...` ni `evals/postgres/...`; recibe solo la corrida con kind: 'mcp'.
  assert.deepEqual(byKey['mcp:postgres'].evals, []);
  assert.deepEqual(byKey['mcp:postgres'].lastRun, { finishedAt: '2026-12-18T12:00:00.000Z', passRate: 0.65 });

  // `skill:unica` (id único): `evals/unica/...` y corrida sin kind siguen igual.
  assert.deepEqual(byKey['skill:unica'].evals, ['evals/unica/caso.eval.yaml']);
  assert.deepEqual(byKey['skill:unica'].lastRun, { finishedAt: '2026-12-18T10:00:00.000Z', passRate: 0.85 });

  // Caso adicional: si NO existe ninguna corrida con kind para `postgres` (solo la corrida sin kind),
  // ambos `skill:postgres` y `mcp:postgres` quedan con `lastRun: null`.
  const noKindDir = await tempDir(t, 'chalc-044-rev2-r4d-nokind-');
  await writeFiles(noKindDir, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/postgres/SKILL.md': '# PG\n',
    '.mcp.json': JSON.stringify({ mcpServers: { postgres: { command: 'node', args: ['pg.js'] } } }),
    '.chalc/evals-out/runs/only-untyped.json': JSON.stringify({
      target: { id: 'postgres' },
      finishedAt: '2026-12-18T12:00:00.000Z',
      passRate: 0.5
    })
  });
  const noKindOut = await runCli(noKindDir, 'inventory', '--json');
  assert.equal(noKindOut.code, 0, noKindOut.text);
  const noKindByKey = Object.fromEntries(JSON.parse(noKindOut.text).items.map((entry) => [`${entry.kind}:${entry.id}`, entry]));
  assert.equal(noKindByKey['skill:postgres'].lastRun, null);
  assert.equal(noKindByKey['mcp:postgres'].lastRun, null);
});

for (const lang of ['es', 'en']) {
  test(`R2f, R27 (${lang}): \`inventory\` muestra \`MESSAGES.${lang}.reasons['managed-hook']\` para un hook gestionado por chalc y mantiene paridad es/en`, async (t) => {
    const root = await tempDir(t, `chalc-044-rev2-hook-i18n-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/settings.local.json': JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: 'Bash|Read|Grep|Glob|NotebookRead', hooks: [{ type: 'command', command: 'node .chalc/gate/guard.mjs' }] }
          ]
        }
      })
    });

    const reasonText = MESSAGES[lang].reasons['managed-hook'];
    assert.ok(typeof reasonText === 'string' && reasonText.length > 0, `falta MESSAGES.${lang}.reasons['managed-hook']`);
    assert.deepEqual(Object.keys(MESSAGES.es.reasons).sort(), Object.keys(MESSAGES.en.reasons).sort());

    const out = await runCli(root, 'inventory');
    assert.equal(out.code, 0, out.text);
    assert.ok(out.text.includes(MESSAGES[lang].inventoryGeneric), out.text);
    assert.ok(out.text.includes(reasonText), `debe mostrar el motivo managed-hook (${reasonText}) en:\n${out.text}`);
  });
}
