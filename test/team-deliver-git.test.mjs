// Entregar cuando git falla (spec 034, R9): un `git status` o un `git diff` que no se pudo correr no es «árbol
// limpio» ni «sin cambios». Si no se pudo comprobar, no se entrega, y se dice que fue git.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { commitAll, git, gitRepo, passGate, specFiles, team, writeFiles } from './helpers/teamrepo.mjs';
import { appendEvent, readLedger } from '../catalog/team/lib/ledger.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';

const A = 'specs/027-checkout';
const ROLES = [{ id: 'revisor', order: 10, cadence: 'task', required: true }];

async function ready(t) {
  const base = await tempDir(t, 'chalc-034-git-');
  const root = await gitRepo(base, { '.chalc/gate.json': JSON.stringify({ language: 'es', spec: { dir: 'specs' }, flow: { roles: ROLES } }), '.gitignore': '.chalc/team/\n.chalc/evidence/\n', ...specFiles('027-checkout', { touches: ['src/**'] }) });
  await team(root, 'open', '--feature', 'pagos', A);
  await team(root, 'waves', '--feature', 'pagos');
  assert.equal((await team(root, 'start', '--spec', A)).code, 0);
  const wt = join(base, 'repo.chalc-wt', '027-checkout');
  await writeFiles(wt, { 'src/a.ts': 'export {};\n' });
  commitAll(wt, 'código');
  await passGate(wt, A);
  return { root, wt, deliver: () => team(wt, 'deliver', '--spec', A) };
}
const delivered = async (root) => (await readLedger(root)).filter((event) => event.type === 'delivered').length;

test('R9: si `git status` falla, no se entrega: no haber podido mirar no es tener el árbol limpio', async (t) => {
  const { root, wt, deliver } = await ready(t);
  // Un índice ilegible: git sigue sabiendo en qué rama está, pero no puede decir qué hay sin commitear.
  await writeFile(resolve(wt, git(wt, 'rev-parse', '--git-path', 'index').out), 'esto no es un índice de git');
  const out = await deliver();
  assert.deepEqual([out.code, out.text], [1, TEXT.es.problems['git-failed'](A)]);
  assert.equal(await delivered(root), 0);
});

test('R9: si no se puede comparar con la base, no se entrega ni se dice que no hay commits', async (t) => {
  const { root, deliver } = await ready(t);
  await appendEvent(root, { type: 'started', spec: A, worktree: 'x', branch: 'chalc/027-checkout', launcher: 'nativo', tier: 'medio', base: 'una-base-que-no-existe' });
  const out = await deliver();
  assert.deepEqual([out.code, out.text], [1, TEXT.es.problems['git-failed'](A)]);
  assert.equal(await delivered(root), 0);
});

test('R9: con git respondiendo, todo sigue igual: se entrega, y sin commits sobre la base se dice eso', async (t) => {
  const { root, deliver } = await ready(t);
  const out = await deliver();
  assert.equal(out.code, 0, out.text);
  assert.equal(await delivered(root), 1);
  for (const lang of ['es', 'en']) assert.ok(TEXT[lang].problems['git-failed'](A).includes(A) && TEXT[lang].problems['git-failed'](A).includes('git'), lang);
  assert.notEqual(TEXT.es.problems['git-failed'](A), TEXT.en.problems['git-failed'](A));
});
