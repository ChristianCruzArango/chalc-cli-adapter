// Spec 044, E2E con el usuario (2026-12-22) — R17 «desconocido ≠ 0» y R7 check `agent-used`.
// 1) Un asistente que no llega a trabajar (sin sesión, error propio o salida ≠ 0) da env-error en el intento, nunca
//    pass/fail: un near-miss no «pasa» porque el asistente no hizo nada, y la tasa de acierto queda desconocida.
// 2) Un agente se evalúa por su uso: Claude delega con la herramienta Task/Agent y `subagent_type`; el check
//    `agent-used` lo comprueba, y donde el asistente no lo expone queda «unsupported». Los borradores de agentes lo traen.
// Nunca se lanza un modelo: el asistente es un script node en un archivo temporal (regla Windows 3).

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { runEval } from '../catalog/evals/lib/runner.mjs';
import { readRun } from '../catalog/evals/lib/runstore.mjs';
import { runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';
import { buildTypicalDraft } from '../catalog/evals/lib/draft.mjs';
import { parseYamlSubset } from '../catalog/evals/lib/evalfile.mjs';

const NOW = () => new Date('2026-12-22T12:00:00.000Z');
const ITEM = { kind: 'skill', id: 'release-notes', paths: ['.claude/skills/release-notes/SKILL.md'] };

// Salida real de `claude -p` sin sesión iniciada: un result con is_error y código de salida 1.
const NOT_LOGGED = `
process.stdin.resume();
process.stdin.on('end', () => {
  console.log(JSON.stringify({ type: 'system', subtype: 'init', mcp_servers: [] }));
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login', num_turns: 1, duration_ms: 27, total_cost_usd: 0 }));
  process.exitCode = 1;
});
`;
// Sale con error aunque deje texto en la salida (sin is_error): tampoco cuenta como trabajo hecho.
const EXIT_WITH_TEXT = `
process.stdin.resume();
process.stdin.on('end', () => {
  console.log(JSON.stringify({ type: 'result', result: 'algo salió mal', num_turns: 1 }));
  process.exitCode = 2;
});
`;

function fakeAssistant(scriptPath) {
  return { ...assistantFor('claude'), bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [scriptPath], stdin: prompt }) };
}

function triggerEval() {
  return {
    name: 'activación', type: 'regression', target: 'skill:release-notes', trials: 1, timeout: 30,
    cases: [
      { name: 'debe-activar', prompt: 'Prepara las notas', checks: [{ id: 'activa', kind: 'skill-used', skill: 'release-notes', used: true }] },
      { name: 'near-miss', prompt: 'Qué versión de node', checks: [{ id: 'quieta', kind: 'skill-used', skill: 'release-notes', used: false }] }
    ]
  };
}

async function runWith(t, script) {
  const root = await tempDir(t, 'chalc-044-env-');
  const tools = await tempDir(t, 'chalc-044-env-tools-');
  const scriptPath = join(tools, 'fake.cjs');
  await writeFile(scriptPath, script);
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: notas\n---\nx',
    'evals/release-notes/trigger.eval.json': JSON.stringify(triggerEval())
  });
  const { id } = await runEval({ root, evalFile: 'evals/release-notes/trigger.eval.json', value: triggerEval(), item: ITEM, assistant: fakeAssistant(scriptPath), now: NOW });
  return readRun(root, id);
}

test('R17: claude sin sesión (result is_error) → cada intento es env-error, ninguno pass/fail, y la tasa es desconocida', async (t) => {
  const run = await runWith(t, NOT_LOGGED);
  assert.equal(run.trials.length, 2);
  assert.deepEqual(run.trials.map((tr) => tr.outcome), ['env-error', 'env-error'], JSON.stringify(run.trials.map((tr) => tr.results)));
  assert.equal(run.passRate, null, 'sin intentos válidos la tasa es desconocida, no 50 %');
});

test('R17: salida distinta de 0 con texto → env-error (el asistente no terminó su trabajo)', async (t) => {
  const run = await runWith(t, EXIT_WITH_TEXT);
  assert.deepEqual(run.trials.map((tr) => tr.outcome), ['env-error', 'env-error']);
  assert.equal(run.passRate, null);
});

test('R10: el parser de claude marca is_error como fallo del asistente y recoge los subagentes de Task/Agent', () => {
  const claude = assistantFor('claude');
  const failed = claude.parse([JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in' })]);
  assert.ok(failed.faults.length > 0, 'is_error produce un fault');
  const ok = claude.parse([
    JSON.stringify({ type: 'assistant', message: { content: [
      { type: 'tool_use', id: 'a', name: 'Task', input: { subagent_type: 'revisor-experto', prompt: 'revisa' } },
      { type: 'tool_use', id: 'b', name: 'Agent', input: { subagent_type: 'revisor', prompt: 'mira' } },
      { type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'ls' } }
    ] } }),
    JSON.stringify({ type: 'result', result: 'hecho', num_turns: 2 })
  ]);
  assert.deepEqual(ok.agents, ['revisor-experto', 'revisor']);
  assert.deepEqual(ok.faults, []);
  assert.deepEqual(claude.parse([]).agents, [], 'claude observa agentes aunque no haya ninguno');
});

test('R10: los asistentes que no exponen subagentes devuelven agents null (no observable)', () => {
  for (const id of ['codex', 'cursor', 'copilot', 'antigravity']) {
    assert.equal(assistantFor(id).parse([]).agents ?? null, null, id);
  }
});

test('R7: agent-used pasa, falla y queda unsupported según la trayectoria', async (t) => {
  const dir = await tempDir(t, 'chalc-044-agent-');
  const checks = [
    { id: 'usa', kind: 'agent-used', agent: 'revisor-experto' },
    { id: 'no-usa', kind: 'agent-used', agent: 'revisor', used: false }
  ];
  const byId = (results) => Object.fromEntries(results.map((r) => [r.id, r.status]));
  assert.deepEqual(byId(await runCaseChecks({ dir, trajectory: { agents: ['revisor-experto'] }, checks })), { usa: 'pass', 'no-usa': 'pass' });
  assert.deepEqual(byId(await runCaseChecks({ dir, trajectory: { agents: ['revisor'] }, checks })), { usa: 'fail', 'no-usa': 'fail' });
  assert.deepEqual(byId(await runCaseChecks({ dir, trajectory: { agents: null }, checks })), { usa: 'unsupported', 'no-usa': 'unsupported' });
});

test('R6: el lint acepta agent-used con agent y rechaza agent-used sin agent', () => {
  const base = (check) => ({ name: 'x', type: 'capability', target: 'agent:revisor-experto', cases: [{ name: 'c', prompt: 'p', checks: [check] }] });
  assert.deepEqual(lintEval(base({ id: 'a', kind: 'agent-used', agent: 'revisor-experto', used: true }), 'e.eval.json'), []);
  assert.ok(lintEval(base({ id: 'a', kind: 'agent-used' }), 'e.eval.json').length > 0);
});

test('R8: el borrador típico de un agente comprueba que el agente se usó', () => {
  for (const lang of ['es', 'en']) {
    const yaml = buildTypicalDraft({ kind: 'agent', id: 'revisor-experto', name: 'revisor-experto', description: 'Revisa informes maestros y réplicas.' }, lang);
    const value = parseYamlSubset(yaml).value;
    const checks = value.cases[0].checks;
    assert.ok(checks.some((c) => c.kind === 'agent-used' && c.agent === 'revisor-experto' && c.used !== false), `${lang}: ${yaml}`);
  }
});
