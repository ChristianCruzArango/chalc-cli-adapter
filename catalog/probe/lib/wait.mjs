// wait.mjs — esperar con plazo (spec 049, R2). Responsabilidad ÚNICA: que ninguna espera de un flujo quede abierta
// ni sea a ciegas. Razón de cambio: cómo se espera a una página.
//
// Este archivo lo emite chalc dentro de `.chalc/probe/lib/`. No edites aquí: se regenera al equipar el repo.

export const POLL_MS = 100;
const MAX_SHOWN = 200;

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const lateText = (timeoutMs) => `no response in ${timeoutMs} ms`;

/** Texto que llegó de la página, listo para guardarse y mostrarse: sin caracteres de control y recortado. */
export function clip(text) {
  const clean = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ');
  return clean.length > MAX_SHOWN ? `${clean.slice(0, MAX_SHOWN)}…` : clean;
}

/** Un error en una línea: el navegador añade a los suyos la pila de la página. */
export const reasonOf = (error) => clip(String(error?.message || error).split('\n')[0]);

/** Lo que resuelva `promise`, o un error si tarda más de `timeoutMs`. */
export function within(promise, timeoutMs) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(lateText(timeoutMs))), timeoutMs); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * Repite `attempt()` → { ok, … } hasta que se cumpla o venza el plazo, y devuelve lo último que vio. Un intento que
 * lanza cuenta como «todavía no»: mientras la página navega, el navegador rechaza lo que se le pregunta.
 */
export async function until(attempt, { timeoutMs, pollMs = POLL_MS }) {
  let last = { ok: false, actual: lateText(timeoutMs) };
  let over = false;
  const repeat = async () => {
    while (!over) {
      last = await attempt().catch((error) => ({ ok: false, actual: reasonOf(error) }));
      if (last.ok) return;
      await pause(pollMs);
    }
  };
  await within(repeat(), timeoutMs).catch(() => {});
  over = true;
  return last;
}
