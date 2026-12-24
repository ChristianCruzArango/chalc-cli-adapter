// Spec 044, Bloque 4, T12 — adaptadores por asistente con streams grabados (R9, R10, R17). Sin IA.
//
// Contrato (plan.md, «Contrato del bloque 4») sobre `catalog/evals/lib/assistants/index.mjs` (`assistantFor`).
// Las líneas de abajo imitan la salida JSONL de cada CLI (formatos a 2026-12; cursor/agy sin confirmar: R9).

import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';

const j = (o) => JSON.stringify(o);

const CLAUDE_STREAM = [
  j({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-6', tools: ['Read', 'Skill'], mcp_servers: [{ name: 'github', status: 'connected' }] }),
  'línea que no es JSON',
  j({ type: 'assistant', message: { content: [{ type: 'text', text: 'Voy.' }, { type: 'tool_use', id: 't1', name: 'Skill', input: { skill: 'release-notes' } }] } }),
  j({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }),
  j({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'mcp__github__list_issues', input: {} }, { type: 'tool_use', id: 't3', name: 'Read', input: { file_path: 'a' } }] } }),
  j({ type: 'algo_nuevo', x: 1 }),
  j({ type: 'result', subtype: 'success', result: 'Notas listas', num_turns: 3, duration_ms: 4200, total_cost_usd: 0.0123, usage: { input_tokens: 1000, output_tokens: 200 } })
];

const CODEX_STREAM = [
  j({ type: 'thread.started', thread_id: 'x' }),
  j({ type: 'turn.started' }),
  j({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'bash -lc "cat .agents/skills/release-notes/SKILL.md"', exit_code: 0 } }),
  j({ type: 'item.completed', item: { id: 'i2', type: 'mcp_tool_call', server: 'github', tool: 'list_issues', status: 'completed' } }),
  j({ type: 'item.completed', item: { id: 'i3', type: 'file_change', changes: [{ path: 'NOTES.md', kind: 'add' }] } }),
  j({ type: 'item.completed', item: { id: 'i4', type: 'agent_message', text: 'Primera' } }),
  j({ type: 'turn.completed', usage: { input_tokens: 500, cached_input_tokens: 100, output_tokens: 50 } }),
  j({ type: 'turn.started' }),
  j({ type: 'item.completed', item: { id: 'i5', type: 'agent_message', text: 'Notas listas' } }),
  j({ type: 'turn.completed', usage: { input_tokens: 300, cached_input_tokens: 0, output_tokens: 70 } })
];

test('R9: claude — salida, skills, herramientas (MCP incluidas), turnos, duración, coste y tokens', () => {
  const a = assistantFor('claude');
  const tr = a.parse(CLAUDE_STREAM);
  assert.equal(tr.output, 'Notas listas');
  assert.deepEqual(tr.skills, ['release-notes']);
  assert.deepEqual(tr.tools, ['Skill', 'mcp__github__list_issues', 'Read']);
  assert.equal(tr.turns, 3);
  assert.equal(tr.durationMs, 4200);
  assert.equal(tr.costUsd, 0.0123);
  assert.deepEqual(tr.usage, { input: 1000, output: 200 });
  assert.deepEqual(tr.faults, []);
});

test('R17: claude — un MCP que no cargó es un fallo del entorno; sin evento result todo queda desconocido', () => {
  const a = assistantFor('claude');
  const tr = a.parse([j({ type: 'system', subtype: 'init', mcp_servers: [{ name: 'github', status: 'failed' }, { name: 'db', status: 'connected' }] })]);
  assert.deepEqual(tr.faults, ['mcp-failed:github']);
  assert.equal(tr.output, null);
  assert.equal(tr.turns, null);
  assert.equal(tr.durationMs, null);
  assert.equal(tr.costUsd, null);
  assert.equal(tr.usage, null);
  assert.deepEqual(tr.skills, [], 'claude sí observa skills: ninguna activada es [] (no null)');
});

test('R9: codex — último mensaje, shell/apply_patch/MCP, skill leída por su SKILL.md, turnos y tokens sumados', () => {
  const a = assistantFor('codex');
  const tr = a.parse(CODEX_STREAM);
  assert.equal(tr.output, 'Notas listas');
  assert.deepEqual(tr.tools, ['shell', 'mcp__github__list_issues', 'apply_patch']);
  assert.deepEqual(tr.skills, ['release-notes']);
  assert.equal(tr.turns, 2);
  assert.deepEqual(tr.usage, { input: 800, output: 120 });
  assert.equal(tr.costUsd, null);
  assert.deepEqual(tr.faults, []);
});

test('R9, R10: cursor, antigravity y copilot — lo que no exponen es null (desconocido), nunca 0', () => {
  const result = [j({ type: 'system', subtype: 'init' }), j({ type: 'result', subtype: 'success', result: 'Hecho' })];
  for (const target of ['cursor', 'antigravity']) {
    const tr = assistantFor(target).parse(result);
    assert.equal(tr.output, 'Hecho', target);
    assert.equal(tr.skills, null, target);
    assert.equal(tr.costUsd, null, target);
  }
  const copilot = assistantFor('copilot').parse(['Hecho en', 'dos líneas']);
  assert.equal(copilot.output, 'Hecho en\ndos líneas');
  for (const key of ['skills', 'tools', 'turns', 'usage', 'costUsd']) assert.equal(copilot[key], null, key);
  assert.equal(assistantFor('otro'), null);
  assert.equal(assistantFor('__proto__'), null);
});

test('R9, R13: claude y codex reciben el encargo por stdin, nunca como argumento; el modelo es opcional', () => {
  const prompt = 'Haz esto & aquello | "ya" ^%!\nsegunda línea';
  for (const target of ['claude', 'codex']) {
    const a = assistantFor(target);
    const cmd = a.command({ prompt });
    assert.equal(cmd.stdin, prompt, target);
    assert.ok(!cmd.args.some((arg) => arg.includes('aquello')), `${target}: el encargo no va en los argumentos`);
    assert.equal(cmd.file, a.bin, target);
    const withModel = a.command({ prompt, model: 'mi-modelo' });
    assert.ok(withModel.args.includes('mi-modelo'), target);
    assert.ok(!cmd.args.includes('mi-modelo'), target);
  }
  assert.deepEqual(assistantFor('claude').command({ prompt: 'x' }).args.slice(0, 3), ['-p', '--output-format', 'stream-json']);
  assert.ok(assistantFor('codex').command({ prompt: 'x' }).args.includes('workspace-write'));
});
