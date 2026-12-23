// lib/toolversion.mjs — qué versión de una herramienta toca según el Node en uso (spec 047, R3).
// Responsabilidad ÚNICA: elegir una entrada de una lista de versiones.
// Razón de cambio: el criterio con que se elige la versión.
//
// La lista es dato del catálogo (`catalog/tools/*.json`) y va de más nueva a más vieja; cada entrada dice
// el major de Node que exige. Una herramienta instalada sin versión trae «la última», que puede llevar
// días publicada o no arrancar en el Node de la persona: Stryker 10 exige Node 22 y chalc admite Node 20.
//
// Puro: no lee disco ni `process`. Quien conoce el Node en uso es quien llama.

// El major de una versión de Node, con o sin la «v» inicial. Ilegible → NaN, que no cumple ningún mínimo.
const majorOf = (nodeVer) => Number.parseInt(String(nodeVer).replace(/^v/, ''), 10);

// La primera entrada cuyo Node mínimo cumple el Node dado. Si ninguna encaja, la más vieja: es la que más
// probabilidades tiene de arrancar, y el comando nunca queda sin versión. Sin lista no hay versión.
export function pickToolVersion(versions, nodeVer) {
  const list = versions || [];
  if (!list.length) return '';
  const major = majorOf(nodeVer);
  return (list.find((entry) => major >= entry.node) || list[list.length - 1]).tag;
}

// Un valor de la tabla con sus marcadores `{version:<id>}` cambiados por la etiqueta de esa entrada de la lista
// (spec 048, R6): así el número se escribe una sola vez aunque lo usen varios casos. Un id que no existe deja el
// hueco vacío, nunca el marcador crudo. Solo toca los campos de texto; lo demás pasa tal cual. `value` es un
// bloque (objeto): quien llama ya descartó los valores de texto.
export function fillVersions(value, versions) {
  const tagOf = (id) => (versions || []).find((entry) => entry.id === id)?.tag ?? '';
  const filled = {};
  for (const [key, field] of Object.entries(value)) {
    filled[key] = typeof field === 'string' ? field.replace(/\{version:(\w+)\}/g, (_, id) => tagOf(id)) : field;
  }
  return filled;
}
