// Spec 044 (evals de las personalizaciones), Bloque 2, T7 + CLI — borradores (R8) y `lint` / `new` (R7, R27).
//
// Contrato (plan.md, «Contrato del bloque 2») sobre `catalog/evals/evals.mjs` (`main`) y `lib/i18n.mjs` (`MESSAGES`):
// - `evals.mjs new <id|kind:id>`: resuelve el elemento como `relevance` (id único o `kind:id`).
//   * Relevante → escribe `evals/<id>/typical.eval.yaml` y, si es skill, `evals/<id>/trigger.eval.yaml`; ambos se
//     leen con `readEvalFile` y pasan `lintEval` sin errores; `target` = `kind:id`. Imprime
//     `MESSAGES[lang].draftWritten(rel)` por archivo escrito y `MESSAGES[lang].draftKept(rel)` por archivo que ya
//     existía (nunca se sobrescribe). Código 0.
//   * Activación (skills): ≥ 2 casos con una comprobación `skill-used` `used: true` y ≥ 2 con `used: false`; ningún
//     `prompt` del archivo contiene el id ni el nombre declarado de la skill (sin distinguir mayúsculas).
//   * No relevante → código 1, `MESSAGES[lang].draftNotRelevant(id)`, nada escrito. Desconocido → `unknownItem`.
//     Sin id → `usage`. Si `evals/` no es una carpeta segura del proyecto → código 1 y nada escrito fuera.
// - `evals.mjs lint`: lee y valida todas las evals de `listEvalFiles`.
//   * Sin errores → `MESSAGES[lang].lintOk(n)` y código 0.
//   * Con errores → una línea por error que contiene el archivo, el campo (o `línea/line N` de lectura) y
//     `MESSAGES[lang].lintCodes[code]`; código 1. Lo que viene del repo sale escapado (R27).
// - `MESSAGES.es` y `MESSAGES.en` con las mismas claves en `lintCodes` (los 17 códigos del plan).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { readEvalFile } from '../catalog/evals/lib/evalfile.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const LINT_CODES = [
  'tab-indent', 'unsupported', 'duplicate-key', 'forbidden-key', 'too-deep', 'bad-indent', 'bad-quote', 'invalid-json',
  'too-large', 'unsafe', 'unknown-field', 'missing-field', 'invalid-value', 'unknown-check-kind', 'duplicate-check-id',
  'invalid-regex', 'path-outside'
];

async function run(root, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, write: (line) => lines.push(line), launch: async () => null });
  return { code, text: lines.join('\n') };
}

async function project(t, language) {
  const root = await tempDir(t, `chalc-044-draft-${language}-`);
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language }),
    '.claude/skills/release-notes/SKILL.md':
      '---\nname: Release Notes\ndescription: Genera las notas de la versión (release-notes) desde backlog.json. Usa Release Notes al cerrar una versión.\n---\n# Release Notes\n',
    '.claude/skills/otra/SKILL.md': '---\nname: Otra\ndescription: Otra skill\n---\n# Otra\n',
    '.claude/agents/auditor-pagos.md': '---\nname: auditor-pagos\ndescription: Revisa cambios de código\n---\nRevisa.\n',
    'evals/relevance.json': JSON.stringify({ include: [], exclude: ['skill:otra'] })
  });
  return root;
}

const allPrompts = (value) => value.cases.map((c) => c.prompt);
const skillUsed = (c) => c.checks.find((k) => k.kind === 'skill-used');

for (const lang of ['es', 'en']) {
  test(`R8 (${lang}): \`new\` de una skill escribe petición típica y activación válidas, sin nombrar la skill`, async (t) => {
    const root = await project(t, lang);
    const msg = MESSAGES[lang];
    const out = await run(root, 'new', 'release-notes');
    assert.equal(out.code, 0, out.text);
    const typicalRel = 'evals/release-notes/typical.eval.yaml';
    const triggerRel = 'evals/release-notes/trigger.eval.yaml';
    assert.ok(out.text.includes(msg.draftWritten(typicalRel)), out.text);
    assert.ok(out.text.includes(msg.draftWritten(triggerRel)), out.text);

    for (const rel of [typicalRel, triggerRel]) {
      const read = await readEvalFile(root, rel);
      assert.equal(read.ok, true, `${rel}: ${JSON.stringify(read)}`);
      assert.deepEqual(lintEval(read.value, rel), [], rel);
      assert.equal(read.value.target, 'skill:release-notes');
    }
    const trigger = (await readEvalFile(root, triggerRel)).value;
    assert.ok(trigger.cases.filter((c) => skillUsed(c)?.used === true).length >= 2, 'faltan peticiones que deben activarla');
    assert.ok(trigger.cases.filter((c) => skillUsed(c)?.used === false).length >= 2, 'faltan peticiones cercanas que no');
    for (const prompt of allPrompts(trigger)) {
      const lower = prompt.toLowerCase();
      assert.ok(!lower.includes('release-notes') && !lower.includes('release notes'), `nombra la skill: ${prompt}`);
    }
  });

  test(`R8 (${lang}): \`new\` no sobrescribe un borrador existente y avisa que lo conservó`, async (t) => {
    const root = await project(t, lang);
    const msg = MESSAGES[lang];
    await writeFiles(root, { 'evals/release-notes/typical.eval.yaml': 'name: mio\n' });
    const out = await run(root, 'new', 'skill:release-notes');
    assert.equal(out.code, 0, out.text);
    assert.ok(out.text.includes(msg.draftKept('evals/release-notes/typical.eval.yaml')), out.text);
    assert.ok(out.text.includes(msg.draftWritten('evals/release-notes/trigger.eval.yaml')), out.text);
    assert.equal(await readFile(join(root, 'evals/release-notes/typical.eval.yaml'), 'utf8'), 'name: mio\n');
  });

  test(`R8 (${lang}): \`new\` de un agente escribe solo la petición típica; no relevante, desconocido o sin id → 1 sin escribir`, async (t) => {
    const root = await project(t, lang);
    const msg = MESSAGES[lang];
    const agent = await run(root, 'new', 'agent:auditor-pagos');
    assert.equal(agent.code, 0, agent.text);
    assert.deepEqual(await readdir(join(root, 'evals/auditor-pagos')), ['typical.eval.yaml']);
    const typical = await readEvalFile(root, 'evals/auditor-pagos/typical.eval.yaml');
    assert.equal(typical.value.target, 'agent:auditor-pagos');
    assert.deepEqual(lintEval(typical.value, 'evals/auditor-pagos/typical.eval.yaml'), []);

    const excluded = await run(root, 'new', 'otra');
    assert.equal(excluded.code, 1);
    assert.ok(excluded.text.includes(msg.draftNotRelevant('skill:otra')), excluded.text);
    assert.equal(existsSync(join(root, 'evals/otra')), false);

    const unknown = await run(root, 'new', 'no-existe');
    assert.equal(unknown.code, 1);
    assert.ok(unknown.text.includes(msg.unknownItem('no-existe')), unknown.text);
    const bare = await run(root, 'new');
    assert.equal(bare.code, 1);
    assert.ok(bare.text.includes(msg.usage), bare.text);
  });

  test(`R7, R27 (${lang}): \`lint\` informa cada error con archivo, campo y motivo traducido, escapando lo del repo`, async (t) => {
    const root = await project(t, lang);
    const msg = MESSAGES[lang];
    assert.deepEqual(Object.keys(msg.lintCodes).sort(), [...LINT_CODES].sort());
    assert.deepEqual(Object.keys(MESSAGES.es.lintCodes).sort(), Object.keys(MESSAGES.en.lintCodes).sort());

    const none = await run(root, 'lint');
    assert.equal(none.code, 0, none.text);
    assert.ok(none.text.includes(msg.lintOk(0)), none.text);

    assert.equal((await run(root, 'new', 'release-notes')).code, 0);
    const ok = await run(root, 'lint');
    assert.equal(ok.code, 0, ok.text);
    assert.ok(ok.text.includes(msg.lintOk(2)), ok.text);

    await writeFiles(root, {
      'evals/release-notes/mala.eval.yaml': 'name: a\nname: b\n',
      'evals/release-notes/campos.eval.json': JSON.stringify({
        name: 'c', type: 'regression', target: 'release-notes',
        setup: { files: { '../\u001b[31mfuera': 'x' } },
        cases: [{ name: 'a', prompt: 'p', checks: [{ id: 'x', kind: 'output-magic' }] }]
      })
    });
    const bad = await run(root, 'lint');
    assert.equal(bad.code, 1, bad.text);
    assert.equal(bad.text.includes('\u001b'), false, 'un control del repo llegó sin escapar a la terminal');
    const lines = bad.text.split('\n');
    const has = (file, where, code) => lines.some((l) => l.includes(file) && l.includes(where) && l.includes(msg.lintCodes[code]));
    assert.ok(has('evals/release-notes/mala.eval.yaml', '2', 'duplicate-key'), bad.text);
    assert.ok(has('evals/release-notes/campos.eval.json', 'cases[0].checks[0].kind', 'unknown-check-kind'), bad.text);
    assert.ok(has('evals/release-notes/campos.eval.json', 'setup.files.', 'path-outside'), bad.text);
  });
}

test('R8: si `evals/` es un enlace que sale del proyecto, `new` no escribe fuera y sale con 1', NO_WIN, async (t) => {
  const root = await project(t, 'es');
  const outside = await tempDir(t, 'chalc-044-draft-out-');
  await writeFile(join(outside, 'marca'), 'x');
  const { rm } = await import('node:fs/promises');
  await rm(join(root, 'evals'), { recursive: true, force: true });
  await symlink(outside, join(root, 'evals'));
  const out = await run(root, 'new', 'release-notes');
  assert.equal(out.code, 1, out.text);
  assert.deepEqual(await readdir(outside), ['marca']);
});
