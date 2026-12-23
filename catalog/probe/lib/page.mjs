// page.mjs — lo que un flujo hace DENTRO de la página (spec 049, R2). Responsabilidad ÚNICA: buscar un elemento y
// leerlo, escribir en él o decir dónde pulsarlo. Razón de cambio: qué se le pregunta a una página.
//
// Este archivo lo emite chalc dentro de `.chalc/probe/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Estas funciones NO corren en Node: se envían como TEXTO FIJO al navegador, así que solo pueden usar lo que hay en
// una página y llamarse entre ellas. El selector y los valores de la sonda van aparte, como literales de JSON: son
// datos, y nada de lo que lleven dentro (comillas, `</script>`, `${}`) puede ejecutarse.

/* global document, location, getComputedStyle, Event */

function tidy(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

// Lo que casa con `selector`: CSS, o `text=…` para el elemento más interno con exactamente ese texto.
function matches(selector) {
  if (!selector.startsWith('text=')) return [...document.querySelectorAll(selector)];
  const wanted = tidy(selector.slice(5));
  const says = (el) => tidy(el.textContent) === wanted;
  return [...document.body.querySelectorAll('*')].filter((el) => says(el) && ![...el.children].some(says));
}

function seen(el) {
  const box = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

// De los que casan, el primero que se ve; si ninguno se ve, el primero.
function pick(found) {
  return found.find(seen) || found[0];
}

// Por qué no se puede usar `el`, o ''.
function unusable(el) {
  if (!el) return 'not found';
  if (!seen(el)) return 'not visible';
  return el.matches(':disabled') ? 'disabled' : '';
}

function progress() {
  return document.readyState;
}

function address() {
  return String(location.href);
}

// ¿Sigue la página en esta máquina? Una app puede redirigir fuera, y ahí no se escribe ningún dato de la sonda.
function here() {
  return /^(?:https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)|file:|about:)/i.test(address());
}

function look(selector) {
  const found = matches(selector);
  const el = pick(found);
  return { count: found.length, visible: found.some(seen), text: el ? tidy(el.innerText ?? el.textContent) : '', value: String(el?.value ?? '') };
}

// Dónde pulsar: el centro del elemento, si lo que hay ahí es él o algo suyo. Un velo por encima recibiría el click.
function aim(selector) {
  const el = pick(matches(selector));
  const problem = unusable(el);
  if (problem) return { problem };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  // Un enlace partido en dos líneas tiene dos cajas, y el centro de las dos juntas puede caer fuera de ambas.
  const box = el.getClientRects()[0] || el.getBoundingClientRect();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const top = document.elementFromPoint(x, y);
  if (!top) return { problem: 'out of view' };
  return el.contains(top) ? { problem: '', x, y } : { problem: `covered by <${top.tagName.toLowerCase()}>` };
}

function editable(el) {
  const tag = el.tagName.toLowerCase();
  if (tag === 'select') return true;
  if (tag !== 'input' && tag !== 'textarea') return false;
  return !el.readOnly && !['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'image'].includes(el.type);
}

// `remote`: quien corre las sondas aceptó páginas de fuera (`--allow-remote`).
function fill(selector, value, remote) {
  if (!remote && !here()) return 'left this machine';
  const el = pick(matches(selector));
  const problem = unusable(el) || (editable(el) ? '' : 'not editable');
  if (problem) return problem;
  el.focus();
  // React tapa `value` en el propio nodo para saber quién lo cambia: con el setter del prototipo lo ve como si
  // lo hubiera escrito una persona. Vue y Angular solo necesitan los eventos.
  const native = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  if (native?.set) native.set.call(el, value);
  else el.value = value;
  // Una opción que no existe, o una fecha mal escrita: el campo se queda vacío.
  if (value !== '' && el.value === '') return 'value not accepted';
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return '';
}

const SOURCE = [tidy, matches, seen, pick, unusable, progress, address, here, look, aim, editable, fill].map(String).join('\n');

/** La expresión que llama en la página a `name` (`look`, `aim`, `fill`, `address` o `progress`) con `args` como datos. */
export const inPage = (name, ...args) => `(() => {\n${SOURCE}\nreturn ${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')});\n})()`;
