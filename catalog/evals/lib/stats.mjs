// stats.mjs — estadística de casos y comparación con línea base (spec 044, R18).
// Responsabilidad ÚNICA: calcular pass@k insesgado, pass^k, estadísticas agregadas por caso
// (excluyendo fallos de entorno y no soportados) y comprobaciones que no discriminan.
// Razón de cambio: métricas estadísticas de evaluación.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

const validCounts = (n, c, k) => (
  Number.isInteger(n) && n > 0
  && Number.isInteger(c) && c >= 0 && c <= n
  && Number.isInteger(k) && k >= 1
);

/**
 * Estimador insesgado `pass@k = 1 - C(n - c, k) / C(n, k)` calculado en forma de producto
 * estable para cualquier `n` (cada factor está en (0, 1]). Devuelve `null` si `k > n` o `n <= 0`.
 */
export function passAtK(n, c, k) {
  if (!validCounts(n, c, k) || k > n) return null;
  if (c === 0) return 0;
  if (n - c < k) return 1;
  let missProb = 1;
  for (let i = 0; i < k; i += 1) {
    missProb *= (n - c - i) / (n - i);
  }
  return 1 - missProb;
}

/**
 * Probabilidad `pass^k = (c / n)^k` de aprobar `k` intentos consecutivos.
 * Devuelve `null` si no hay intentos válidos (`n <= 0`).
 */
export function passPowK(n, c, k) {
  if (!validCounts(n, c, k)) return null;
  return (c / n) ** k;
}

/**
 * Calcula las estadísticas de un caso a partir de sus resultados (`pass`, `fail`, `env-error`, `unsupported`).
 * Solo cuentan `pass` y `fail`; sin intentos válidos las tasas son `null` (desconocido ≠ 0).
 */
export function caseStats(outcomes, k = 1) {
  let passed = 0;
  let failed = 0;
  let envErrors = 0;
  for (const status of outcomes) {
    if (status === 'pass') passed += 1;
    else if (status === 'fail') failed += 1;
    else if (status === 'env-error') envErrors += 1;
  }
  const trials = passed + failed;
  return {
    trials,
    passed,
    envErrors,
    passRate: trials > 0 ? passed / trials : null,
    passAtK: passAtK(trials, passed, k),
    passPowK: passPowK(trials, passed, k),
    flaky: passed > 0 && passed < trials
  };
}

/**
 * Devuelve los ids de comprobaciones que pasan en todos los intentos CON y SIN la personalización.
 * Sin intentos en cualquiera de las dos variantes devuelve lista vacía.
 */
export function nonDiscriminating(withTrials, withoutTrials) {
  // Autocontenida para poder usar la misma función en el tablero.
  // Devuelve los ids de comprobaciones que pasaron en TODOS los intentos de `trials` (preservando el orden del primero).
  function passedInAll(trials) {
    let ids = trials[0].filter((r) => r.status === 'pass').map((r) => r.id);
    for (let i = 1; i < trials.length && ids.length; i += 1) {
      const passed = new Set(trials[i].filter((r) => r.status === 'pass').map((r) => r.id));
      ids = ids.filter((id) => passed.has(id));
    }
    return ids;
  }
  if (!Array.isArray(withTrials) || !withTrials.length || !Array.isArray(withoutTrials) || !withoutTrials.length) {
    return [];
  }
  const withAll = passedInAll(withTrials);
  const withoutAll = new Set(passedInAll(withoutTrials));
  return withAll.filter((id) => withoutAll.has(id));
}
