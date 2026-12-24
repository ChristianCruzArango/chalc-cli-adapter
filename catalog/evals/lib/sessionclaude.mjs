// sessionclaude.mjs — episodios de una sesión de Claude Code (spec 044, R47). Responsabilidad ÚNICA: entender
// cada fila del registro de Claude y avisar al registro de episodios. Razón de cambio: el formato de las
// sesiones de Claude Code.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { collectUsage } from './assistants/skillusage.mjs';

const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blocksOf = (content) => (Array.isArray(content) ? content.filter(record) : []);
const textOf = (content) => (typeof content === 'string' ? content
  : blocksOf(content).filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n'));
// Lo que Claude Code escribe con papel de usuario sin que el usuario lo haya dicho.
const MACHINE = /^(?:<(?:task-notification|bash-|local-command|system-reminder|user-prompt-submit-hook|teammate-message)|\[Request interrupted|Caveat: )/;

function between(text, tag) {
  const from = text.indexOf(`<${tag}>`);
  const to = text.lastIndexOf(`</${tag}>`);
  return from !== -1 && to > from ? text.slice(from + tag.length + 2, to).trim() : null;
}

// El recordatorio del sistema viaja pegado al mensaje: se quita sin tocar lo que escribió el usuario.
function withoutReminders(text) {
  const kept = [];
  for (const [index, part] of text.split('<system-reminder>').entries()) {
    const end = part.indexOf('</system-reminder>');
    kept.push(index === 0 ? part : end === -1 ? '' : part.slice(end + '</system-reminder>'.length));
  }
  return kept.join('').trim();
}

function humanText(content) {
  const text = withoutReminders(textOf(content));
  if (!text || MACHINE.test(text)) return null;
  const command = text.startsWith('<command-') ? between(text, 'command-name') : null;
  if (text.startsWith('<command-')) return command ? [command, between(text, 'command-args')].filter(Boolean).join(' ') : null;
  return text;
}

// Un aviso de tarea terminada trae el id de la llamada y su resultado; una entrega, el informe completo.
function background(log, origin, text) {
  if (origin?.kind === 'peer') {
    if (origin.handback === true) log.result(origin.senderTaskId ?? origin.from, origin.handbackReportText);
    return true;
  }
  if (origin?.kind !== 'task-notification' && !(origin === undefined && text.startsWith('<task-notification>'))) return false;
  const result = between(text, 'result');
  if (result) log.result(between(text.slice(0, 2000), 'tool-use-id') ?? between(text.slice(0, 2000), 'task-id'), result, { final: false });
  return true;
}

function toolResults(log, row) {
  const launched = row.toolUseResult?.status === 'async_launched' || row.toolUseResult?.isAsync === true;
  for (const block of blocksOf(row.message.content)) {
    if (block.type !== 'tool_result' || block.is_error === true) continue;
    if (launched) log.launched(block.tool_use_id, row.toolUseResult.agentId);
    else log.result(block.tool_use_id, textOf(block.content));
  }
}

function userRow(log, row) {
  if (row.isCompactSummary || row.isVisibleInTranscriptOnly) return;
  toolResults(log, row);
  if (background(log, row.origin, textOf(row.message.content))) return;
  if (row.isMeta || (row.origin !== undefined && row.origin?.kind !== 'human')) return;
  const text = humanText(row.message.content);
  if (text) log.human(text, row.timestamp);
}

// Un mensaje que llegó con el asistente trabajando queda como adjunto, no como fila de usuario.
function attachmentRow(log, row) {
  const { type, prompt, origin, commandMode } = record(row.attachment) ? row.attachment : {};
  if (type !== 'queued_command' || background(log, origin, textOf(prompt))) return;
  if (commandMode !== 'prompt' || (origin !== undefined && origin?.kind !== 'human')) return;
  const text = humanText(prompt);
  if (text) log.human(text, row.timestamp);
}

function assistantRow(log, row, item) {
  for (const block of blocksOf(row.message.content)) {
    if (block.type === 'text' && typeof block.text === 'string') log.answer(block.text);
    if (block.type !== 'tool_use') continue;
    const skills = [], agents = [];
    collectUsage(block.name, block.input, skills, agents);
    if (item.kind === 'agent' && agents.includes(item.id)) log.call(block.id, block.input.prompt, row.timestamp);
    if (item.kind === 'skill' && skills.includes(item.id)) log.used(block.name === 'Skill' ? 'skill' : 'read');
  }
}

/** Un lector de líneas para `item`. `seen` evita repetir filas que una sesión reanudada copió de otra. */
export function claudeReader({ item, log, since, seen }) {
  return (line) => {
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"') && !line.includes('"type":"attachment"')) return;
    let row;
    try { row = JSON.parse(line); } catch { return; }
    if (!record(row) || row.isSidechain === true || typeof row.timestamp !== 'string') return;
    if (since !== null && !(Date.parse(row.timestamp) >= since)) return;
    if (typeof row.uuid === 'string') {
      if (seen.has(row.uuid)) return;
      seen.add(row.uuid);
    }
    if (row.type === 'attachment') attachmentRow(log, row);
    else if (row.type === 'user' && record(row.message)) userRow(log, row);
    else if (row.type === 'assistant' && record(row.message)) assistantRow(log, row, item);
  };
}
