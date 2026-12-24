// antigravity.mjs — adaptador de Antigravity (`agy`) en modo no interactivo (spec 044, R9, R10).
// Responsabilidad ÚNICA: construir la invocación sin shell y parsear de forma tolerante la salida
// JSONL (`stream-json`) dejando como `null` lo que no se expone o no se reconoce.
// Razón de cambio: flags o formato de salida de `agy`.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/assistants/`. No edites aquí: se regenera al equipar el repo.

function parseJsonObject(line) {
  if (typeof line !== 'string') return null;
  try {
    const parsed = JSON.parse(line);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function collectToolNames(ev, tools) {
  if (ev.type === 'tool_call' || ev.type === 'tool_use') {
    const name = typeof ev.name === 'string' ? ev.name : (typeof ev.tool === 'string' ? ev.tool : '');
    if (name) tools.push(name);
    return;
  }
  if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
    for (const block of ev.message.content) {
      if (block?.type === 'tool_use' && typeof block.name === 'string') tools.push(block.name);
    }
  }
}

export const antigravity = {
  id: 'antigravity',
  bin: 'agy',
  supportsAllow: false,
  observes: new Set(['tools']),

  command({ prompt = '', model } = {}) {
    const args = ['-p', '--output-format', 'stream-json'];
    if (model) args.push('--model', String(model));
    return { file: 'agy', args, stdin: String(prompt) };
  },

  parse(lines = []) {
    let output = null;
    let turns = null;
    let durationMs = null;
    const tools = [];
    const faults = [];
    for (const line of Array.isArray(lines) ? lines : []) {
      const ev = parseJsonObject(line);
      if (!ev) continue;
      if (ev.type === 'result') {
        if (ev.is_error === true) faults.push('assistant-error');
        if (typeof ev.result === 'string') output = ev.result;
        if (Number.isFinite(ev.num_turns)) turns = ev.num_turns;
        if (Number.isFinite(ev.duration_ms)) durationMs = ev.duration_ms;
      } else {
        collectToolNames(ev, tools);
      }
    }
    return { output, skills: null, agents: null, tools: tools.length ? tools : null, turns, durationMs, usage: null, costUsd: null, faults };
  }
};
