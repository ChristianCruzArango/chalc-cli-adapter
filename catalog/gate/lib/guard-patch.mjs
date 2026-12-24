// guard-patch.mjs — qué archivos toca un parche de Codex (spec 050, R16). Responsabilidad ÚNICA: sacar las rutas de
// las cabeceras de un parche `*** Begin Patch`. Razón de cambio: ese formato. Puro.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// El parche es un dato no confiable: lo escribe el modelo al que se vigila. Dentro de un `Update File` una línea con
// espacio delante es contexto; fuera de él, Codex acepta una cabecera sangrada, así que ahí también cuenta. Lo que
// empieza por `+` o `-` es siempre contenido. Con `s`, el punto cubre también `\r` y U+2028: un separador raro dentro
// de la ruta no puede esconder la cabecera.

const HEADER = /^\*\*\* (?:(Update|Add|Delete) File|Move to): (.+)$/s;

/** Las rutas que cambia, añade, borra o a las que mueve `text`, sin repetir y en orden. */
export function patchPaths(text) {
  const paths = new Set();
  let updating = false;
  for (const raw of text.split('\n')) {
    const header = HEADER.exec((updating ? raw : raw.trimStart()).trimEnd());
    if (!header) continue;
    // `Move to` no lleva operación: solo aparece dentro de un `Update File`, que sigue abierto.
    if (header[1]) updating = header[1] === 'Update';
    paths.add(header[2]);
  }
  return [...paths];
}
