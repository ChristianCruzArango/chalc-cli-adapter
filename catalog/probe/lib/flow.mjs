// flow.mjs — ejecutar una sonda de interfaz (spec 049, R2). Responsabilidad ÚNICA: recorrer un flujo en su propia
// pestaña, con plazo, y traer en qué difiere y su captura. Razón de cambio: cómo se recorre un flujo.
//
// Este archivo lo emite chalc dentro de `.chalc/probe/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Recibe una sesión ya abierta (la real, o una de mentira en los tests): aquí no se lanza ningún navegador. Cada
// flujo va en un contexto nuevo —sin cookies ni datos de otro—, así que su resultado no depende del orden.

import { goTo, runCheck, runStep } from './flowsteps.mjs';
import { POLL_MS, reasonOf, within } from './wait.mjs';

export const FLOW_TIMEOUT_MS = 30000;
export const STEP_TIMEOUT_MS = 5000;
export const SHOT_TIMEOUT_MS = 5000;
const VIEW = Object.freeze({ width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

async function openTab(session) {
  const { browserContextId } = await session.send('Target.createBrowserContext', {});
  const { targetId } = await session.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await session.send('Target.attachToTarget', { targetId, flatten: true });
  const tab = {
    send: (method, params) => session.send(method, params, sessionId),
    close: () => session.send('Target.disposeBrowserContext', { browserContextId })
  };
  await tab.send('Page.enable', {});
  await tab.send('Emulation.setDeviceMetricsOverride', VIEW);
  return tab;
}

// Los pasos hasta el primero que falle y, si todos salieron, las comprobaciones. Devuelve las diferencias.
async function walk(tab, probe, { left, stepMs, pollMs, late, allowRemote }) {
  const wait = () => ({ timeoutMs: Math.min(stepMs, left()), loadMs: left(), pollMs, base: probe.url, allowRemote });
  const unloaded = await goTo(tab, probe.url, { timeoutMs: left(), pollMs });
  if (unloaded) return [unloaded];
  for (const [index, step] of probe.steps.entries()) {
    if (left() <= 0) return [late];
    const failed = await runStep(tab, step, wait());
    if (failed) return [{ ...failed, what: `step ${index + 1}: ${failed.what}` }];
  }
  const mismatches = [];
  for (const check of probe.expect) {
    if (left() <= 0) return [...mismatches, late];
    const failed = await runCheck(tab, check, wait());
    if (failed) mismatches.push(failed);
  }
  return mismatches;
}

// La captura de lo que haya en pantalla, o null: que falte no cambia lo que dijo el flujo.
async function capture(tab, timeoutMs) {
  try {
    const { data } = await within(tab.send('Page.captureScreenshot', { format: 'png' }), timeoutMs);
    return data ? Buffer.from(data, 'base64') : null;
  } catch { return null; }
}

/**
 * Ejecuta la sonda `probe` sobre `session`. Devuelve { name, kind, req, ok, mismatches, screenshot }, con la captura
 * como Buffer PNG (o null si no se pudo tomar): dónde se guarda lo decide quien llama. Nunca lanza.
 */
export async function runFlow(session, probe, { timeoutMs = FLOW_TIMEOUT_MS, stepMs = STEP_TIMEOUT_MS, shotMs = SHOT_TIMEOUT_MS, pollMs = POLL_MS, allowRemote = false, now = Date.now } = {}) {
  const end = now() + timeoutMs;
  const left = () => end - now();
  const late = { what: 'timeout', expected: 'end', actual: `no end in ${timeoutMs} ms` };
  let tab = null;
  let mismatches;
  try {
    tab = await within(openTab(session), timeoutMs);
    mismatches = await walk(tab, probe, { left, stepMs, pollMs, late, allowRemote });
  } catch (error) { mismatches = [{ what: 'browser', expected: 'response', actual: reasonOf(error) }]; }
  const screenshot = tab && await capture(tab, shotMs);
  if (tab) await within(tab.close(), shotMs).catch(() => {});
  return { name: probe.name, kind: 'ui', req: probe.req, ok: mismatches.length === 0, mismatches, screenshot };
}
