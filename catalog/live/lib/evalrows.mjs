// evalrows.mjs — las filas del detalle de una corrida, sin DOM (spec 044, R41).
// Responsabilidad ÚNICA: convertir los intentos en una fila por expectativa o comprobación (con, sin,
// etiqueta y evidencia), agrupar el diagnóstico y nombrar cada comprobación en lenguaje llano.
// Razón de cambio: cómo se explica una corrida.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.
//
// Estas funciones viajan DENTRO de la página (`page-eval-detail.mjs` las inserta con `toString()`): no
// importan nada y solo se llaman entre sí por su nombre.

/** El resultado de un lado: `pass`, `fail`, `mixed` (varía entre intentos) o `null` (sin medir). */
export function sideResult(statuses) {
  if (!statuses.length) return null;
  if (statuses.every(status => status === 'pass')) return 'pass';
  return statuses.every(status => status === 'fail') ? 'fail' : 'mixed';
}

/** La etiqueta de una fila: `gain`, `same`, `never`, `worse`, `flaky`, `unmet` (falla y no hay base) o `null`. */
export function rowTag(current, baseline) {
  if (current === 'mixed') return 'flaky';
  if (current === 'fail' && !baseline) return 'unmet';
  if (current === 'fail') return baseline === 'pass' ? 'worse' : 'never';
  if (current !== 'pass') return null;
  if (baseline === 'pass') return 'same';
  return baseline === 'fail' ? 'gain' : null;
}

/** Una fila por expectativa o comprobación de cada caso, en el orden en que aparecen. */
export function resultRows(trials) {
  const groups = new Map();
  for (const trial of Array.isArray(trials) ? trials : []) {
    if (trial?.outcome !== 'pass' && trial?.outcome !== 'fail') continue;
    if (trial.variant !== 'with' && trial.variant !== 'without') continue;
    for (const result of Array.isArray(trial.results) ? trial.results : []) {
      if (result?.status !== 'pass' && result?.status !== 'fail') continue;
      const key = JSON.stringify([trial.case, result.id]);
      if (!groups.has(key)) groups.set(key, { check: result, case: trial.case, with: [], without: [], evidence: {} });
      const group = groups.get(key);
      group[trial.variant].push(result.status);
      if (typeof result.detail === 'string' && result.detail) group.evidence[trial.variant] ??= result.detail;
    }
  }
  return [...groups.values()].map((group) => {
    const current = sideResult(group.with);
    const baseline = sideResult(group.without);
    const { id, kind, text } = group.check;
    const row = { id, kind, case: group.case, with: current, without: baseline, tag: rowTag(current, baseline), evidence: group.evidence };
    if (kind === 'expectation' && typeof text === 'string') row.text = text;
    else row.check = group.check;
    return row;
  });
}

/** Un grupo por etiqueta con su recuento, de lo más grave a lo que funciona. */
export function diagnosisGroups(rows) {
  return ['worse', 'never', 'unmet', 'flaky', 'same', 'gain']
    .map(tag => ({ tag, count: rows.filter(row => row.tag === tag).length, total: rows.length }))
    .filter(group => group.count);
}

/** El nombre legible de una comprobación («Usa la skill x»); nunca su id. */
export function checkLabel(check, names) {
  const detail = typeof check.detail === 'string' ? check.detail : '';
  const fields = { skill: detail, agent: detail, tool: detail, path: detail, text: detail, pattern: detail, ...check };
  const anything = check.kind === 'output-matches' && (!fields.pattern || fields.pattern === '\\S');
  const negative = check.used === false || check.called === false;
  const key = anything ? 'response' : (negative ? 'no-' : '') + check.kind;
  const template = Object.hasOwn(names, key) ? names[key] : names.other;
  const missing = Array.from(template.matchAll(/\{(\w+)\}/g)).some(match => !fields[match[1]] && fields[match[1]] !== 0);
  return missing ? names.other : template.replace(/\{(\w+)\}/g, (_, field) => String(fields[field]));
}
