// copilot.mjs — adaptador de GitHub Copilot CLI en modo no interactivo (spec 044, R9, R10).
// Responsabilidad ÚNICA: construir la invocación `copilot -p` y devolver la salida textual sin
// trayectoria (Copilot no expone herramientas, skills, turnos ni coste).
// Razón de cambio: flags o salida del CLI de Copilot.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/assistants/`. No edites aquí: se regenera al equipar el repo.

export const copilot = {
  id: 'copilot',
  bin: 'copilot',
  supportsAllow: false,
  observes: new Set(),

  command({ prompt = '', model } = {}) {
    const args = ['-p', String(prompt), '--allow-all-tools'];
    if (model) args.push('--model', String(model));
    return { file: 'copilot', args, stdin: null };
  },

  parse(lines = []) {
    const output = Array.isArray(lines) && lines.length ? lines.join('\n') : null;
    return { output, skills: null, agents: null, tools: null, turns: null, durationMs: null, usage: null, costUsd: null, faults: [] };
  }
};
