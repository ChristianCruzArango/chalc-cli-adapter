// flowsteps.mjs — cada paso y cada comprobación de un flujo, en órdenes del navegador (spec 049, R2). Responsabilidad
// ÚNICA: ejecutar uno y decir en qué difiere de lo esperado. Razón de cambio: qué significa un paso o una comprobación.
//
// Este archivo lo emite chalc dentro de `.chalc/probe/lib/`. No edites aquí: se regenera al equipar el repo.
//
// `tab` es la pestaña del flujo: { send(método, params) }. Nada espera a ciegas: se pregunta a la página
// hasta que se cumple o vence el plazo. Un paso o una comprobación que cumple devuelve null; si no, { what, expected, actual }.

import { inPage } from './page.mjs';
import { clip, reasonOf, until, within } from './wait.mjs';

// Lo que el navegador necesita de cada tecla. Con `text`, la tecla además escribe: es lo que envía un formulario.
const plain = (key, windowsVirtualKeyCode) => ({ key, code: key, windowsVirtualKeyCode });
const KEYS = {
  Enter: { ...plain('Enter', 13), text: '\r' }, Tab: plain('Tab', 9), Escape: plain('Escape', 27), Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  Backspace: plain('Backspace', 8), Delete: plain('Delete', 46), ArrowUp: plain('ArrowUp', 38), ArrowDown: plain('ArrowDown', 40), ArrowLeft: plain('ArrowLeft', 37), ArrowRight: plain('ArrowRight', 39),
  Home: plain('Home', 36), End: plain('End', 35), PageUp: plain('PageUp', 33), PageDown: plain('PageDown', 34)
};

// Llama a una función de `page.mjs` dentro de la página y devuelve lo que contestó.
async function ask(tab, name, ...args) {
  const { result, exceptionDetails } = await tab.send('Runtime.evaluate', { expression: inPage(name, ...args), returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
}

const differs = (what, expected, actual) => ({ what: clip(what), expected, actual: typeof actual === 'number' ? actual : clip(actual) });
const absence = (seen) => (seen.count ? 'not visible' : 'not found');
const tidy = (text) => text.replace(/\s+/g, ' ').trim();

/** La dirección absoluta de un `goto`, que puede ser relativa a la de su sonda. */
export function targetUrl(url, base) {
  try { return new URL(url, base).href; } catch { return url; }
}

/**
 * Carga `url` en la pestaña. Se le pregunta a la página si terminó en vez de esperar su aviso: un `goto` que solo
 * cambia el `#…` no avisa, y esa espera se quedaría con el aviso de la navegación siguiente.
 */
export async function goTo(tab, url, { timeoutMs, pollMs }) {
  const what = `goto ${url}`;
  const end = Date.now() + timeoutMs;
  const failed = await once(what, 'loaded', { timeoutMs, action: async () => {
    const { errorText } = await tab.send('Page.navigate', { url });
    if (errorText) throw new Error(errorText);
  } });
  if (failed) return failed;
  const page = await until(async () => { const state = await ask(tab, 'progress'); return { ok: state === 'complete', actual: state }; }, { timeoutMs: end - Date.now(), pollMs });
  return page.ok ? null : differs(what, 'loaded', page.actual);
}

async function mouseClick(tab, { x, y }) {
  await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
  for (const type of ['mousePressed', 'mouseReleased']) await tab.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}

async function pressKey(tab, name) {
  const { text, ...key } = KEYS[name];
  await tab.send('Input.dispatchKeyEvent', text ? { type: 'keyDown', ...key, text } : { type: 'rawKeyDown', ...key });
  await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}

// Hace `action` una sola vez, con plazo: repetir un click o una tecla sería otro paso.
async function once(what, expected, { action, timeoutMs }) {
  try { await within(action(), timeoutMs); return null; } catch (error) { return differs(what, expected, reasonOf(error)); }
}

const STEPS = {
  goto: (tab, step, wait) => goTo(tab, targetUrl(step.goto, wait.base), { timeoutMs: wait.loadMs, pollMs: wait.pollMs }),
  async click(tab, { click }, wait) {
    const what = `click ${click}`;
    const spot = await until(async () => {
      const found = await ask(tab, 'aim', click);
      return { ...found, ok: found.problem === '', actual: found.problem };
    }, wait);
    if (!spot.ok) return differs(what, 'clickable', spot.actual);
    return once(what, 'clickable', { action: () => mouseClick(tab, spot), timeoutMs: wait.timeoutMs });
  },
  async fill(tab, { fill, value }, wait) {
    const done = await until(async () => { const problem = await ask(tab, 'fill', fill, value, ...(wait.allowRemote ? [true] : [])); return { ok: problem === '', actual: problem }; }, wait);
    return done.ok ? null : differs(`fill ${fill}`, 'editable', done.actual);
  },
  press: (tab, { press }, wait) => once(`press ${press}`, 'pressed', { action: () => pressKey(tab, press), timeoutMs: wait.timeoutMs }),
  async wait(tab, { wait: selector }, wait) {
    const seen = await until(() => lookFor(tab, selector, visibility), wait);
    return seen.ok ? null : differs(`wait ${selector}`, 'visible', seen.actual);
  }
};

const visibility = (seen) => ({ ok: seen.visible, actual: absence(seen) });
const lookFor = async (tab, selector, judge) => judge(await ask(tab, 'look', selector));

// El texto cuenta si se VE: un aviso oculto en la página no se lo ha dicho a nadie.
function readsAs(check) {
  const matches = check.contains === undefined ? (text) => text === tidy(check.equals) : (text) => text.includes(tidy(check.contains));
  return (seen) => (seen.visible ? { ok: matches(seen.text), actual: seen.text } : visibility(seen));
}

// Cada comprobación: qué se espera, y cómo se juzga lo que se vio.
const CHECKS = {
  text: (check) => ({ expected: check.contains ?? check.equals, judge: readsAs(check) }),
  visible: () => ({ expected: 'visible', judge: visibility }),
  hidden: () => ({ expected: 'hidden', judge: (seen) => ({ ok: !seen.visible, actual: 'visible' }) }),
  value: ({ equals }) => ({ expected: equals, judge: (seen) => (seen.count ? { ok: seen.value === equals, actual: seen.value } : { ok: false, actual: 'not found' }) }),
  count: ({ equals }) => ({ expected: equals, judge: (seen) => ({ ok: seen.count === equals, actual: seen.count }) })
};

/**
 * Da un paso. `wait`: { timeoutMs, loadMs, pollMs, base, allowRemote }; `loadMs` es el plazo de una navegación y
 * `allowRemote` deja escribir en una página que ya no es de esta máquina.
 */
export function runStep(tab, step, wait) {
  return STEPS[Object.keys(STEPS).find((kind) => step[kind] !== undefined)](tab, step, wait);
}

/** Hace una comprobación, esperando a que se cumpla hasta `wait.timeoutMs`. */
export async function runCheck(tab, check, wait) {
  if (check.url !== undefined) {
    const at = await until(async () => { const url = await ask(tab, 'address'); return { ok: url.includes(check.url), actual: url }; }, wait);
    return at.ok ? null : differs('url', check.url, at.actual);
  }
  const kind = Object.keys(CHECKS).find((name) => check[name] !== undefined);
  const { expected, judge } = CHECKS[kind](check);
  const seen = await until(() => lookFor(tab, check[kind], judge), wait);
  return seen.ok ? null : differs(`${kind} ${check[kind]}`, expected, seen.actual);
}
