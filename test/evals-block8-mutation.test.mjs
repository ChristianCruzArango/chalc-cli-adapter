// Spec 044, T21–T22. Equipamiento sin invocar asistentes ni ejecutar las evals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, readdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { equipCreatedProject } from '../lib/commands/equip.mjs';
import { emitEvals } from '../lib/evalsemit.mjs';
import { t } from '../lib/i18n.mjs';
import { writeEvalsCommand } from '../lib/targetkit/evalscommand.mjs';
import { readEquipped } from '../catalog/evals/lib/equipped.mjs';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';

for (const [lang, description, proposal, wait] of [
  ['es', /description: .*personalizaciones/, /lista numerada.*solo para las relevantes/, /Espera a que el usuario elija/],
  ['en', /description: .*customizations/, /numbered list.*relevant items only/, /Wait for the user to choose/]
]) {
  test(`R26, R27: la skill de Claude exige invocación manual y elección antes de escribir (${lang})`, async (tc) => {
    const root = await tempDir(tc);
    const path = await writeEvalsCommand(root, 'claude', lang);
    assert.equal(path, join(root, '.claude', 'skills', 'chalc-evals', 'SKILL.md'));
    const text = await readFile(path, 'utf8');
    assert.match(text, description);
    assert.match(text, /^disable-model-invocation: true$/m);
    assert.match(text, /--yes[^\n]*\n\n1\. /);
    const choice = text.split('\n').find((line) => line.startsWith('2. '));
    assert.match(choice, proposal);
    assert.match(choice, wait);
    assert.ok(text.indexOf(choice) < text.indexOf('node .chalc/evals.mjs new'));
  });
}

test('R25: init cuenta elementos relevantes con evals por tipo y registra el comando emitido', async (tc) => {
  const root = await tempDir(tc);
  await writeFiles(root, {
    'package.json': '{"name":"demo","scripts":{"test":"node --version"}}',
    '.claude/skills/notes/SKILL.md': '# Notes',
    '.claude/commands/notes.md': '# Notes',
    '.claude/commands/other.md': '# Other',
    'evals/relevance.json': '{"exclude":["command:notes"]}',
    'evals/skill.notes/typical.eval.yaml': 'name: A',
    'evals/skill.notes/trigger.eval.json': '{}',
    'evals/command.notes/other.eval.yaml': 'name: B'
  });
  const logs = [];
  const log = console.log;
  console.log = (...args) => logs.push(args.join(' '));
  try { await equipCreatedProject(root, { targetName: 'claude', specLang: 'en' }); }
  finally { console.log = log; }
  const summary = t('evalsInventorySummary', 2, 1);
  assert.match(summary, /2.*1/);
  assert.equal(logs.filter((line) => line.includes(summary)).length, 1, logs.join('\n'));
  const cmd = (await readEquipped(root)).items.find((item) => item.kind === 'command' && item.id === 'chalc-evals');
  assert.equal(cmd.path, '.claude/skills/chalc-evals/SKILL.md');
  assert.equal(cmd.digest, digestOf(await readFile(join(root, ...cmd.path.split('/')), 'utf8')));
});

for (const [specLang, title] of [['es-MX', 'Evals del proyecto'], ['English', 'Project evals']]) {
  test(`R25, R27: evals/README.md usa el idioma del proyecto (${specLang}) y queda editable`, async (tc) => {
    const root = await tempDir(tc);
    const { written } = await emitEvals(root, { equipped: { targetName: 'cursor', specLang } });
    const file = join(root, 'evals', 'README.md');
    const text = await readFile(file, 'utf8');
    assert.ok(text.startsWith('# ' + title));
    for (const step of ['inventory', 'new', 'lint', 'run']) assert.ok(text.includes('node .chalc/evals.mjs ' + step));
    assert.ok(!written.includes('evals/README.md'));
  });
}

test('R25: ni siquiera un enlace interno en evals/ permite escribir el README', async (tc) => {
  const root = await tempDir(tc);
  const dest = join(root, 'dest');
  await mkdir(dest);
  await symlink(dest, join(root, 'evals'), 'junction');
  await emitEvals(root, { equipped: { targetName: 'claude' } });
  assert.deepEqual(await readdir(dest), []);
});

test('R25: equipar conserva un README enlazado y no modifica su destino', { skip: process.platform === 'win32' }, async (tc) => {
  const root = await tempDir(tc);
  const outside = await tempDir(tc);
  await writeFiles(outside, { 'notes.md': 'Original' });
  await mkdir(join(root, 'evals'));
  const link = join(root, 'evals', 'README.md');
  await symlink(join(outside, 'notes.md'), link);
  await emitEvals(root, { equipped: { targetName: 'claude' } });
  assert.ok((await lstat(link)).isSymbolicLink());
  assert.equal(await readFile(join(outside, 'notes.md'), 'utf8'), 'Original');
});
