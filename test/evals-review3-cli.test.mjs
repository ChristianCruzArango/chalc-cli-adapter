// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 4 — tests Red de la tercera revisión
// sobre guardado calificado `tipo:id` y protección ante `evals/relevance.json` corrupto (R4e, R4f, R27).
//
// Contratos fijados por estos tests sobre `catalog/evals/evals.mjs`, `catalog/evals/lib/relevance.mjs`
// y `catalog/evals/lib/i18n.mjs`:
// - R4e (guardar siempre como `tipo:id` manteniendo compatibilidad al leer):
//   * `relevance --exclude release-notes` (cuando `release-notes` es un elemento único de tipo `skill`)
//     guarda `'skill:release-notes'` en `evals/relevance.json` e imprime
//     `MESSAGES[lang].relevanceUpdated('exclude', 'skill:release-notes')`.
//   * Si después se añade en `.mcp.json` un servidor MCP propio `release-notes`, `inventory --json`
//     lo clasifica como relevante (`origin: 'own'`, `relevant: true`, `reason: 'own'`), mientras la
//     skill sigue excluida (`relevant: false`, `reason: 'override-exclude'`).
//   * Un `evals/relevance.json` antiguo con id a secas (`"release-notes"`) sigue aplicándose al leer
//     (`inventory`), y al actualizar ese elemento vía CLI se elimina el id a secas y se reescribe como
//     `'skill:release-notes'`.
// - R4f, R27 (`evals/relevance.json` inválido no se sobrescribe):
//   * Si `evals/relevance.json` existe con JSON roto o forma inválida (`[]`, `null`), `relevance --include x`
//     (y `--exclude x`) sale con código 1, imprime la clave i18n nueva `MESSAGES[lang].relevanceInvalid`
//     (string no vacío, con paridad exacta es/en) y deja el archivo byte a byte igual.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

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

for (const lang of ['es', 'en']) {
  test(`R4e (${lang}): relevance --exclude guarda tipo:id para elemento único, un MCP homónimo posterior sale own y un relevance.json antiguo se lee y reescribe como tipo:id`, async (t) => {
    // 1) Elemento único `skill:release-notes` → `relevance --exclude release-notes` guarda `skill:release-notes`.
    const root = await tempDir(t, `chalc-044-rev3-r4e-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/release-notes/SKILL.md': '---\nname: Release Notes\ndescription: Genera notas de versión\n---\n# Notas\n'
    });
    const relPath = join(root, 'evals', 'relevance.json');
    const msg = MESSAGES[lang];

    const exc = await runCli(root, 'relevance', '--exclude', 'release-notes');
    assert.equal(exc.code, 0, exc.text);
    assert.deepEqual(
      JSON.parse(await readFile(relPath, 'utf8')),
      { include: [], exclude: ['skill:release-notes'] },
      'debe guardar la clave calificada skill:release-notes, no el id a secas'
    );
    assert.equal(exc.text, msg.relevanceUpdated('exclude', 'skill:release-notes'));

    // 2) Después se añade un MCP propio `release-notes` en `.mcp.json` → sale relevante (`own`).
    await writeFiles(root, {
      '.mcp.json': JSON.stringify({
        mcpServers: { 'release-notes': { command: 'node', args: ['release-notes-mcp.js'] } }
      }, null, 2)
    });

    const inv = await runCli(root, 'inventory', '--json');
    assert.equal(inv.code, 0, inv.text);
    const byKey = Object.fromEntries(JSON.parse(inv.text).items.map((item) => [`${item.kind}:${item.id}`, item]));
    assert.deepEqual(
      [byKey['skill:release-notes'].relevant, byKey['skill:release-notes'].reason],
      [false, 'override-exclude']
    );
    assert.deepEqual(
      [byKey['mcp:release-notes'].origin, byKey['mcp:release-notes'].relevant, byKey['mcp:release-notes'].reason],
      ['own', true, 'own'],
      'el MCP nuevo release-notes no debe heredar la exclusión de la skill homónima'
    );

    // 3) Compatibilidad: un `evals/relevance.json` antiguo con id a secas sigue aplicándose al leer
    //    y al actualizar ese elemento vía CLI se reescribe como `tipo:id`.
    const legacyRoot = await tempDir(t, `chalc-044-rev3-r4e-legacy-${lang}-`);
    await writeFiles(legacyRoot, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/release-notes/SKILL.md': '---\nname: Release Notes\n---\n# Notas\n',
      'evals/relevance.json': JSON.stringify({ include: [], exclude: ['release-notes'] }, null, 2)
    });
    const legacyRelPath = join(legacyRoot, 'evals', 'relevance.json');

    const beforeUpdate = await runCli(legacyRoot, 'inventory', '--json');
    assert.equal(beforeUpdate.code, 0, beforeUpdate.text);
    const legacyItem = JSON.parse(beforeUpdate.text).items.find((item) => item.kind === 'skill' && item.id === 'release-notes');
    assert.deepEqual(
      [legacyItem.relevant, legacyItem.reason],
      [false, 'override-exclude'],
      'un relevance.json antiguo con id a secas debe seguir funcionando al leerlo'
    );

    // Actualizar con `--exclude release-notes` reescribe la entrada antigua a `skill:release-notes`.
    const rewriteSame = await runCli(legacyRoot, 'relevance', '--exclude', 'release-notes');
    assert.equal(rewriteSame.code, 0, rewriteSame.text);
    assert.deepEqual(
      JSON.parse(await readFile(legacyRelPath, 'utf8')),
      { include: [], exclude: ['skill:release-notes'] },
      'al actualizar debe reemplazar el id a secas antiguo por skill:release-notes'
    );

    // Restaurar archivo antiguo y actualizar con `--include release-notes` también limpia el id a secas y escribe `skill:release-notes`.
    await writeFiles(legacyRoot, {
      'evals/relevance.json': JSON.stringify({ include: [], exclude: ['release-notes'] }, null, 2)
    });
    const rewriteFlip = await runCli(legacyRoot, 'relevance', '--include', 'release-notes');
    assert.equal(rewriteFlip.code, 0, rewriteFlip.text);
    assert.equal(rewriteFlip.text, msg.relevanceUpdated('include', 'skill:release-notes'));
    assert.deepEqual(
      JSON.parse(await readFile(legacyRelPath, 'utf8')),
      { include: ['skill:release-notes'], exclude: [] }
    );
  });

  test(`R4f, R27 (${lang}): relevance con evals/relevance.json roto sale con código 1, avisa en ${lang} y deja el archivo byte a byte igual`, async (t) => {
    const root = await tempDir(t, `chalc-044-rev3-r4f-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/x/SKILL.md': '---\nname: Skill X\n---\n# X\n'
    });
    const relPath = join(root, 'evals', 'relevance.json');
    const msg = MESSAGES[lang];

    const brokenPayloads = [
      Buffer.from('{ "include": ["x",\r\n  // JSON roto a propósito\r\n', 'utf8'),
      Buffer.from('[]\n', 'utf8'),
      Buffer.from('null\r\n', 'utf8')
    ];

    for (const rawBytes of brokenPayloads) {
      await writeFiles(root, { 'evals/relevance.json': '' });
      await writeFile(relPath, rawBytes);

      for (const flag of ['--include', '--exclude']) {
        const res = await runCli(root, 'relevance', flag, 'x');
        assert.equal(res.code, 1, `relevance ${flag} x debe salir con código 1 ante relevance.json inválido`);
        const afterBytes = await readFile(relPath);
        assert.equal(
          Buffer.compare(afterBytes, rawBytes),
          0,
          `evals/relevance.json debe quedar byte a byte igual tras relevance ${flag} x`
        );
        assert.ok(
          typeof msg.relevanceInvalid === 'string' && msg.relevanceInvalid.length > 0,
          `falta la clave i18n MESSAGES.${lang}.relevanceInvalid`
        );
        assert.equal(res.text, msg.relevanceInvalid);
      }
    }
  });
}

test('R4f, R27: paridad exacta de claves es/en en MESSAGES incluyendo relevanceInvalid', () => {
  const keys = (obj, prefix = '') => Object.entries(obj)
    .flatMap(([key, val]) => (val && typeof val === 'object' ? keys(val, `${prefix}${key}.`) : [`${prefix}${key}`]))
    .sort();

  assert.ok(typeof MESSAGES.es.relevanceInvalid === 'string' && MESSAGES.es.relevanceInvalid.length > 0);
  assert.ok(typeof MESSAGES.en.relevanceInvalid === 'string' && MESSAGES.en.relevanceInvalid.length > 0);
  assert.deepEqual(keys(MESSAGES.es), keys(MESSAGES.en));
});
