// cursor.mjs — adaptador de Cursor (`cursor-agent`) en modo no interactivo (spec 044, R9, R10).
// Responsabilidad ÚNICA: construir la invocación sin shell y parsear de forma tolerante la salida
// JSONL (`stream-json`) dejando como `null` lo que no se expone o no se reconoce.
// Razón de cambio: flags o formato de salida de `cursor-agent`.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/assistants/`. No edites aquí: se regenera al equipar el repo.

import { collectUsage } from './skillusage.mjs';

function parseJsonObject(line) {
  if (typeof line !== 'string') return null;
  try {
    const parsed = JSON.parse(line);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function collectToolNames(ev, tools, skills, agents) {
  if (ev.type === 'tool_call' || ev.type === 'tool_use') {
    const name = typeof ev.name === 'string' ? ev.name : (typeof ev.tool === 'string' ? ev.tool : '');
    if (name) tools.push(name);
    collectUsage(name, ev.input ?? ev.args, skills, agents);
    collectUsage('Read', ev.tool_call?.readToolCall?.args, skills, agents);
    collectUsage('Bash', ev.tool_call?.shellToolCall?.args, skills, agents);
    return;
  }
  if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
    for (const block of ev.message.content) {
      if (block?.type !== 'tool_use' || typeof block.name !== 'string') continue;
      tools.push(block.name);
      collectUsage(block.name, block.input, skills, agents);
    }
  }
}

export const cursor = {
  id: 'cursor',
  bin: 'cursor-agent',
  supportsAllow: false,
  observes: new Set(['tools']),

  command({ prompt = '', model } = {}) {
    const args = ['-p', '--output-format', 'stream-json'];
    if (model) args.push('--model', String(model));
    return { file: 'cursor-agent', args, stdin: String(prompt) };
  },

  parse(lines = []) {
    let output = null;
    let turns = null;
    let durationMs = null;
    const tools = [];
    const skills = [];
    const agents = [];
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
        collectToolNames(ev, tools, skills, agents);
      }
    }
    return { output, skills: skills.length ? skills : null, agents: agents.length ? agents : null, tools: tools.length ? tools : null, turns, durationMs, usage: null, costUsd: null, faults };
  }
};
