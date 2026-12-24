// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 5 — tests Red de la cuarta revisión
// sobre seguridad y validación estricta de `evals/relevance.json` (R4g, R4h, R27).
//
// Contratos fijados por estos tests sobre `catalog/evals/evals.mjs`, `catalog/evals/lib/overrides.mjs`
// y `catalog/evals/lib/i18n.mjs`:
// - R4g, R27 (`evals/relevance.json` y `evals/` deben ser rutas regulares dentro del proyecto; `skip` en win32 por regla 7):
//   * Si `evals/relevance.json` es un enlace simbólico a un JSON fuera del proyecto:
//     - `relevance --exclude foo` (y `--include foo`) sale con código 1, imprime la clave i18n nueva
//       `MESSAGES[lang].relevanceUnsafe` y deja el archivo externo byte a byte igual.
//     - `inventory` sale con código 0, avisa con `MESSAGES[lang].relevanceUnsafe` y NO aplica las
//       decisiones del archivo externo; `inventory --json` sigue devolviendo JSON válido sin aplicar
//       esas decisiones.
//   * Si `evals/` misma es un enlace simbólico a una carpeta fuera del proyecto:
//     - Con `relevance.json` ya presente fuera: mismo comportamiento (`relevance` sale 1 con
//       `MESSAGES[lang].relevanceUnsafe` y archivo intacto; `inventory` avisa y no aplica decisiones).
//     - Sin `relevance.json` todavía fuera: `relevance --exclude foo` sale con código 1 con
//       `MESSAGES[lang].relevanceUnsafe` y NO crea ningún archivo en la carpeta externa.
// - R4h, R27 (`evals/relevance.json` inválido avisa en `inventory` y rechaza tipos inválidos):
//   * Con JSON roto en `evals/relevance.json`: `inventory` sale con código 0, muestra la clave i18n
//     nueva `MESSAGES[lang].relevanceIgnored` y lista los elementos sin aplicar overrides ni tocar el
//     archivo; `inventory --json` sale con código 0 y JSON válido sin aplicar overrides.
//   * Con `{"exclude":"mcp:mine"}` o `{"include":[1]}` (o cualquier `include`/`exclude` presente que
//     no sea una lista de textos):
//     - `relevance --include …` (y `--exclude …`) sale con código 1, imprime `MESSAGES[lang].relevanceInvalid`
//       y deja el archivo byte a byte intacto.
//     - `inventory` sale con código 0, avisa con `MESSAGES[lang].relevanceIgnored` y no aplica decisiones.
//   * Un `evals/relevance.json` válido (p. ej. `{ "include": [], "exclude": ["mcp:mine"] }` o `{}`)
//     sigue funcionando como hoy sin emitir avisos.
// - Claves i18n nuevas exigidas con paridad exacta es/en en `MESSAGES`:
//   * `MESSAGES[lang].relevanceUnsafe` (string no vacío)
//   * `MESSAGES[lang].relevanceIgnored` (string no vacío)

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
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
  test(`R4g, R27 (${lang}): evals/relevance.json enlace simbólico fuera del proyecto falla en relevance sin tocar el destino y no se aplica en inventory`, { skip: process.platform === 'win32' }, async (t) => {
    const sandbox = await tempDir(t, `chalc-044-r4g-file-${lang}-`);
    const outsideDir = join(sandbox, 'outside');
    const projDir = join(sandbox, 'proj');
    const outsideFile = join(outsideDir, 'config.json');
    const outsideBytes = Buffer.from(`${JSON.stringify({ include: [], exclude: ['skill:foo'] }, null, 2)}\n`, 'utf8');

    await mkdir(outsideDir, { recursive: true });
    await writeFile(outsideFile, outsideBytes);
    await writeFiles(projDir, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/foo/SKILL.md': '---\nname: Foo\n---\n# Foo\n'
    });
    await mkdir(join(projDir, 'evals'), { recursive: true });
    await symlink('../../outside/config.json', join(projDir, 'evals', 'relevance.json'));

    const msg = MESSAGES[lang];

    // 1) `relevance --exclude foo` y `--include foo` → código 1, mensaje i18n nuevo y archivo de fuera byte a byte igual.
    for (const flag of ['--exclude', '--include']) {
      const res = await runCli(projDir, 'relevance', flag, 'foo');
      assert.equal(res.code, 1, `relevance ${flag} foo debe fallar cuando evals/relevance.json es un enlace simbólico`);
      assert.equal(
        Buffer.compare(await readFile(outsideFile), outsideBytes),
        0,
        `el archivo externo debe quedar byte a byte igual tras relevance ${flag} foo`
      );
      assert.ok(
        typeof msg.relevanceUnsafe === 'string' && msg.relevanceUnsafe.length > 0,
        `falta la clave i18n MESSAGES.${lang}.relevanceUnsafe`
      );
      assert.equal(res.text, msg.relevanceUnsafe);
    }

    // 2) `inventory` → código 0, avisa y NO aplica las decisiones del archivo externo (`skill:foo` sigue relevante).
    const inv = await runCli(projDir, 'inventory');
    assert.equal(inv.code, 0, inv.text);
    assert.ok(inv.text.includes(msg.relevanceUnsafe), `inventory debe avisar con relevanceUnsafe:\n${inv.text}`);
    assert.ok(inv.text.includes(msg.inventoryRelevant), inv.text);
    assert.ok(inv.text.includes('foo'), inv.text);
    assert.equal(
      inv.text.includes(msg.reasons['override-exclude']),
      false,
      `inventory no debe aplicar la exclusión del archivo externo:\n${inv.text}`
    );

    // 3) `inventory --json` → código 0, JSON válido y `skill:foo` sigue `own` / `relevant: true`.
    const invJson = await runCli(projDir, 'inventory', '--json');
    assert.equal(invJson.code, 0, invJson.text);
    const foo = JSON.parse(invJson.text).items.find((item) => item.kind === 'skill' && item.id === 'foo');
    assert.ok(foo, 'skill:foo debe aparecer en inventory --json');
    assert.deepEqual([foo.origin, foo.relevant, foo.reason], ['own', true, 'own']);
    assert.equal(Buffer.compare(await readFile(outsideFile), outsideBytes), 0);
  });

  test(`R4g, R27 (${lang}): evals/ enlace simbólico fuera del proyecto falla en relevance sin escribir fuera y no se aplica en inventory`, { skip: process.platform === 'win32' }, async (t) => {
    const sandbox = await tempDir(t, `chalc-044-r4g-dir-${lang}-`);
    const msg = MESSAGES[lang];

    // Caso A: `evals/` enlaza a una carpeta externa que ya contiene `relevance.json`.
    const outsideWithFile = join(sandbox, 'outside-existing');
    const outsideRel = join(outsideWithFile, 'relevance.json');
    const outsideBytes = Buffer.from(`${JSON.stringify({ include: [], exclude: ['skill:foo'] }, null, 2)}\n`, 'utf8');
    const projA = join(sandbox, 'proj-a');

    await mkdir(outsideWithFile, { recursive: true });
    await writeFile(outsideRel, outsideBytes);
    await writeFiles(projA, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/foo/SKILL.md': '---\nname: Foo\n---\n# Foo\n'
    });
    await symlink('../outside-existing', join(projA, 'evals'));

    const resA = await runCli(projA, 'relevance', '--exclude', 'foo');
    assert.equal(resA.code, 1, 'relevance --exclude foo debe fallar cuando evals/ es un enlace fuera del proyecto');
    assert.equal(
      Buffer.compare(await readFile(outsideRel), outsideBytes),
      0,
      'outside-existing/relevance.json debe quedar byte a byte igual'
    );
    assert.ok(
      typeof msg.relevanceUnsafe === 'string' && msg.relevanceUnsafe.length > 0,
      `falta la clave i18n MESSAGES.${lang}.relevanceUnsafe`
    );
    assert.equal(resA.text, msg.relevanceUnsafe);

    const invA = await runCli(projA, 'inventory');
    assert.equal(invA.code, 0, invA.text);
    assert.ok(invA.text.includes(msg.relevanceUnsafe), `inventory debe avisar cuando evals/ es un enlace:\n${invA.text}`);
    assert.equal(invA.text.includes(msg.reasons['override-exclude']), false, invA.text);

    const invJsonA = await runCli(projA, 'inventory', '--json');
    assert.equal(invJsonA.code, 0, invJsonA.text);
    const fooA = JSON.parse(invJsonA.text).items.find((item) => item.kind === 'skill' && item.id === 'foo');
    assert.deepEqual([fooA.origin, fooA.relevant, fooA.reason], ['own', true, 'own']);

    // Caso B: `evals/` enlaza a una carpeta externa vacía (sin `relevance.json` aún) → no debe crear ningún archivo fuera.
    const outsideEmpty = join(sandbox, 'outside-empty');
    const projB = join(sandbox, 'proj-b');
    await mkdir(outsideEmpty, { recursive: true });
    await writeFiles(projB, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/foo/SKILL.md': '---\nname: Foo\n---\n# Foo\n'
    });
    await symlink('../outside-empty', join(projB, 'evals'));

    const resB = await runCli(projB, 'relevance', '--exclude', 'foo');
    assert.equal(resB.code, 1, 'relevance --exclude foo debe fallar aunque aún no exista relevance.json en la carpeta enlazada');
    assert.equal(resB.text, msg.relevanceUnsafe);
    assert.equal(
      existsSync(join(outsideEmpty, 'relevance.json')),
      false,
      'no debe crear relevance.json dentro de la carpeta externa enlazada'
    );
  });

  test(`R4h, R27 (${lang}): relevance.json roto muestra aviso i18n en inventory con código 0; un archivo válido sigue funcionando sin aviso`, async (t) => {
    const root = await tempDir(t, `chalc-044-r4h-broken-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/foo/SKILL.md': '---\nname: Foo\n---\n# Foo\n',
      '.mcp.json': JSON.stringify({ mcpServers: { mine: { command: 'node', args: ['mine.js'] } } })
    });
    const relPath = join(root, 'evals', 'relevance.json');
    const brokenBytes = Buffer.from('{ "exclude": ["mcp:mine",\r\n', 'utf8');
    await mkdir(join(root, 'evals'), { recursive: true });
    await writeFile(relPath, brokenBytes);

    const msg = MESSAGES[lang];

    // 1) JSON roto → `inventory` avisa con `MESSAGES[lang].relevanceIgnored`, sale con código 0 y deja el archivo intacto.
    const inv = await runCli(root, 'inventory');
    assert.equal(inv.code, 0, inv.text);
    assert.ok(
      typeof msg.relevanceIgnored === 'string' && msg.relevanceIgnored.length > 0,
      `falta la clave i18n MESSAGES.${lang}.relevanceIgnored`
    );
    assert.ok(inv.text.includes(msg.relevanceIgnored), `inventory debe avisar ante JSON roto:\n${inv.text}`);
    assert.ok(inv.text.includes(msg.inventoryRelevant), inv.text);
    assert.ok(inv.text.includes('foo') && inv.text.includes('mine'), inv.text);
    assert.equal(Buffer.compare(await readFile(relPath), brokenBytes), 0, 'inventory no debe modificar relevance.json');

    // `inventory --json` sigue devolviendo JSON válido sin aplicar overrides.
    const invJson = await runCli(root, 'inventory', '--json');
    assert.equal(invJson.code, 0, invJson.text);
    const byKey = Object.fromEntries(JSON.parse(invJson.text).items.map((item) => [`${item.kind}:${item.id}`, item]));
    assert.deepEqual([byKey['skill:foo'].relevant, byKey['skill:foo'].reason], [true, 'own']);
    assert.deepEqual([byKey['mcp:mine'].relevant, byKey['mcp:mine'].reason], [true, 'own']);

    // 2) Control: un archivo válido sigue funcionando como hoy, sin avisos.
    await writeFile(relPath, `${JSON.stringify({ include: [], exclude: ['mcp:mine'] }, null, 2)}\n`, 'utf8');

    const invValid = await runCli(root, 'inventory');
    assert.equal(invValid.code, 0, invValid.text);
    assert.equal(invValid.text.includes(msg.relevanceIgnored), false, `un relevance.json válido no debe avisar:\n${invValid.text}`);
    assert.equal(invValid.text.includes(msg.relevanceInvalid), false, invValid.text);
    assert.ok(invValid.text.includes(msg.reasons['override-exclude']), invValid.text);

    const invValidJson = await runCli(root, 'inventory', '--json');
    assert.equal(invValidJson.code, 0, invValidJson.text);
    const validByKey = Object.fromEntries(JSON.parse(invValidJson.text).items.map((item) => [`${item.kind}:${item.id}`, item]));
    assert.deepEqual([validByKey['skill:foo'].relevant, validByKey['skill:foo'].reason], [true, 'own']);
    assert.deepEqual([validByKey['mcp:mine'].relevant, validByKey['mcp:mine'].reason], [false, 'override-exclude']);

    const upd = await runCli(root, 'relevance', '--include', 'mine');
    assert.equal(upd.code, 0, upd.text);
    assert.equal(upd.text, msg.relevanceUpdated('include', 'mcp:mine'));
    assert.deepEqual(JSON.parse(await readFile(relPath, 'utf8')), { include: ['mcp:mine'], exclude: [] });

    // Un objeto vacío `{}` (sin claves `include`/`exclude`) también sigue siendo válido sin aviso.
    await writeFile(relPath, '{}\n', 'utf8');
    const invEmptyObj = await runCli(root, 'inventory');
    assert.equal(invEmptyObj.code, 0, invEmptyObj.text);
    assert.equal(invEmptyObj.text.includes(msg.relevanceIgnored), false, invEmptyObj.text);
  });

  test(`R4h, R27 (${lang}): relevance.json con include/exclude que no son listas de textos falla en relevance dejando el archivo intacto y avisa en inventory`, async (t) => {
    const root = await tempDir(t, `chalc-044-r4h-schema-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/foo/SKILL.md': '---\nname: Foo\n---\n# Foo\n',
      '.mcp.json': JSON.stringify({ mcpServers: { mine: { command: 'node', args: ['mine.js'] } } })
    });
    const relPath = join(root, 'evals', 'relevance.json');
    await mkdir(join(root, 'evals'), { recursive: true });
    const msg = MESSAGES[lang];

    const invalidSchemas = [
      Buffer.from('{"exclude":"mcp:mine"}\n', 'utf8'),
      Buffer.from('{"include":[1]}\n', 'utf8'),
      Buffer.from('{"include":"skill:foo"}\n', 'utf8'),
      Buffer.from('{"exclude":["mcp:mine",null]}\n', 'utf8')
    ];

    for (const rawBytes of invalidSchemas) {
      await writeFile(relPath, rawBytes);

      // 1) `relevance --include …` (y `--exclude …`) → código 1, mensaje i18n `relevanceInvalid`, archivo intacto byte a byte.
      for (const [flag, target] of [['--include', 'foo'], ['--exclude', 'mine']]) {
        const res = await runCli(root, 'relevance', flag, target);
        assert.equal(
          res.code,
          1,
          `relevance ${flag} ${target} debe salir con código 1 ante ${rawBytes.toString('utf8').trim()}`
        );
        assert.equal(
          Buffer.compare(await readFile(relPath), rawBytes),
          0,
          `evals/relevance.json debe quedar byte a byte igual tras relevance ${flag} ${target}`
        );
        assert.equal(res.text, msg.relevanceInvalid);
      }

      // 2) `inventory` → código 0, avisa con `MESSAGES[lang].relevanceIgnored` y no aplica decisiones ni modifica el archivo.
      const inv = await runCli(root, 'inventory');
      assert.equal(inv.code, 0, inv.text);
      assert.ok(
        typeof msg.relevanceIgnored === 'string' && msg.relevanceIgnored.length > 0,
        `falta la clave i18n MESSAGES.${lang}.relevanceIgnored`
      );
      assert.ok(
        inv.text.includes(msg.relevanceIgnored),
        `inventory debe avisar ante ${rawBytes.toString('utf8').trim()}:\n${inv.text}`
      );
      assert.equal(inv.text.includes(msg.reasons['override-exclude']), false, inv.text);
      assert.equal(Buffer.compare(await readFile(relPath), rawBytes), 0);

      // 3) `inventory --json` → código 0, JSON válido y ambos elementos siguen `own` / `relevant: true`.
      const invJson = await runCli(root, 'inventory', '--json');
      assert.equal(invJson.code, 0, invJson.text);
      const byKey = Object.fromEntries(JSON.parse(invJson.text).items.map((item) => [`${item.kind}:${item.id}`, item]));
      assert.deepEqual([byKey['skill:foo'].relevant, byKey['skill:foo'].reason], [true, 'own']);
      assert.deepEqual([byKey['mcp:mine'].relevant, byKey['mcp:mine'].reason], [true, 'own']);
    }
  });
}

test('R4g, R4h, R27: paridad exacta de claves es/en en MESSAGES incluyendo relevanceUnsafe y relevanceIgnored', () => {
  const keys = (obj, prefix = '') => Object.entries(obj)
    .flatMap(([key, val]) => (val && typeof val === 'object' ? keys(val, `${prefix}${key}.`) : [`${prefix}${key}`]))
    .sort();

  assert.ok(typeof MESSAGES.es.relevanceUnsafe === 'string' && MESSAGES.es.relevanceUnsafe.length > 0);
  assert.ok(typeof MESSAGES.en.relevanceUnsafe === 'string' && MESSAGES.en.relevanceUnsafe.length > 0);
  assert.ok(typeof MESSAGES.es.relevanceIgnored === 'string' && MESSAGES.es.relevanceIgnored.length > 0);
  assert.ok(typeof MESSAGES.en.relevanceIgnored === 'string' && MESSAGES.en.relevanceIgnored.length > 0);
  assert.deepEqual(keys(MESSAGES.es), keys(MESSAGES.en));
});
