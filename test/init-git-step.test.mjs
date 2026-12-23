// El paso «git» de `chalc init`: crea el repositorio y activa los hooks de chalc (R1), y la verificación cuenta
// su estado real sin darlo por fallo (R2). `git init` se inyecta; donde hace falta un repo, es uno temporal propio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { gitSummary, gitWanted, printInitGit, runGitStep } from '../lib/commands/gitstep.mjs';
import { GIT_SETUP_COMMAND, HOOKS_COMMAND, hooksCheckLine, hooksText } from '../lib/commands/hookstext.mjs';
import { emitGitHooks, gitHooksState } from '../lib/githooks.mjs';
import { verifyProject } from '../lib/verify.mjs';
import { parseArgs } from '../lib/args.mjs';
import { equipCreatedProject } from '../lib/commands/equip.mjs';
import { DICT, lang } from '../lib/i18n.mjs';
import { c } from '../lib/ansi.mjs';

const D = DICT[lang];
const git = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8' });
const hooksPath = (dir) => git(['config', '--local', '--get', 'core.hooksPath'], dir).stdout.trim();
const forbidden = async () => { throw new Error('no debe ejecutarse'); };
const temp = (t) => tempDir(t, 'chalc-git-step-');
async function repo(t) {
  const dir = await temp(t);
  assert.equal(git(['init', '-q'], dir).status, 0);
  return dir;
}
// Un `runStep` que corre el paso de verdad en `dir` y lo apunta.
const runner = (dir, steps) => async (step) => { steps.push(step); return { code: git(step.args, dir).status }; };

test('R1: --git y --no-git son flags booleanos', () => {
  assert.equal(parseArgs(['init', '--git']).flags.git, true);
  assert.equal(parseArgs(['init', '--no-git']).flags.git, false);
});

test('R1: el flag manda; sin él pregunta con «sí» por defecto; sin terminal no hay decisión', async () => {
  const asked = [];
  const prompter = { yesno: async (...args) => { asked.push(args); return false; } };
  assert.equal(await gitWanted({ flag: true, prompter }), true);
  assert.equal(await gitWanted({ flag: false, prompter }), false);
  assert.deepEqual(asked, []);
  assert.equal(await gitWanted({ prompter }), false);
  assert.deepEqual(asked, [[D.initGitQ, true]]);
  assert.equal(await gitWanted({ prompter: null }), null);
});

test('R1: con decisión afirmativa corre `git init`, activa los hooks y no hace ningún commit', async (t) => {
  const dir = await temp(t);
  const steps = [];
  assert.deepEqual(await runGitStep(dir, { want: true, dryRun: false, runStep: runner(dir, steps) }), [D.initGitCreated, D.gitHooksInstalled]);
  assert.deepEqual(steps, [{ label: 'git init', command: 'git', args: ['init', '--quiet'], cwd: 'project' }]);
  assert.equal(hooksPath(dir), '.chalc/hooks');
  assert.notEqual(git(['rev-parse', '--verify', 'HEAD'], dir).status, 0, 'sin commits');
});

test('R1: con --no-git no hace ni dice nada', async (t) => {
  const dir = await temp(t);
  assert.deepEqual(await runGitStep(dir, { want: false, dryRun: false, runStep: forbidden }), []);
  assert.deepEqual(await runGitStep(dir, { want: false, dryRun: true, runStep: forbidden }), []);
  assert.equal(existsSync(join(dir, '.chalc')), false);
});

test('R1: sin decisión no ejecuta nada y dice en una línea cómo hacerlo después', async (t) => {
  const dir = await temp(t);
  assert.equal(GIT_SETUP_COMMAND, 'git init && git config core.hooksPath .chalc/hooks');
  assert.deepEqual(await runGitStep(dir, { want: null, dryRun: false, runStep: forbidden }), [D.initGitHint(GIT_SETUP_COMMAND)]);
  assert.equal(existsSync(join(dir, '.git')), false);
  assert.equal(existsSync(join(dir, '.chalc')), false);
});

test('R1: si git falla, no está o el paso lanza, avisa con el comando y no aborta', async (t) => {
  const dir = await temp(t);
  for (const runStep of [async () => ({ code: 1 }), async () => ({ code: -1, error: new Error('ENOENT') }), forbidden]) {
    assert.deepEqual(await runGitStep(dir, { want: true, dryRun: false, runStep }), [D.initGitFailed(GIT_SETUP_COMMAND)]);
  }
  assert.equal(existsSync(join(dir, '.chalc')), false);
});

test('R1: si ya es un repo no lo reinicializa: solo activa los hooks', async (t) => {
  const dir = await repo(t);
  assert.deepEqual(await runGitStep(dir, { want: true, dryRun: false, runStep: forbidden }), [D.gitHooksInstalled]);
  assert.equal(hooksPath(dir), '.chalc/hooks');
  assert.deepEqual(await runGitStep(dir, { want: true, dryRun: false, runStep: forbidden }), [D.vHooksActive]);
  git(['config', '--local', 'core.hooksPath', '.husky'], dir);
  assert.deepEqual(await runGitStep(dir, { want: true, dryRun: false, runStep: forbidden }), [D.gitHooksKeptOther('.husky')]);
  assert.equal(hooksPath(dir), '.husky');
});

test('R1: sin decisión en un repo que ya existe solo cuenta el estado, sin activar nada', async (t) => {
  const dir = await repo(t);
  assert.deepEqual(await runGitStep(dir, { want: null, dryRun: false, runStep: forbidden }), [D.vHooksOff(HOOKS_COMMAND)]);
  assert.equal(hooksPath(dir), '');
});

test('R1: dentro del repo de otra carpeta no crea un repo anidado', async (t) => {
  const root = await repo(t);
  const sub = join(root, 'apps');
  await mkdir(sub);
  assert.deepEqual(await runGitStep(sub, { want: true, dryRun: false, runStep: forbidden }), [D.gitHooksNotRoot]);
  assert.equal(existsSync(join(sub, '.git')), false);
  assert.equal(hooksPath(root), '');
});

test('R1: en dry-run solo describe, y sin decisión no añade nada', async (t) => {
  const missing = join(await temp(t), 'aun-no');
  assert.deepEqual(await runGitStep(missing, { want: true, dryRun: true, runStep: forbidden }), [D.initGitDry]);
  assert.deepEqual(await runGitStep(missing, { want: null, dryRun: true, runStep: forbidden }), []);
});

test('R1, R4: init lo muestra con viñeta al crear y como un paso del plan en dry-run', async (t) => {
  const dir = await temp(t);
  const lines = [];
  const print = (line) => lines.push(line);
  await printInitGit(dir, { want: null, dryRun: false, runStep: forbidden }, print);
  await printInitGit(dir, { want: true, dryRun: true }, print);
  assert.deepEqual(lines, [`  ${c.cyan('•')} ${D.initGitHint(GIT_SETUP_COMMAND)}`, c.dim(`  ▶ ${D.initGitDry}`)]);
});

test('R4: el resumen previo dice la decisión sobre git', () => {
  assert.equal(gitSummary(true), `${D.initSumGit}: ${D.initSumGitYes}`);
  assert.equal(gitSummary(false), `${D.initSumGit}: ${D.initSumStepNo}`);
  assert.equal(gitSummary(null), `${D.initSumGit}: ${D.initSumGitUndecided}`);
});

test('R2: gitHooksState lee el estado sin cambiarlo', async (t) => {
  const dir = await temp(t);
  assert.deepEqual(gitHooksState(dir), { status: 'no-git', other: '' });
  git(['init', '-q'], dir);
  assert.deepEqual(gitHooksState(dir), { status: 'inactive', other: '' });
  assert.equal(hooksPath(dir), '');
  git(['config', '--local', 'core.hooksPath', '.husky'], dir);
  assert.deepEqual(gitHooksState(dir), { status: 'kept-other', other: '.husky' });
  git(['config', '--local', 'core.hooksPath', '.chalc/hooks'], dir);
  assert.deepEqual(gitHooksState(dir), { status: 'unchanged', other: '' });
});

test('R2: la verificación refleja el estado real de los hooks y nunca lo cuenta como fallo', async (t) => {
  const dir = await temp(t);
  const check = async () => (await verifyProject(dir)).checks.find((ch) => ch.key === 'hooks');
  assert.equal(await check(), undefined, 'un proyecto sin los hooks de chalc no los menciona');
  await emitGitHooks(dir);
  assert.deepEqual(await check(), { key: 'hooks', ok: true, items: [], hooks: { status: 'no-git', other: '' } });
  await runGitStep(dir, { want: true, dryRun: false, runStep: runner(dir, []) });
  assert.deepEqual(await check(), { key: 'hooks', ok: true, items: [], hooks: { status: 'unchanged', other: '' } });
});

test('R2: solo los hooks activos llevan ✓; lo demás es una nota', () => {
  assert.equal(HOOKS_COMMAND, 'git config core.hooksPath .chalc/hooks');
  assert.equal(hooksCheckLine({ status: 'unchanged', other: '' }), `${c.green('✓')} ${D.vHooksActive}`);
  assert.equal(hooksCheckLine({ status: 'no-git', other: '' }), c.dim(`· ${D.vHooksNoGit}`));
  assert.equal(hooksCheckLine({ status: 'inactive', other: '' }), c.dim(`· ${D.vHooksOff(HOOKS_COMMAND)}`));
  assert.equal(hooksText({ status: 'not-root', other: '' }), D.gitHooksNotRoot);
  assert.equal(hooksText({ status: 'kept-other', other: 'a\u001b[2Kb' }), D.gitHooksKeptOther('a[2Kb'));
});

// Equipar dentro de `init` calla sobre los hooks: lo cuenta el paso git, que va después y sabe la decisión.
test('R2: al crear, el equipado no adelanta un aviso de hooks que el paso git va a resolver', async (t) => {
  const dir = await temp(t);
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try { await equipCreatedProject(dir, { targetName: 'claude' }); } finally { console.log = original; }
  assert.deepEqual(lines.filter((line) => line.includes(D.gitHooksNoGit)), []);
  assert.equal(gitHooksState(dir).status, 'no-git');
  assert.ok(existsSync(join(dir, '.chalc', 'hooks', 'pre-commit')));
});
