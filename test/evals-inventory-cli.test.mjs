// Spec 044 (evals de las personalizaciones), Bloque 1, T4 — CLI `inventory` y `relevance` (R1, R5, R27).
//
// Contrato fijado por estos tests sobre `catalog/evals/evals.mjs` (`main`) y `catalog/evals/lib/i18n.mjs` (`MESSAGES`):
// - `evals.mjs inventory`:
//   * Proyecto sin personalizaciones → código 0 y `MESSAGES[lang].inventoryEmpty`.
//   * Con personalizaciones → imprime primero la sección `MESSAGES[lang].inventoryRelevant` y después
//     `MESSAGES[lang].inventoryGeneric`.
//   * Para cada relevante: indica si tiene evals (`evals/<id>/*.eval.yaml` o `*.eval.json`) con
//     `MESSAGES[lang].evalsCount(n)` y, si hay corridas en `.chalc/evals-out/runs/*.json` con
//     `{ target: { id }, finishedAt, passRate }` (`passRate` en [0, 1]), la más reciente por `finishedAt`
//     con `MESSAGES[lang].lastRun(Math.round(passRate * 100))`; si no tiene evals, muestra `MESSAGES[lang].noEvals`.
//   * Para cada no relevante (genérico / excluido): incluye su línea de motivo tomada de `MESSAGES[lang].reasons[reason]`.
// - `evals.mjs inventory --json`:
//   * Código 0 y salida JSON parseable `{ items: [...] }` donde cada item trae `kind`, `id`, `name`, `description`,
//     `path`, `assistants`, `origin`, `relevant`, `reason`, `evals` (rutas relativas con `/` ordenadas) y
//     `lastRun` (`{ finishedAt, passRate }` o `null`).
// - `evals.mjs relevance --include <id>` / `--exclude <id>`:
//   * Crea `evals/` si no existe y escribe `evals/relevance.json` con `{ include: string[], exclude: string[] }`.
//   * Sin duplicados; incluir quita de `exclude` y excluir quita de `include`.
//   * Imprime `MESSAGES[lang].relevanceUpdated('include'|'exclude', id)` y sale con 0.
//   * Si `<id>` no está en el inventario → código 1, imprime `MESSAGES[lang].unknownItem(id)` y no modifica el archivo.
//   * Si faltan flags o `<id>` → código 1 e imprime `MESSAGES[lang].usage`.
// - Claves nuevas requeridas en `MESSAGES.es` y `MESSAGES.en` (con paridad exacta):
//   `inventoryEmpty`, `inventoryRelevant`, `inventoryGeneric`, `noEvals`, `evalsCount`, `lastRun`,
//   `unknownItem`, `relevanceUpdated`, y `reasons` con las 9 claves de `relevance.mjs`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { START, END, MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const REASON_KEYS = [
  'catalog-generic',
  'catalog-modified',
  'instructions-managed',
  'instructions-own',
  'managed-command',
  'mcp-node-local',
  'override-exclude',
  'override-include',
  'own'
];

const NEXT_MCP = { command: 'npx', args: ['-y', 'next-devtools-mcp@0.4.0'] };
const NEXT_MCP_DIGEST = digestOf('{"args":["-y","next-devtools-mcp@0.4.0"],"command":"npx"}');

async function run(root, ...args) {
  const lines = [];
  const code = await main({
    argv: ['node', 'evals.mjs', ...args],
    cwd: root,
    write: (line) => lines.push(line),
    launch: async () => null
  });
  return { code, text: lines.join('\n') };
}

// Proyecto equipado con:
// - relevantes: `mi-skill` (con 2 evals y 2 corridas) y `otra-skill` (sin evals)
// - genéricos: MCP `next-devtools` (en equipped.json con huella intacta), `CLAUDE.md` (solo bloque chalc)
//   y comando `chalc-live` (con MANAGED_MARK).
async function sampleProject(t, language = 'es') {
  const root = await tempDir(t, `chalc-044-cli-${language}-`);
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language }),
    '.chalc/evals/equipped.json': JSON.stringify({
      version: 1,
      items: [
        { kind: 'mcp', id: 'next-devtools', path: '.mcp.json', digest: NEXT_MCP_DIGEST, mcpKind: 'npx' }
      ]
    }),
    '.claude/skills/mi-skill/SKILL.md': '---\nname: Mi Skill\ndescription: Skill propia con evals\n---\n# Mi Skill\n',
    '.claude/skills/otra-skill/SKILL.md': '---\nname: Otra Skill\ndescription: Skill propia sin evals\n---\n# Otra\n',
    '.mcp.json': JSON.stringify({ mcpServers: { 'next-devtools': NEXT_MCP } }),
    'CLAUDE.md': `${START}\n## Chalc\n${END}\n`,
    '.cursor/commands/chalc-live.md': `<!-- ${MANAGED_MARK}: auto -->\nLevanta el tablero.\n`,
    'evals/mi-skill/basico.eval.yaml': 'name: basico\ntarget: mi-skill\n',
    'evals/mi-skill/extra.eval.json': JSON.stringify({ name: 'extra', target: 'mi-skill' }),
    '.chalc/evals-out/runs/run-old.json': JSON.stringify({
      target: { id: 'mi-skill' },
      finishedAt: '2026-12-17T10:00:00.000Z',
      passRate: 0.25
    }),
    '.chalc/evals-out/runs/run-new.json': JSON.stringify({
      target: { id: 'mi-skill' },
      finishedAt: '2026-12-18T12:00:00.000Z',
      passRate: 0.8
    })
  });
  return root;
}

for (const lang of ['es', 'en']) {
  test(`R1, R5, R27 (${lang}): \`inventory\` muestra primero relevantes (con evals/última corrida o sin evals) y luego genéricos con motivo`, async (t) => {
    const root = await sampleProject(t, lang);
    const msg = MESSAGES[lang];
    const out = await run(root, 'inventory');

    assert.equal(out.code, 0, out.text);
    assert.ok(msg.inventoryRelevant, `falta MESSAGES.${lang}.inventoryRelevant`);
    assert.ok(msg.inventoryGeneric, `falta MESSAGES.${lang}.inventoryGeneric`);
    assert.ok(msg.noEvals, `falta MESSAGES.${lang}.noEvals`);
    assert.equal(typeof msg.evalsCount, 'function', `falta MESSAGES.${lang}.evalsCount`);
    assert.equal(typeof msg.lastRun, 'function', `falta MESSAGES.${lang}.lastRun`);

    const idxRel = out.text.indexOf(msg.inventoryRelevant);
    const idxGen = out.text.indexOf(msg.inventoryGeneric);
    assert.ok(idxRel >= 0, `debe mostrar encabezado de relevantes:\n${out.text}`);
    assert.ok(idxGen > idxRel, `relevantes deben aparecer antes que genéricos:\n${out.text}`);
    assert.ok(out.text.indexOf('mi-skill') < idxGen, 'mi-skill debe estar en relevantes');
    assert.ok(out.text.indexOf('otra-skill') < idxGen, 'otra-skill debe estar en relevantes');
    assert.ok(out.text.indexOf('next-devtools') > idxGen, 'next-devtools debe estar en genéricos');

    // Relevante con 2 evals y última corrida del 80 % (y no la vieja del 25 %).
    assert.ok(out.text.includes(msg.evalsCount(2)), out.text);
    assert.ok(out.text.includes(msg.lastRun(80)), out.text);
    assert.equal(out.text.includes(msg.lastRun(25)), false, 'solo debe mostrar la última corrida');

    // Relevante sin evals.
    assert.ok(out.text.includes(msg.noEvals), out.text);

    // Genéricos con su línea de motivo en el idioma del proyecto.
    assert.ok(msg.reasons && msg.reasons['catalog-generic'], `falta MESSAGES.${lang}.reasons['catalog-generic']`);
    assert.ok(out.text.includes(msg.reasons['catalog-generic']), out.text);
    assert.ok(out.text.includes(msg.reasons['instructions-managed']), out.text);
    assert.ok(out.text.includes(msg.reasons['managed-command']), out.text);
  });

  test(`R1, R27 (${lang}): \`inventory\` en un proyecto sin personalizaciones informa que está vacío`, async (t) => {
    const root = await tempDir(t, `chalc-044-empty-${lang}-`);
    await writeFiles(root, { '.chalc/gate.json': JSON.stringify({ language: lang }) });
    const out = await run(root, 'inventory');

    assert.equal(out.code, 0);
    assert.ok(MESSAGES[lang].inventoryEmpty, `falta MESSAGES.${lang}.inventoryEmpty`);
    assert.equal(out.text, MESSAGES[lang].inventoryEmpty);
  });

  test(`R5, R27 (${lang}): \`relevance --include/--exclude\` escribe \`evals/relevance.json\` sin duplicar y rechaza ids desconocidos`, async (t) => {
    const root = await tempDir(t, `chalc-044-relcli-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.chalc/evals/equipped.json': JSON.stringify({
        version: 1,
        items: [{ kind: 'mcp', id: 'next-devtools', path: '.mcp.json', digest: NEXT_MCP_DIGEST, mcpKind: 'npx' }]
      }),
      '.claude/skills/mi-skill/SKILL.md': '---\nname: Mi Skill\n---\n',
      '.mcp.json': JSON.stringify({ mcpServers: { 'next-devtools': NEXT_MCP } })
    });
    const relPath = join(root, 'evals', 'relevance.json');
    const readRel = async () => JSON.parse(await readFile(relPath, 'utf8'));
    const msg = MESSAGES[lang];

    // Id desconocido: código 1, mensaje y no crea el archivo.
    const bad = await run(root, 'relevance', '--include', 'no-existe');
    assert.equal(bad.code, 1);
    assert.equal(typeof msg.unknownItem, 'function', `falta MESSAGES.${lang}.unknownItem`);
    assert.equal(bad.text, msg.unknownItem('no-existe'));
    assert.equal(existsSync(relPath), false, 'un id desconocido no debe crear evals/relevance.json');

    // Faltan argumentos: código 1 y uso.
    for (const args of [['relevance'], ['relevance', '--include'], ['relevance', '--exclude']]) {
      const missing = await run(root, ...args);
      assert.deepEqual([missing.code, missing.text], [1, msg.usage], args.join(' '));
    }

    // Incluir crea la carpeta evals/ y escribe relevance.json (R4e: guarda siempre `tipo:id`).
    const inc1 = await run(root, 'relevance', '--include', 'next-devtools');
    assert.equal(inc1.code, 0, inc1.text);
    assert.equal(typeof msg.relevanceUpdated, 'function', `falta MESSAGES.${lang}.relevanceUpdated`);
    assert.equal(inc1.text, msg.relevanceUpdated('include', 'mcp:next-devtools'));
    assert.deepEqual(await readRel(), { include: ['mcp:next-devtools'], exclude: [] });

    // Repetir --include no duplica.
    assert.equal((await run(root, 'relevance', '--include', 'next-devtools')).code, 0);
    assert.deepEqual(await readRel(), { include: ['mcp:next-devtools'], exclude: [] });

    // Excluir el mismo id lo quita de include y lo pasa a exclude.
    const exc1 = await run(root, 'relevance', '--exclude', 'next-devtools');
    assert.equal(exc1.code, 0, exc1.text);
    assert.equal(exc1.text, msg.relevanceUpdated('exclude', 'mcp:next-devtools'));
    assert.deepEqual(await readRel(), { include: [], exclude: ['mcp:next-devtools'] });

    // Volver a incluir lo quita de exclude y lo devuelve a include; excluir otro conserva ambos.
    assert.equal((await run(root, 'relevance', '--include', 'next-devtools')).code, 0);
    assert.equal((await run(root, 'relevance', '--exclude', 'mi-skill')).code, 0);
    assert.deepEqual(await readRel(), { include: ['mcp:next-devtools'], exclude: ['skill:mi-skill'] });

    // El inventario refleja inmediatamente los overrides guardados.
    const inv = await run(root, 'inventory', '--json');
    assert.equal(inv.code, 0, inv.text);
    const byId = Object.fromEntries(JSON.parse(inv.text).items.map((item) => [item.id, item]));
    assert.deepEqual([byId['next-devtools'].relevant, byId['next-devtools'].reason], [true, 'override-include']);
    assert.deepEqual([byId['mi-skill'].relevant, byId['mi-skill'].reason], [false, 'override-exclude']);
  });
}

test('R1, R5: `inventory --json` imprime JSON parseable con los items clasificados, sus evals y su última corrida', async (t) => {
  const root = await sampleProject(t, 'es');
  const out = await run(root, 'inventory', '--json');

  assert.equal(out.code, 0, out.text);
  const parsed = JSON.parse(out.text);
  assert.ok(parsed && Array.isArray(parsed.items), 'el JSON debe traer `{ items: [...] }`');

  const byId = Object.fromEntries(parsed.items.map((item) => [item.id, item]));
  assert.deepEqual(byId['mi-skill'].evals, ['evals/mi-skill/basico.eval.yaml', 'evals/mi-skill/extra.eval.json']);
  assert.deepEqual(byId['mi-skill'].lastRun, { finishedAt: '2026-12-18T12:00:00.000Z', passRate: 0.8 });
  assert.equal(byId['mi-skill'].relevant, true);
  assert.equal(byId['mi-skill'].origin, 'own');

  assert.deepEqual(byId['otra-skill'].evals, []);
  assert.equal(byId['otra-skill'].lastRun, null);
  assert.equal(byId['otra-skill'].relevant, true);

  assert.equal(byId['next-devtools'].origin, 'catalog-generic');
  assert.equal(byId['next-devtools'].relevant, false);
  assert.equal(byId['next-devtools'].reason, 'catalog-generic');
});

test('R27: paridad exacta de claves es/en en `MESSAGES`, incluyendo todas las claves del inventario y relevancia', () => {
  const keys = (obj, prefix = '') => Object.entries(obj)
    .flatMap(([key, val]) => (val && typeof val === 'object' ? keys(val, `${prefix}${key}.`) : [`${prefix}${key}`]))
    .sort();

  assert.deepEqual(keys(MESSAGES.es), keys(MESSAGES.en));

  const required = [
    'inventoryEmpty',
    'inventoryRelevant',
    'inventoryGeneric',
    'noEvals',
    'evalsCount',
    'lastRun',
    'unknownItem',
    'relevanceUpdated',
    ...REASON_KEYS.map((key) => `reasons.${key}`)
  ];
  const esKeys = new Set(keys(MESSAGES.es));
  for (const key of required) {
    assert.ok(esKeys.has(key), `falta la clave requerida en MESSAGES: ${key}`);
  }
});
