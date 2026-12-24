// claude.mjs — adaptador de Claude Code en modo no interactivo (spec 044, R9, R10, R17).
// Responsabilidad ÚNICA: construir la invocación sin shell (encargo por stdin) y parsear de forma
// tolerante la salida JSONL (`stream-json`) de Claude Code en una trayectoria normalizada.
// Razón de cambio: flags o formato de salida de Claude Code.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/assistants/`. No edites aquí: se regenera al equipar el repo.

import { collectUsage } from './skillusage.mjs';
import { sanitizeTerminal } from '../sanitize.mjs';

function parseJsonObject(line) {
  if (typeof line !== 'string') return null;
  try {
    const parsed = JSON.parse(line);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function collectSystemFaults(ev, faults) {
  if (ev.subtype !== 'init' || !Array.isArray(ev.mcp_servers)) return;
  for (const server of ev.mcp_servers) {
    if (server && typeof server.name === 'string' && server.status === 'failed') {
      faults.push(`mcp-failed:${server.name}`);
    }
  }
}

function collectAssistantTools(ev, { tools, skills, agents }) {
  const blocks = ev.message?.content;
  if (!Array.isArray(blocks)) return;
  for (const block of blocks) {
    if (!block || block.type !== 'tool_use' || typeof block.name !== 'string') continue;
    tools.push(block.name);
    collectUsage(block.name, block.input, skills, agents);
  }
}

function applyResultEvent(ev, state) {
  if (typeof ev.result === 'string') state.output = ev.result;
  if (ev.is_error === true) {
    const reason = typeof ev.result === 'string' ? sanitizeTerminal(ev.result.slice(0, 240).trim()).slice(0, 240) : '';
    state.faults.push(reason ? `assistant-error: ${reason}` : 'assistant-error');
  }
  if (Number.isFinite(ev.num_turns)) state.turns = ev.num_turns;
  if (Number.isFinite(ev.duration_ms)) state.durationMs = ev.duration_ms;
  if (Number.isFinite(ev.total_cost_usd)) state.costUsd = ev.total_cost_usd;
  if (Number.isFinite(ev.usage?.input_tokens) && Number.isFinite(ev.usage?.output_tokens)) {
    state.usage = { input: ev.usage.input_tokens, output: ev.usage.output_tokens };
  }
}

export const claude = {
  id: 'claude',
  bin: 'claude',
  supportsAllow: true,
  observes: new Set(['tools', 'skills', 'agents', 'mcp', 'turns', 'usage', 'cost']),

  command({ prompt = '', model, allow = [] } = {}) {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits'];
    if (model) args.push('--model', String(model));
    if (allow.length) args.push('--allowedTools', ...allow.map(command => 'Bash(' + command + ')'));
    return { file: 'claude', args, stdin: String(prompt) };
  },

  parse(lines = []) {
    const state = { output: null, skills: [], agents: [], tools: [], turns: null, durationMs: null, usage: null, costUsd: null, faults: [] };
    for (const line of Array.isArray(lines) ? lines : []) {
      const ev = parseJsonObject(line);
      if (!ev) continue;
      if (ev.type === 'system') collectSystemFaults(ev, state.faults);
      else if (ev.type === 'assistant') collectAssistantTools(ev, state);
      else if (ev.type === 'result') applyResultEvent(ev, state);
    }
    return state;
  }
};
