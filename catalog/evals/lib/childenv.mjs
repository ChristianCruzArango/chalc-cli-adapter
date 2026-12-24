// childenv.mjs — entorno de los procesos hijos (spec 044, R53). Responsabilidad ÚNICA: decidir qué variables
// NO recibe lo que lanzan las evals (asistentes, comprobaciones, preparaciones, git): la key del proveedor y el
// contexto de un corredor de tests que esté por encima. Razón de cambio: qué variables son privadas.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

const PRIVATE = new Set(['CHALC_API_KEY', 'NODE_TEST_CONTEXT']);

/** Copia de `env` sin las variables privadas. En Windows los nombres no distinguen mayúsculas. */
export function childEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !PRIVATE.has(name.toUpperCase())));
}

/** El valor de `key` sin distinguir mayúsculas (`Path` en Windows), o `''`. */
export function envValue(env, key) {
  const wanted = key.toUpperCase();
  const found = Object.entries(env ?? {}).find(([name]) => name.toUpperCase() === wanted);
  return typeof found?.[1] === 'string' ? found[1] : '';
}
