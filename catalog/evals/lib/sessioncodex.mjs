// sessioncodex.mjs — episodios de una sesión de Codex (spec 044, R47). Responsabilidad ÚNICA: entender cada
// fila del registro de Codex y avisar al registro de episodios. Solo skills: Codex no anota qué agente del
// proyecto atendió un encargo. Razón de cambio: el formato de las sesiones de Codex.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { collectCommandSkills } from './assistants/skillusage.mjs';

const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const MAX_LITERALS = 200;

function textOf(content) {
  return (Array.isArray(content) ? content : []).map((part) => part?.text)
    // Las instrucciones y el entorno los añade Codex; no los escribió el usuario.
    .filter((text) => typeof text === 'string' && !/^\s*(?:<[a-z_-]+>|# AGENTS\.md)/i.test(text))
    .join('\n').trim();
}

// `{ cmd: "…" }` o `{ command: ["bash", "-lc", "…"] }`.
function shellCommands(args) {
  let input;
  try { input = JSON.parse(args); } catch { return []; }
  const command = input?.cmd ?? input?.command;
  if (typeof command === 'string') return [command];
  if (!Array.isArray(command) || command.some((part) => typeof part !== 'string')) return [];
  return /^-[a-z]*c$/.test(command[1] ?? '') ? [command[2] ?? ''] : [command.join(' ')];
}

// Un script lleva la orden dentro de un texto literal; el script no se interpreta ni se ejecuta.
function scriptCommands(script) {
  if (typeof script !== 'string' || !script.includes('SKILL.md')) return [];
  const literals = script.match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\[\s\S])*`/g) ?? [];
  return literals.slice(0, MAX_LITERALS).filter((text) => text.includes('SKILL.md'))
    .map((text) => text.slice(1, -1).replace(/\\n/g, '\n').replace(/\\(["'`\\])/g, '$1'));
}

function readsSkill(payload, id) {
  const commands = payload.type === 'function_call' ? shellCommands(payload.arguments)
    : payload.type === 'custom_tool_call' ? scriptCommands(payload.input) : [];
  const skills = [];
  for (const command of commands) collectCommandSkills(command, skills);
  return skills.includes(id);
}

/** Un lector de líneas para la skill `item`. */
export function codexReader({ item, log, since }) {
  return (line) => {
    if (!line.includes('"response_item"')) return;
    let row;
    try { row = JSON.parse(line); } catch { return; }
    if (!record(row) || row.type !== 'response_item' || !record(row.payload) || typeof row.timestamp !== 'string') return;
    if (since !== null && !(Date.parse(row.timestamp) >= since)) return;
    const { payload } = row;
    if (payload.type === 'message') {
      const text = textOf(payload.content);
      if (text && payload.role === 'user') log.human(text, row.timestamp);
      if (text && payload.role === 'assistant') log.answer(text);
    } else if (readsSkill(payload, item.id)) log.used('read');
  };
}
