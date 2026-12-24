// guard-adapt.mjs — la guarda en el idioma de cada asistente (spec 050, R16–R19). Responsabilidad ÚNICA: traducir el
// evento de un asistente a la forma que entienden las reglas, y el veredicto a la que entiende ese asistente. Razón
// de cambio: el contrato de sus hooks. Puro: no lee el disco ni decide nada.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// `read(evento, { role })` da `{ tool_name, tool_input, agent_type, … }`, o null si no lo reconoce: entonces la guarda
// calla. `deny(motivo)` y `ask(motivo)` dan `{ stdout, code }`. Contratos de la documentación oficial (2026-12-23);
// el único probado en vivo es el de Claude Code. Cursor no está: su hook no dice qué rol actúa.

import { isPlainObject } from './data.mjs';
import { PATCH_TOOL } from './guard-scope.mjs';
import { patchPaths } from './guard-patch.mjs';

/** La respuesta `PreToolUse` de Claude Code, que Codex y Copilot comparten. */
export const preToolUse = (permissionDecision, permissionDecisionReason) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason }
});

// Siempre 0: en Antigravity cualquier otro código DEJA PASAR, y en Copilot bloquearía sin decir por qué.
const answer = (output) => ({ stdout: JSON.stringify(output), code: 0 });
const preToolUseDeny = (reason) => answer(preToolUse('deny', reason));
const antigravityDeny = (reason) => answer({ decision: 'deny', reason });

const asIs = (event) => (isPlainObject(event) ? event : null);

// Al editar, Codex manda el parche entero en `tool_input.command`; un comando de shell llega como en Claude Code.
function readCodex(event) {
  if (asIs(event)?.tool_name !== PATCH_TOOL) return asIs(event);
  const patch = event.tool_input?.command;
  const paths = typeof patch === 'string' ? patchPaths(patch) : [];
  return paths.length ? { ...event, tool_input: { file_paths: paths } } : null;
}

// Antigravity no dice qué rol actúa: lo trae el comando del hook de ese rol (`--role`). Solo la escritura: el nombre
// del campo de sus comandos de shell no está confirmado.
const ANTIGRAVITY_WRITES = Object.freeze(['write_file', 'edit_file']);

function readAntigravity(event, { role }) {
  const call = asIs(event)?.toolCall;
  const path = call?.args?.Path;
  if (!role || !ANTIGRAVITY_WRITES.includes(call?.name) || typeof path !== 'string') return null;
  return { tool_name: 'Write', tool_input: { file_path: path }, agent_type: role };
}

// Codex no admite `ask` (el hook falla y la acción sigue) y en los otros dos no consta: donde preguntar podría acabar
// en permitir, se deniega con el mismo motivo.
const ADAPTERS = Object.freeze({
  claude: { read: asIs, deny: preToolUseDeny, ask: (reason) => answer(preToolUse('ask', reason)) },
  codex: { read: readCodex, deny: preToolUseDeny, ask: preToolUseDeny },
  copilot: { read: asIs, deny: preToolUseDeny, ask: preToolUseDeny },
  antigravity: { read: readAntigravity, deny: antigravityDeny, ask: antigravityDeny }
});

/** El adaptador del asistente `name`, o null si no hay. */
export const adapterFor = (name) => (Object.hasOwn(ADAPTERS, String(name)) ? ADAPTERS[name] : null);
