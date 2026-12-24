// toolargs.mjs — `--assistant <id>` y `--provider` en las órdenes del CLI (spec 044, R51, R52). Responsabilidad
// ÚNICA: separarlos del resto de argumentos, que cada orden sigue validando como siempre.
// Razón de cambio: cómo se elige la herramienta desde el terminal.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

/** `{ args, assistant, provider }`, o `null` si falta el id o una opción se repite. */
export function splitToolArgs(list) {
  const args = [];
  const found = { assistant: undefined, provider: false };
  for (let i = 0; i < list.length; i += 1) {
    if (list[i] === '--provider') {
      if (found.provider) return null;
      found.provider = true;
    } else if (list[i] === '--assistant') {
      i += 1;
      if (found.assistant !== undefined || !list[i] || list[i].startsWith('-')) return null;
      found.assistant = list[i];
    } else args.push(list[i]);
  }
  return { args, ...found };
}

/** Las opciones que hay que pasar al CLI para repetir una elección hecha en el tablero. */
export function toolFlags({ assistant, provider }) {
  return [...(assistant ? ['--assistant', assistant] : []), ...(provider ? ['--provider'] : [])];
}
