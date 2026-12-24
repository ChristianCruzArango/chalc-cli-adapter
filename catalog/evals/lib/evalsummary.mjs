// Spec 044, R19 y R22c. Datos visibles de una eval ya validada, sin encargos, rúbricas ni preparación.
const FIELDS = ['kind', 'skill', 'agent', 'used', 'tool', 'called', 'path', 'text', 'pattern', 'run', 'exit', 'max', 'seconds'];
const MAX_CHECKS = 64;

export function briefText(value) {
  return typeof value === 'string' && value.length > 240 ? value.slice(0, 240) + '…' : value;
}

// También se conserva en el intento para poder interpretarlo aunque luego cambie la eval.
export function checkInfo(check) {
  const info = {};
  for (const key of FIELDS) {
    if (Object.hasOwn(check, key)) info[key] = briefText(check[key]);
  }
  return info;
}

export function evalInfo(value) {
  const info = { label: briefText(value.name), cases: value.cases.length, trials: value.trials ?? 1,
    baseline: value.baseline === true, checks: [] };
  const seen = new Set();
  for (const entry of value.cases) {
    for (const check of entry.checks) {
      const fields = checkInfo(check);
      const key = JSON.stringify(fields);
      if (seen.has(key)) continue;
      if (seen.size === MAX_CHECKS) return { ...info, truncated: true };
      seen.add(key);
      info.checks.push(fields);
    }
  }
  return info;
}
