// Spec 044, revisión final — R12 en el modo sesión y tope de tiempo de las regex (R7).
// Un repo clonado controla sus `.eval`: `session prepare` no ejecuta `setup.commands` y `session score` no
// ejecuta checks `command` sin `--yes`; sin él, listan los comandos y no hacen nada más.
// Una regex del `.eval` con retroceso catastrófico no cuelga la corrida: vence y queda como env-error.
// Nunca se lanza un modelo. El comando del `.eval` es un script node en un archivo temporal (regla Windows 3).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const NOW = () => new Date('2026-12-22T12:00:00.000Z');
const EVAL = 'evals/release-notes/typical.eval.json';
// Deja una marca con el nombre recibido junto al propio script: así se sabe si el comando corrió.
const MARK = "require('node:fs').writeFileSync(require('node:path').join(__dirname, 'marca-' + process.argv[2]), 'x');\n";

async function project(t, lang) {
  const root = await tempDir(t, 'chalc-044-sess-');
  const tools = await tempDir(t, 'chalc-044-sess-tools-');
  const script = join(tools, 'mark.cjs');
  await writeFile(script, MARK);
  const prepareCmd = `node "${script}" prepare`;
  const scoreCmd = `node "${script}" score`;
  const value = {
    name: 'notas', type: 'capability', target: 'skill:release-notes', trials: 1, timeout: 30,
    setup: { files: { 'backlog.json': '{}' }, commands: [prepareCmd] },
    cases: [{ name: 'tipica', prompt: 'Prepara las notas', checks: [{ id: 'cmd', kind: 'command', run: scoreCmd, exit: 0 }] }]
  };
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'desconocido' }),
    '.chalc/gate.json': JSON.stringify({ language: lang }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: notas\n---\nx',
    [EVAL]: JSON.stringify(value)
  });
  const lines = [];
  const run = (...args) => main({ argv: ['node', 'evals.mjs', ...args], cwd: root, write: (l) => lines.push(l), now: NOW, launch: async () => null });
  return { root, tools, run, lines, prepareCmd, scoreCmd };
}

for (const lang of ['es', 'en']) {
  test(`R12 (${lang}): session prepare sin --yes lista los setup.commands y no ejecuta ni prepara nada`, async (t) => {
    const { tools, run, lines, prepareCmd } = await project(t, lang);
    const out = await tempDir(t, 'chalc-044-sess-out-');
    assert.equal(await run('session', 'prepare', EVAL, '--out', out), 0, lines.join('\n'));
    const text = lines.join('\n');
    assert.ok(text.includes(MESSAGES[lang].sessionNeedsYes), text);
    assert.ok(text.includes(prepareCmd), 'muestra el comando que se ejecutaría');
    assert.equal(existsSync(join(tools, 'marca-prepare')), false, 'el comando no corrió');
    assert.deepEqual(await readdir(out), [], 'no se preparó ningún caso');
  });

  test(`R12 (${lang}): session prepare con --yes ejecuta los setup.commands y prepara el caso`, async (t) => {
    const { tools, run, lines } = await project(t, lang);
    const out = await tempDir(t, 'chalc-044-sess-out-');
    assert.equal(await run('session', 'prepare', EVAL, '--out', out, '--yes'), 0, lines.join('\n'));
    assert.equal(existsSync(join(tools, 'marca-prepare')), true);
    assert.equal(existsSync(join(out, 'tipica', 'TASK.md')), true);
  });

  test(`R12 (${lang}): session score sin --yes lista los checks command, no los ejecuta y no guarda corrida`, async (t) => {
    const { root, tools, run, lines, scoreCmd } = await project(t, lang);
    const out = await tempDir(t, 'chalc-044-sess-out-');
    assert.equal(await run('session', 'prepare', EVAL, '--out', out, '--yes'), 0, lines.join('\n'));
    lines.length = 0;
    assert.equal(await run('session', 'score', EVAL, '--dir', out), 0, lines.join('\n'));
    const text = lines.join('\n');
    assert.ok(text.includes(MESSAGES[lang].sessionNeedsYes), text);
    assert.ok(text.includes(scoreCmd), 'muestra el check que se ejecutaría');
    assert.equal(existsSync(join(tools, 'marca-score')), false, 'el check no corrió');
    assert.equal(existsSync(join(root, '.chalc', 'evals-out', 'runs')), false, 'no se guardó corrida');
  });

  test(`R12 (${lang}): session score con --yes ejecuta los checks command y guarda la corrida`, async (t) => {
    const { root, tools, run, lines } = await project(t, lang);
    const out = await tempDir(t, 'chalc-044-sess-out-');
    assert.equal(await run('session', 'prepare', EVAL, '--out', out, '--yes'), 0, lines.join('\n'));
    assert.equal(await run('session', 'score', EVAL, '--dir', out, '--yes'), 0, lines.join('\n'));
    assert.equal(existsSync(join(tools, 'marca-score')), true);
    assert.equal((await readdir(join(root, '.chalc', 'evals-out', 'runs'))).length, 1);
  });
}

test('R7: una regex con retroceso catastrófico vence con env-error y no cuelga la corrida (file-matches y output-matches)', { timeout: 30000 }, async (t) => {
  const dir = await tempDir(t, 'chalc-044-redos-');
  const evil = `${'a'.repeat(40)}!`;
  await writeFile(join(dir, 'input.txt'), evil);
  const started = Date.now();
  const results = await runCaseChecks({
    dir,
    trajectory: { output: evil },
    checks: [
      { id: 'f', kind: 'file-matches', path: 'input.txt', pattern: '^(a+)+$' },
      { id: 'o', kind: 'output-matches', pattern: '^(a+)+$' }
    ]
  });
  assert.ok(Date.now() - started < 20000, 'las regex vencen en un plazo acotado');
  const byId = Object.fromEntries(results.map((r) => [r.id, r.status]));
  assert.deepEqual(byId, { f: 'env-error', o: 'env-error' });
});

test('R7: una regex normal sigue pasando y fallando como antes', async (t) => {
  const dir = await tempDir(t, 'chalc-044-regex-ok-');
  await writeFile(join(dir, 'input.txt'), '- PM-101\n');
  const results = await runCaseChecks({
    dir,
    trajectory: { output: 'listo: PM-101' },
    checks: [
      { id: 'si', kind: 'file-matches', path: 'input.txt', pattern: '^- PM-\\d+', flags: 'm' },
      { id: 'no', kind: 'output-matches', pattern: 'PM-999' }
    ]
  });
  const byId = Object.fromEntries(results.map((r) => [r.id, r.status]));
  assert.deepEqual(byId, { si: 'pass', no: 'fail' });
});
