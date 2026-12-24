// Spec 044 T31, R26–R28. El flujo del comando y el de los dos README se pueden seguir en el mismo orden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { EVALS_COMMAND, evalsCommandFile, renderEvalsCommand, writeEvalsCommand } from '../lib/targetkit/evalscommand.mjs';

test('R26–R28: revisión del usuario entre cada plan y su ejecución', async t => {
  assert.equal(EVALS_COMMAND, 'chalc-evals');
  const commands = [];
  for (const lang of ['es', 'en']) {
    const root = await tempDir(t);
    const file = await writeEvalsCommand(root, 'claude', lang);
    assert.equal(file, join(root, '.claude', 'skills', 'chalc-evals', 'SKILL.md'));
    assert.ok(evalsCommandFile('codex').includes(EVALS_COMMAND));
    const command = await readFile(file, 'utf8');
    assert.equal(command, renderEvalsCommand('claude', lang).content);
    assert.match(command, /disable-model-invocation: true/);
    assert.match(command, lang === 'es' ? /description: .*personalizaciones/ : /description: .*customizations/);
    const steps = command.split('\n').filter(s => /^\d+\. /.test(s));
    assert.deepEqual(steps.map(s => Number(s.split('.')[0])), [1,2,3,4,5,6,7,8,9]);   // R48: conjuntos de datos e importación.
    assert.ok(command.split('\n').filter(s => s.includes('--force')).every(s => /nunca pases|never pass/i.test(s)) && command.includes('--force'));
    assert.ok(command.split('\n').filter(s => s.includes('--yes')).every(s => /nunca|never/i.test(s)));
    for (const term of ['--yes','session prepare','session score','setup.commands','node .chalc/evals.mjs new','lint','chalc-live']) assert.ok(command.includes(term), term);
    const readme = await readFile(new URL(lang === 'es' ? '../README.es.md' : '../README.md', import.meta.url), 'utf8');
    const section = readme.split(lang === 'es' ? '### Evals de las personalizaciones' : '### Evals for project customizations')[1].split('\n### ')[0];
    commands.push(section.split('\n').filter(s => s.startsWith('node .chalc/evals.mjs ')));
    for (const term of [' split ', ' candidate ', ' check-refs ', ' import-sessions ']) assert.ok(section.includes(term) && command.includes(term), term);
    for (const text of [section, command]) {
      let cursor = -1;
      for (const step of [' inventory',' author ', ' accept ', ' lint', ' run ', lang === 'es' ? 'diagnóstico' : 'diagnosis',' improve ', '--ai', '--candidate', ' apply ', ' queries ', ' optimize ', '--queries']) {
        cursor = text.indexOf(step, cursor + 1);
        assert.notEqual(cursor, -1, step);
      }
    }
  }
  assert.deepEqual(commands[0], commands[1]);
});
