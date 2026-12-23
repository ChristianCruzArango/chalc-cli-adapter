// lib/auditreport.mjs — leer el reporte JSON de una auditoría de dependencias (`npm audit --json`, y el de pnpm,
// que trae el mismo resumen). Responsabilidad ÚNICA: sacar cuántos avisos hay por severidad. Puro.
//
// Solo devuelve números: ningún texto del reporte (títulos, nombres de paquete) sale de aquí hacia la terminal.

export const SEVERITIES = Object.freeze(['critical', 'high', 'moderate', 'low']);

const isCount = (value) => Number.isInteger(value) && value >= 0;

function summaryOf(text) {
  try { return JSON.parse(text)?.metadata?.vulnerabilities; } catch { return null; }
}

/**
 * { critical, high, moderate, low } de un reporte, o null si no hay dato fiable. Un campo ausente cuenta cero;
 * uno que está pero no es un número de avisos anula la lectura: darlo por cero diría «sin avisos» sin saberlo.
 */
export function parseAudit(text) {
  const summary = summaryOf(text);
  const present = SEVERITIES.filter((key) => summary?.[key] !== undefined);
  if (!present.length || !present.every((key) => isCount(summary[key]))) return null;
  return Object.fromEntries(SEVERITIES.map((key) => [key, summary[key] ?? 0]));
}
