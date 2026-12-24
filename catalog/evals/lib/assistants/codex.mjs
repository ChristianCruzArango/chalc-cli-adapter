// codex.mjs — adaptador de Codex en modo no interactivo (spec 044, R9, R10).
// Responsabilidad ÚNICA: construir la invocación `codex exec --json` (encargo por stdin) y parsear
// de forma tolerante su salida JSONL en una trayectoria normalizada.
// Razón de cambio: flags o formato de salida de Codex.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/assistants/`. No edites aquí: se regenera al equipar el repo.

import { collectCommandSkills } from './skillusage.mjs';

function parseJsonObject(line) {
  if (typeof line !== 'string') return null;
  try {
    const parsed = JSON.parse(line);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function applyItemCompleted(item, state) {
  if (!item || typeof item !== 'object') return;
  if (item.type === 'command_execution') {
    state.tools.push('shell');
    collectCommandSkills(item.command, state.skills);
  } else if (item.type === 'file_change') {
    state.tools.push('apply_patch');
  } else if (item.type === 'mcp_tool_call') {
    if (typeof item.server === 'string' && typeof item.tool === 'string') {
      state.tools.push(`mcp__${item.server}__${item.tool}`);
    }
  } else if (item.type === 'agent_message' && typeof item.text === 'string') {
    state.output = item.text;
  }
}

function applyTurnCompleted(ev, state) {
  state.turns = (state.turns ?? 0) + 1;
  if (Number.isFinite(ev.usage?.input_tokens) && Number.isFinite(ev.usage?.output_tokens)) {
    state.usage = {
      input: (state.usage?.input ?? 0) + ev.usage.input_tokens,
      output: (state.usage?.output ?? 0) + ev.usage.output_tokens
    };
  }
}

export const codex = {
  id: 'codex',
  bin: 'codex',
  supportsAllow: false,
  observes: new Set(['tools', 'skills', 'mcp', 'turns', 'usage']),

  command({ prompt = '', model } = {}) {
    const args = ['exec', '--json', '--sandbox', 'workspace-write', '--skip-git-repo-check', '--ephemeral'];
    if (model) args.push('-m', String(model));
    args.push('-');
    return { file: 'codex', args, stdin: String(prompt) };
  },

  parse(lines = []) {
    const state = { output: null, skills: [], agents: null, tools: [], turns: null, durationMs: null, usage: null, costUsd: null, faults: [] };
    for (const line of Array.isArray(lines) ? lines : []) {
      const ev = parseJsonObject(line);
      if (!ev) continue;
      if (ev.type === 'item.completed') applyItemCompleted(ev.item, state);
      else if (ev.type === 'turn.completed') applyTurnCompleted(ev, state);
    }
    return state;
  }
};
