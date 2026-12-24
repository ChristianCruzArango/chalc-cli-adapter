// Spec 044, T37–T39. Órdenes declaradas por el usuario o derivadas del disco, nunca de la respuesta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, symlink } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { client } from './helpers/evals-client.mjs';
import { cli, fake, file, folder, item, order, path, post, project, value } from './helpers/evals-real.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { acceptProposal, parseAuthorReply, proposeEvals } from '../catalog/evals/lib/author.mjs';
import { readEvalFile, parseYamlSubset } from '../catalog/evals/lib/evalfile.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';
import { serializeEval } from '../catalog/evals/lib/draft.mjs';
import { evalsStateOf } from '../catalog/live/lib/evalsstate.mjs';
import { LABELS } from '../catalog/live/lib/page.mjs';

const allowed = { ...value, allow: [order] };
const c = { name: 'revisa', prompt: 'Revisa el informe', expected: 'Medición', expectations: ['Mide'], files: {} };

test('R39: tabla de gramática cerrada, sufijo opcional y lista YAML vacía', () => {
  const valid = ['python', 'python -I', 'python3', 'python3 -I', 'node', 'sh', 'bash'].map(i => i + ' ' + path);
  for (const allow of [[], valid, valid.map(s => s + ' *'), Array(10).fill(order)]) {
    const doc = { ...value, trials: 1, timeout: 30, allow };
    assert.deepEqual(lintEval(doc, file), []);
    assert.deepEqual(parseYamlSubset(serializeEval(doc), file).value.allow, allow);
  }
  for (const allow of [null, order, {}, [1], Array(11).fill(order)]) assert.ok(lintEval({ ...value, allow }, file).length);
  for (const cmd of ['perl ' + path, 'node -I ' + path, 'python3 -c ' + path, 'python3 /' + path,
    'sh C:/' + path, 'bash ../' + path, 'bash ' + path + '/../x', 'bash ' + path + ' --arg',
    'python3 .agents/skills/otra/scripts/medir.py', 'node ' + path + '**', order + '\n', order + '\r',
    ...[...";&|<>$`()*?"].map(s => 'node ' + path + s + 'boom')]) {
    assert.ok(lintEval({ ...value, allow: [cmd] }, file).some(e => e.field === 'allow[0]'), cmd);
  }
});

test('R39: lint y ambas aprobaciones exigen un archivo regular de la skill incluso con enlaces internos al proyecto', async t => {
  const root = await project(t, allowed);
  const other = await tempDir(t);
  await writeFiles(other, { 'x.py': '' });
  await writeFiles(root, { 'otra/x.py': '', '.agents/skills/otra/scripts/medir.py': '' });
  await symlink(other, join(root, folder, 'fuera'), 'junction');
  await symlink(join(root, 'otra'), join(root, folder, 'vecina'), 'junction');
  assert.equal((await cli(root, null, 'lint')).code, 0);
  for (const rel of ['scripts', 'no.py', 'fuera/x.py', 'vecina/x.py']) {
    const allow = ['python3 ' + posix.join(folder, rel) + ' *'];
    await writeFiles(root, { [file]: JSON.stringify({ ...value, allow }) });
    for (const args of [['lint'], ['run', file]]) {
      const result = await cli(root, null, ...args);
      assert.equal(result.code, 1, rel);
      assert.match(result.text, /allow\[0\]/);
    }
    assert.equal((await post(root)).body.error, 'invalid-eval');
    assert.equal((await post(root, 'run', { file, confirm: true })).body.error, 'invalid-eval');
  }
});

test('R39: la IA no puede otorgar permisos ni sustituir un script de la skill por un ejemplo', async t => {
  for (const data of [{ cases: [c], allow: [order] }, { cases: [{ ...c, allow: [] }] }]) {
    assert.deepEqual(parseAuthorReply(JSON.stringify(data), item), { ok: false, reason: 'command-not-allowed' });
  }
  const root = await project(t, { ...allowed, setup: { files: { [path]: 'nuevo' } } });
  assert.equal((await cli(root, null, 'lint')).code, 1);
  const assistant = await fake(t);
  assert.equal((await cli(root, assistant, 'run', file, '--yes')).code, 1);
  assert.equal(assistant.calls.length, 0);
});

test('R39: author y accept deducen solo scripts documentados, incluso con dos ubicaciones de la misma skill', async t => {
  const root = await project(t);
  const scripts = posix.join(folder, 'scripts');
  await writeFiles(root, {
    [posix.join(folder, 'SKILL.md')]: order + '\nUsa scripts/a.js, scripts/b.mjs, scripts/c.sh y scripts/sin.py.bak',
    [posix.join(scripts, 'a.js')]: '', [posix.join(scripts, 'b.mjs')]: '', [posix.join(scripts, 'c.sh')]: '',
    [posix.join(scripts, 'sin.py')]: '', [posix.join(scripts, 'oculto.py')]: '', [posix.join(scripts, 'sin.py.bak')]: '',
    '.claude/skills/README.md': ''
  });
  await symlink(join(root, folder), join(root, '.claude', 'skills', item.id), 'junction');
  const assistant = await fake(t);
  assistant.parse = () => ({ output: JSON.stringify({ cases: [c] }) });
  const proposal = await proposeEvals({ root, item, assistant, yes: true });
  assert.equal(proposal.ok, true);
  assert.ok(proposal.allow?.includes(order));
  const accepted = await acceptProposal({ root, item, n: proposal.n });
  assert.equal(accepted.ok, true);
  const doc = await readEvalFile(root, accepted.written[0]);
  assert.deepEqual(doc.value.allow?.sort(), [order, 'node ' + posix.join(scripts, 'a.js') + ' *',
    'node ' + posix.join(scripts, 'b.mjs') + ' *', 'bash ' + posix.join(scripts, 'c.sh') + ' *'].sort());
  assert.equal((await cli(root, null, 'lint')).code, 0);
  assistant.parse = () => ({ output: JSON.stringify({ cases: [{ ...c, files: { [path]: 'sustituto' } }] }) });
  assert.equal((await proposeEvals({ root, item, assistant, yes: true })).ok, false);
});

test('R39: la matriz y las aprobaciones avisan qué órdenes se permiten o no se admiten', async t => {
  for (const target of ['claude', 'codex', 'cursor', 'copilot', 'antigravity']) {
    const adapter = assistantFor(target);
    const supported = target === 'claude';
    assert.equal(adapter.supportsAllow, supported);
    const args = adapter.command({ prompt: 'p', allow: [order, 'node ' + path] }).args;
    assert.equal(args.includes('--allowedTools'), supported);
    for (const cmd of [order, 'node ' + path]) assert.equal(args.includes('Bash(' + cmd + ')'), supported);
    for (const lang of ['es', 'en']) {
      const root = await project(t, allowed, lang, target);
      const res = await cli(root, null, 'run', file);
      assert.equal(res.code, 0, res.text);
      const plan = await post(root);
      assert.equal(plan.status, 200);
      const ui = client(lang, { evals: await evalsStateOf(root) }, () => ({ data: plan.body }));
      await ui.click(LABELS[lang].evals.run);
      for (const text of [res.text, ui.text()]) {
        assert.ok(text.includes(order), text);
        assert.match(text, supported ? (lang === 'es' ? /La IA podrá ejecutar/ : /AI can run/)
          : (lang === 'es' ? /no (admite|soporta)/i : /does not support/i));
      }
    }
  }
});

test('R39: solo el intento con la skill recibe permisos, nunca los jueces ni la base', async t => {
  const root = await project(t, allowed);
  const assistant = await fake(t);
  const out = await cli(root, assistant, 'run', file, '--yes');
  assert.equal(out.code, 0, out.text);
  assert.equal(assistant.calls.length, 6);
  assert.ok(assistant.calls[0].includes('Bash(' + order + ')'));
  for (const args of assistant.calls.slice(1)) assert.ok(!args.includes('--allowedTools'));
  assert.equal(await readFile(join(root, path), 'utf8'), '# medir');
});

test('R39: author conserva python sin -I y sh si la skill los especifica, y no acepta permisos alterados', async t => {
  const root = await project(t);
  const shell = posix.join(folder, 'scripts', 'informe.sh');
  await writeFiles(root, {
    [posix.join(folder, 'SKILL.md')]: 'python ' + path + ' A B\nsh scripts/informe.sh',
    [shell]: '# prueba'
  });
  const assistant = await fake(t);
  assistant.parse = () => ({ output: JSON.stringify({ cases: [c] }) });
  const { n, allow } = await proposeEvals({ root, item, assistant, yes: true });
  assert.deepEqual(allow, ['python ' + path + ' *', 'sh ' + shell + ' *']);
  const proposal = posix.join('.chalc', 'evals-out', 'proposals', 'skill.' + item.id, n + '.json');
  await writeFiles(root, { [proposal]: JSON.stringify({ item, cases: [c], allow: [order] }) });
  assert.equal((await acceptProposal({ root, item, n })).ok, false);
});
