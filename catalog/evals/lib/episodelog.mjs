// episodelog.mjs — montar episodios mientras se lee una sesión (spec 044, R47). Responsabilidad ÚNICA: unir
// encargo, respuesta y reacción siguiente a medida que llegan los mensajes, guardando solo texto ya filtrado
// y un número acotado de episodios. Razón de cambio: qué es un episodio.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

export const MAX_TEXT = 4000;
const MAX_REACTION = 1000;
const MAX_QUERY = 500;
const MAX_QUERIES = 50;
const MAX_OPEN = 1000;

const pushRing = (list, value, max) => { list.push(value); if (list.length > max) list.shift(); };

/**
 * Un registro por archivo de sesión. Los adaptadores avisan de cada hecho: `human` (mensaje del usuario),
 * `answer` (texto del asistente), `used` (se usó la skill), `call` / `launched` / `result` (agente).
 */
export function createEpisodeLog({ kind, limit, clean }) {
  const episodes = [];
  const waiting = new Set();          // con respuesta y aún sin reacción
  const open = new Map();             // llamadas de agente sin respuesta definitiva: id → { prompt, at, episode }
  const tasks = new Map();            // tarea en segundo plano → id de la llamada
  const activation = { used: [], unused: [] };
  let turn = null;

  function add(episode) {
    pushRing(episodes, episode, limit);
    waiting.add(episode);
    return episode;
  }
  function closeTurn() {
    if (!turn || kind !== 'skill') return;
    pushRing(turn.source ? activation.used : activation.unused, clean(turn.prompt, MAX_QUERY), MAX_QUERIES);
    if (turn.source && turn.answer) add({ at: turn.at, source: turn.source, prompt: clean(turn.prompt, MAX_TEXT), output: clean(turn.answer, MAX_TEXT), reaction: null });
  }

  return {
    human(text, at) {
      closeTurn();
      for (const episode of waiting) episode.reaction = clean(text, MAX_REACTION);
      waiting.clear();
      turn = { prompt: text, at, answer: '', source: null };
    },
    answer(text) { if (turn && text.trim()) turn.answer = text; },
    used(source) { if (turn) turn.source ??= source; },
    call(id, prompt, at) {
      if (typeof id !== 'string' || typeof prompt !== 'string' || !prompt.trim()) return;
      open.set(id, { prompt: clean(prompt, MAX_TEXT), at, episode: null });
      if (open.size > MAX_OPEN) open.delete(open.keys().next().value);
    },
    launched(id, task) { if (open.has(id) && typeof task === 'string') tasks.set(task, id); },
    /** `final: false` es un aviso cuyo texto cede ante el informe entregado, si llega antes que la reacción. */
    result(key, text, { final = true } = {}) {
      const id = open.has(key) ? key : tasks.get(key);
      const call = open.get(id);
      if (!call || typeof text !== 'string' || !text.trim()) return;
      if (!call.episode) call.episode = add({ at: call.at, source: 'agent', prompt: call.prompt, output: clean(text, MAX_TEXT), reaction: null });
      else if (final && waiting.has(call.episode)) call.episode.output = clean(text, MAX_TEXT);
      if (final) open.delete(id);
    },
    finish() {
      closeTurn();
      turn = null;
      return { episodes, activation };
    }
  };
}
