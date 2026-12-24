// evalview.mjs — decisiones de presentación de la sección Evals, sin DOM (spec 044, R41).
// Responsabilidad ÚNICA: decir qué se muestra (grupo, estado, color, acción principal, aporte y tiempo
// relativo) a partir de los datos del estado. Razón de cambio: los criterios de lectura del tablero.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.
//
// Estas funciones viajan DENTRO de la página (`page-eval-cards.mjs` las inserta con `toString()`): no
// importan nada y solo se llaman entre sí por su nombre. Así el navegador corre exactamente lo probado.

/** Las tarjetas por tipo, en orden fijo y solo con los tipos presentes. */
export function groupByKind(items) {
  const order = ['skill', 'agent', 'instructions', 'mcp', 'command', 'hook'];
  return order
    .map(kind => ({ kind, items: items.filter(item => item.kind === kind) }))
    .filter(group => group.items.length);
}

/**
 * Lo que se cumplió con y sin el elemento. Cuenta expectativas; si la corrida no tiene ninguna, cuenta
 * las comprobaciones automáticas. Solo intentos medidos: sin datos devuelve `null` (desconocido ≠ 0 %).
 */
export function criteriaOf(trials) {
  const sides = { expectations: null, checks: null };
  for (const key of Object.keys(sides)) sides[key] = { with: { passed: 0, total: 0 }, without: { passed: 0, total: 0 } };
  for (const trial of Array.isArray(trials) ? trials : []) {
    if (trial?.outcome !== 'pass' && trial?.outcome !== 'fail') continue;
    if (trial.variant !== 'with' && trial.variant !== 'without') continue;
    for (const result of Array.isArray(trial.results) ? trial.results : []) {
      if (result?.status !== 'pass' && result?.status !== 'fail') continue;
      const side = sides[result.kind === 'expectation' ? 'expectations' : 'checks'][trial.variant];
      side.total++;
      if (result.status === 'pass') side.passed++;
    }
  }
  const total = (counts) => counts.with.total + counts.without.total;
  const source = total(sides.expectations) ? 'expectations' : 'checks';
  return total(sides[source]) ? { source, ...sides[source] } : null;
}

/** Tasas con y sin el elemento y la diferencia en puntos; `null` si no se midió el lado «con». */
export function gainOf(criteria) {
  const rate = (side) => (side?.total > 0 ? side.passed / side.total : null);
  const current = rate(criteria?.with);
  if (current === null) return null;
  const baseline = rate(criteria.without);
  return { with: current, without: baseline, delta: baseline === null ? null : Math.round(100 * (current - baseline)) };
}

/** El color de un resultado: `ok`, `warn`, `fail` o `mute` (sin datos). */
export function toneOf(gain) {
  if (!gain) return 'mute';
  if (gain.with < 0.5 || gain.delta < 0) return 'fail';
  if (gain.with >= 0.8 && (gain.delta === null || gain.delta >= 10)) return 'ok';
  return 'warn';
}

/** El estado de una corrida para su pastilla. */
export function runState(run) {
  if (run.status === 'running' || run.status === 'cancelled') return run.status;
  if (run.status === 'failed') return 'env-error';
  const verdict = run.diagnosis?.verdict;
  if (verdict === 'pass' || verdict === 'fail' || verdict === 'env-error') return verdict;
  if (verdict) return 'unmeasured';
  if (Number.isFinite(run.passRate)) return run.passRate === 1 ? 'pass' : 'fail';
  return typeof run.envError === 'string' ? 'env-error' : 'unmeasured';
}

/** Estado, color y acción principal (`author | review | run | improve | view`) de una tarjeta. */
export function cardState(item, starting) {
  const run = item.lastRun;
  const busy = (state) => ({ state, tone: 'ink', action: null });
  if (starting) return busy('starting');
  if (run?.status === 'running') return busy('running');
  if ([item.ai, item.optimize].some(job => job?.status === 'running')) return busy('working');
  const idle = (state, action = 'run', tone = 'mute') => ({ state, tone, action });
  if (!item.evalFiles?.length) return idle('none', item.proposals?.length ? 'review' : 'author');
  if (!run) return idle('untested');
  if (run.status === 'cancelled') return idle('cancelled');
  const gain = gainOf(run.criteria);
  const result = runState(run);
  if (result === 'env-error') return idle('error', 'run', 'warn');
  if (!gain && result === 'pass') return idle('pass', 'run', 'ok');
  if (!gain && result === 'fail') return idle('fail', run.id ? 'improve' : 'run', 'fail');
  if (!gain) return idle('unmeasured');
  const edited = (item.candidates || []).some(n => item.candidateChanges?.[n] > 0);
  const action = edited ? 'view' : result === 'fail' && run.id ? 'improve' : 'run';
  return { state: 'measured', tone: toneOf(gain), action, gain };
}

/** «hace 5 min», «hace 2 h», «hace 3 d»; sin fecha legible, `—`. */
export function relativeTime(iso, now, w) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '—';
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return w.justNow;
  const hours = Math.floor(minutes / 60);
  const amount = hours < 1 ? minutes + ' ' + w.min : hours < 24 ? hours + ' ' + w.h : Math.floor(hours / 24) + ' ' + w.d;
  return w.ago.replace('{t}', amount);
}
