// Spec 044, Bloque 4, T14–T16 — plan y aprobación (R12), runner con asistente falso (R9, R13, R14, R17) y modo
// sesión (R11). Nunca se lanza un modelo: el «asistente» es un script node en un archivo temporal (regla 3).
//
// Contrato (plan.md, «Contrato del bloque 4»): `buildPlan` (lib/plan.mjs), `runEval` (lib/runner.mjs) y los
// subcomandos `run` y `session` de `evals.mjs`. Un asistente inyectado en `runEval` tiene la forma de un adaptador.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { buildPlan } from '../catalog/evals/lib/plan.mjs';
import { runEval } from '../catalog/evals/lib/runner.mjs';
import { readRun } from '../catalog/evals/lib/runstore.mjs';
import { snapshotDir } from '../catalog/evals/lib/casechecks.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const NOW = () => new Date('2026-12-22T12:00:00.000Z');
const ITEM = { kind: 'skill', id: 'release-notes', paths: ['.claude/skills/release-notes/SKILL.md'] };

// Asistente falso con salida al estilo de claude: activa la skill solo si existe en la copia y escribe NOTES.md.
const FAKE_OK = `
const { existsSync, writeFileSync } = require('node:fs');
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const has = existsSync('.claude/skills/release-notes/SKILL.md');
  const content = has ? [{ type: 'tool_use', id: 't', name: 'Skill', input: { skill: 'release-notes' } }] : [];
  console.log(JSON.stringify({ type: 'system', subtype: 'init', mcp_servers: [] }));
  console.log(JSON.stringify({ type: 'assistant', message: { content } }));
  writeFileSync('NOTES.md', has ? '- PM-101' : 'nada');
  writeFileSync('cwd.txt', process.cwd());
  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Recibí: ' + input.trim(), num_turns: 1, duration_ms: 5, total_cost_usd: 0.01 }));
});
`;
const FAKE_HANG = "setInterval(() => {}, 1000); process.stdin.resume();\n";
const FAKE_MCP_FAIL = "console.log(JSON.stringify({ type: 'system', subtype: 'init', mcp_servers: [{ name: 'github', status: 'failed' }] })); console.log(JSON.stringify({ type: 'result', result: 'x', num_turns: 1 }));\n";

function fakeAssistant(scriptPath) {
  const real = assistantFor('claude');
  return { ...real, bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [scriptPath], stdin: prompt }) };
}

function evalValue(overrides = {}) {
  return {
    name: 'notas', type: 'capability', target: 'skill:release-notes', trials: 2, timeout: 30, baseline: true,
    setup: { files: { 'backlog.json': '{"done":["PM-101"]}' } },
    cases: [{
      name: 'tipica', prompt: 'Prepara las notas',
      checks: [
        { id: 'skill', kind: 'skill-used', skill: 'release-notes' },
        { id: 'notas', kind: 'file-contains', path: 'NOTES.md', text: 'PM-101' },
        { id: 'eco', kind: 'output-contains', text: 'Recibí: Prepara las notas' },
        { id: 'base', kind: 'file-unchanged', path: 'backlog.json' }
      ]
    }],
    ...overrides
  };
}

async function project(t, script = FAKE_OK) {
  const root = await tempDir(t, 'chalc-044-run-');
  const tools = await tempDir(t, 'chalc-044-run-tools-');
  const scriptPath = join(tools, 'fake.cjs');
  await writeFile(scriptPath, script);
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }),
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: notas\n---\nx',
    'evals/release-notes/typical.eval.json': JSON.stringify(evalValue())
  });
  return { root, scriptPath };
}

test('R12: buildPlan cuenta evals, casos, intentos y ejecuciones (con línea base ×2); coste desconocido sin historial', () => {
  const a = { value: evalValue() };
  const b = { value: evalValue({ baseline: false, trials: 3, cases: [evalValue().cases[0], { ...evalValue().cases[0], name: 'otra' }] }) };
  const plan = buildPlan({ evals: [a, b], assistant: 'claude', model: null, pastRuns: [] });
  assert.deepEqual(plan, { evals: 2, cases: 3, trials: 8, runs: 2 * 2 + 2 * 3, withBaseline: true, assistant: 'claude', model: null, judge: false, costEstimate: null });
  const judged = buildPlan({ evals: [{ value: evalValue({ baseline: false, trials: 1, cases: [{ name: 'j', prompt: 'p', checks: [{ id: 'j', kind: 'judge', scoring: 'binary' }] }] }) }], assistant: 'codex', model: 'm', pastRuns: [] });
  assert.equal(judged.judge, true);
  assert.equal(judged.model, 'm');
  const past = [{ trials: [{ trajectory: { costUsd: 0.02 } }, { trajectory: { costUsd: 0.04 } }, { trajectory: { costUsd: null } }] }];
  assert.ok(Math.abs(buildPlan({ evals: [a], assistant: 'claude', model: null, pastRuns: past }).costEstimate - 0.03 * 4) < 1e-12);
});

test('R9, R13, R14: runEval corre casos × intentos × (con y sin) en copias, guarda cada intento y no toca el repo', async (t) => {
  const { root, scriptPath } = await project(t);
  const before = await snapshotDir(root);
  const { id } = await runEval({ root, evalFile: 'evals/release-notes/typical.eval.json', value: evalValue(), item: ITEM, assistant: fakeAssistant(scriptPath), now: NOW });
  const run = await readRun(root, id);
  assert.equal(run.status, 'done');
  assert.deepEqual(run.progress, { done: 4, total: 4 });
  const withT = run.trials.filter((tr) => tr.variant === 'with');
  const withoutT = run.trials.filter((tr) => tr.variant === 'without');
  assert.equal(withT.length, 2);
  assert.equal(withoutT.length, 2);
  assert.ok(withT.every((tr) => tr.outcome === 'pass'), JSON.stringify(withT.map((tr) => tr.results)));
  assert.ok(withoutT.every((tr) => tr.outcome === 'fail'), 'sin la skill, la skill no se activa');
  assert.equal(run.passRate, 1);
  assert.equal(run.trials[0].trajectory.costUsd, 0.01);
  const after = await snapshotDir(root);
  delete after[`.chalc/evals-out/runs/${id}.json`];
  assert.deepEqual(after, before, 'el repo del usuario queda intacto (salvo la corrida guardada)');
  assert.equal(existsSync(join(root, 'NOTES.md')), false);
});

test('R13: el asistente que vence el plazo se mata (con su árbol) y el intento falla por tiempo', NO_WIN, async (t) => {
  const { root, scriptPath } = await project(t, FAKE_HANG);
  const started = Date.now();
  const { id } = await runEval({ root, evalFile: 'e', value: evalValue({ trials: 1, baseline: false, timeout: 1 }), item: ITEM, assistant: fakeAssistant(scriptPath), now: NOW });
  assert.ok(Date.now() - started < 20000);
  const run = await readRun(root, id);
  assert.equal(run.trials[0].outcome, 'fail');
  assert.ok(JSON.stringify(run.trials[0]).includes('timeout'));
});

test('R13: cancelar con la señal detiene el asistente y cierra la corrida como cancelada', NO_WIN, async (t) => {
  const { root, scriptPath } = await project(t, FAKE_HANG);
  const controller = new AbortController();
  const pending = runEval({ root, evalFile: 'e', value: evalValue({ trials: 3, baseline: false, timeout: 60 }), item: ITEM, assistant: fakeAssistant(scriptPath), signal: controller.signal, now: NOW });
  // Se cancela cuando la corrida ya existe en disco (evento real, no una espera a ciegas).
  const runsDir = join(root, '.chalc', 'evals-out', 'runs');
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && !(existsSync(runsDir) && (await readdir(runsDir)).length)) await new Promise((r) => setTimeout(r, 50));
  controller.abort();
  const { id } = await pending;
  const run = await readRun(root, id);
  assert.equal(run.status, 'cancelled');
  assert.ok(run.trials.length < 3);
});

test('R17: un MCP que no cargó y un setup.commands que falla son fallos del entorno, no del agente', async (t) => {
  const { root, scriptPath } = await project(t, FAKE_MCP_FAIL);
  const { id } = await runEval({ root, evalFile: 'e', value: evalValue({ trials: 1, baseline: false }), item: ITEM, assistant: fakeAssistant(scriptPath), now: NOW });
  assert.equal((await readRun(root, id)).trials[0].outcome, 'env-error');
  const ok = await project(t);
  const { id: id2 } = await runEval({
    root: ok.root, evalFile: 'e', value: evalValue({ trials: 1, baseline: false, setup: { commands: ['comando-chalc-que-no-existe-044'] } }),
    item: ITEM, assistant: fakeAssistant(ok.scriptPath), now: NOW
  });
  const run2 = await readRun(ok.root, id2);
  assert.equal(run2.trials[0].outcome, 'env-error');
  assert.equal(run2.passRate, null, 'sin intentos válidos la tasa es desconocida');
});

for (const lang of ['es', 'en']) {
  test(`R12 (${lang}): \`run\` sin --yes muestra el resumen con el aviso de hooks/MCP y no lanza nada`, async (t) => {
    const { root } = await project(t);
    await writeFiles(root, { '.chalc/gate.json': JSON.stringify({ language: lang }) });
    const msg = MESSAGES[lang];
    const lines = [];
    const code = await main({ argv: ['node', 'evals.mjs', 'run', 'evals/release-notes/typical.eval.json'], cwd: root, write: (l) => lines.push(l), launch: async () => null });
    const text = lines.join('\n');
    assert.equal(code, 0, text);
    assert.ok(text.includes(msg.planHooksWarning), text);
    assert.ok(text.includes(msg.costUnknown), text);
    assert.ok(text.includes(msg.planConfirm), text);
    assert.ok(text.includes('claude'), text);
    assert.equal(existsSync(join(root, '.chalc', 'evals-out', 'runs')), false, 'no se lanzó ni guardó nada');
  });

  test(`R11 (${lang}): asistente sin adaptador → código 1 y sugerencia del modo sesión; session prepare/score puntúa sin trayectoria`, async (t) => {
    const { root } = await project(t);
    const msg = MESSAGES[lang];
    await writeFiles(root, { '.chalc.json': JSON.stringify({ target: 'desconocido' }), '.chalc/gate.json': JSON.stringify({ language: lang }) });
    const lines = [];
    const run = (...args) => main({ argv: ['node', 'evals.mjs', ...args], cwd: root, write: (l) => lines.push(l), launch: async () => null });
    assert.equal(await run('run', 'evals/release-notes/typical.eval.json', '--yes'), 1);
    assert.ok(lines.join('\n').includes(msg.useSessionMode), lines.join('\n'));

    const out = await tempDir(t, 'chalc-044-session-');
    assert.equal(await run('session', 'prepare', 'evals/release-notes/typical.eval.json', '--out', out), 0, lines.join('\n'));
    const caseDir = join(out, 'tipica');
    assert.ok((await readFile(join(caseDir, 'TASK.md'), 'utf8')).includes('Prepara las notas'));
    assert.equal(await readFile(join(caseDir, 'backlog.json'), 'utf8'), '{"done":["PM-101"]}');
    await writeFile(join(caseDir, 'NOTES.md'), '- PM-101');
    lines.length = 0;
    assert.equal(await run('session', 'score', 'evals/release-notes/typical.eval.json', '--dir', out), 0, lines.join('\n'));
    const runs = await readdir(join(root, '.chalc', 'evals-out', 'runs'));
    const saved = JSON.parse(await readFile(join(root, '.chalc', 'evals-out', 'runs', runs[0]), 'utf8'));
    const byId = Object.fromEntries(saved.trials[0].results.map((r) => [r.id, r.status]));
    assert.deepEqual(byId, { skill: 'unsupported', notas: 'pass', eco: 'unsupported', base: 'pass' });
    assert.equal(saved.assistant, 'session');
  });
}
