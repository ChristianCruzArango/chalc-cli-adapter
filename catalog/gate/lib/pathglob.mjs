// pathglob.mjs — comparar una ruta con patrones (spec 033, R1; spec 049, R8). Responsabilidad ÚNICA: decir si una
// ruta cae dentro de una lista de patrones. Razón de cambio: qué significa un patrón.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// PURO. Vive en el árbol del portón porque la guarda lo necesita y el portón no importa nada de fuera de sí mismo;
// el equipo (`.chalc/team/`) lo toma de aquí, para que un patrón signifique lo mismo en los dos sitios.

/** Una ruta o patrón en su forma canónica: con `/`, sin `./` delante ni `/` detrás. */
export const normalPath = (path) => String(path).trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');

// El patrón como expresión regular: `**` cruza carpetas, `*` no; todo lo demás es literal.
function globRegex(pattern) {
  const body = pattern.split('**').map((piece) => piece.split('*').map((text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*');
  return new RegExp(`^${body}$`);
}

/** ¿Cubre algún patrón de `patterns` a `file`? Un patrón sin comodín cubre esa ruta y lo que cuelga de ella. */
export function inScope(file, patterns) {
  const path = normalPath(file);
  return patterns.map(normalPath).some((pattern) => (pattern.includes('*') ? globRegex(pattern).test(path) : path === pattern || path.startsWith(`${pattern}/`)));
}
