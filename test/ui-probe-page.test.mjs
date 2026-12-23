// Spec 049 (sondas de interfaz), A3 — lo que corre DENTRO de la página (R2): texto fijo que recibe el selector y
// los valores como datos. Aquí se evalúa la expresión que se manda, con un DOM de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inPage } from '../catalog/probe/lib/page.mjs';

// ── un DOM mínimo ─────────────────────────────────────────────────────────────────────────────────
const BOX = { x: 10, y: 20, width: 100, height: 40 };
class Field {
  constructor(tag, { type = 'text', value = '', rect = BOX, style = {}, text = '', children = [], disabled = false, readOnly = false, accepts = () => true } = {}) {
    Object.assign(this, { tagName: tag.toUpperCase(), type, rect, style: { display: 'block', visibility: 'visible', opacity: '1', ...style }, innerText: text, textContent: text, children, disabled, readOnly, accepts, log: [] });
    this.stored = value;
  }
  get value() { return this.stored; }
  set value(next) { this.log.push('setter nativo'); this.stored = this.accepts(next) ? next : ''; }
  getBoundingClientRect() { return this.rect; }
  getClientRects() { return this.rect.width ? [this.rect] : []; }
  scrollIntoView(options) { this.log.push(['scroll', options.behavior]); }
  focus() { this.log.push('focus'); }
  matches(selector) { assert.equal(selector, ':disabled'); return this.disabled; }
  contains(other) { return other === this || this.children.includes(other); }
  dispatchEvent(event) { this.log.push(`${event.type}:${event.bubbles}:${this.stored}`); return true; }
}
class FakeEvent { constructor(type, { bubbles }) { this.type = type; this.bubbles = bubbles; } }

function run(expression, { found = {}, all = [], top = null, href = 'http://localhost/x', readyState = 'complete' } = {}) {
  const asked = [];
  const document = {
    readyState,
    querySelectorAll(selector) { asked.push(selector); if (selector === '<<') throw new SyntaxError('not a valid selector'); return found[selector] || []; },
    body: { querySelectorAll: () => all }, elementFromPoint: (x, y) => { asked.push([x, y]); return top; }
  };
  const value = new Function('document', 'location', 'getComputedStyle', 'Event', `return ${expression}`)(document, { href }, (el) => el.style, FakeEvent);
  return { value, asked };
}
const hidden = (extra = {}) => new Field('p', { rect: { x: 0, y: 0, width: 0, height: 0 }, ...extra });

test('R2: el selector y los valores viajan como datos: nada de lo que lleven se ejecuta', () => {
  globalThis.pwned = 0;
  const nasty = ['"); globalThis.pwned = 1; ("', "'); globalThis.pwned = 1; ('", '</script><script>globalThis.pwned = 1</script>', '${globalThis.pwned = 1}', '`+(globalThis.pwned = 1)+`', 'a\nb\r\nc\\', '\u2028\u2029', '*/ globalThis.pwned = 1 /*'];
  for (const text of nasty) {
    const field = new Field('input');
    const out = run(inPage('fill', text, text), { found: { [text]: [field] } });
    assert.deepEqual([out.value, out.asked, field.value], ['', [text], text], text);
  }
  assert.equal(globalThis.pwned, 0);
  delete globalThis.pwned;
});

test('R2: look cuenta lo que casa y lee el primero que se ve', () => {
  const seen = new Field('p', { text: '  Hola \n mundo ', value: 'v' });
  assert.deepEqual(run(inPage('look', '.a'), { found: { '.a': [hidden({ text: 'no' }), seen, new Field('p', { text: 'otro' })] } }).value, { count: 3, visible: true, text: 'Hola mundo', value: 'v' });
  assert.deepEqual(run(inPage('look', '.a')).value, { count: 0, visible: false, text: '', value: '' });
  assert.deepEqual(run(inPage('look', '.a'), { found: { '.a': [hidden({ text: 'oculto' })] } }).value, { count: 1, visible: false, text: 'oculto', value: '' });
  assert.throws(() => run(inPage('look', '<<')), /not a valid selector/);
});

test('R2: no se ve lo que no ocupa sitio, no se pinta o es transparente', () => {
  const cases = [{ rect: { ...BOX, width: 0 } }, { rect: { ...BOX, height: 0 } }, { style: { display: 'none' } }, { style: { visibility: 'hidden' } }, { style: { opacity: '0' } }];
  for (const extra of cases) assert.equal(run(inPage('look', '.a'), { found: { '.a': [new Field('p', extra)] } }).value.visible, false, JSON.stringify(extra));
});

test('R2: `text=` busca el elemento más interno con ese texto visible', () => {
  const inner = new Field('span', { text: ' Guardar  cliente ' });
  const button = new Field('button', { text: 'Guardar cliente', children: [inner] });
  const out = run(inPage('look', 'text=Guardar cliente'), { all: [button, inner, new Field('p', { text: 'Guardar cliente ya' })] });
  assert.deepEqual([out.value.count, out.asked], [1, []]);
});

test('R2: progress dice por dónde va la carga', () => {
  for (const readyState of ['loading', 'complete']) assert.equal(run(inPage('progress'), { readyState }).value, readyState);
});

test('R2: address dice en qué dirección está la página', () => {
  assert.equal(run(inPage('address'), { href: 'http://localhost/clientes' }).value, 'http://localhost/clientes');
});

test('R2: fill usa el setter nativo aunque el framework tape `value`, y avisa con input y change', () => {
  const field = new Field('input');
  // React define `value` en el propio nodo para enterarse de quién lo cambia: así no se entera de nada.
  Object.defineProperty(field, 'value', { get() { return this.stored; }, set() { this.log.push('setter tapado'); } });
  assert.equal(run(inPage('fill', '#a', 'Ana'), { found: { '#a': [field] } }).value, '');
  assert.deepEqual(field.log, ['focus', 'setter nativo', 'input:true:Ana', 'change:true:Ana']);
  const cleared = new Field('textarea', { value: 'algo' });
  assert.equal(run(inPage('fill', '#a', ''), { found: { '#a': [cleared] } }).value, '', 'vaciar un campo vale');
  assert.equal(cleared.value, '');
});

test('R2: fill dice por qué no puede escribir', () => {
  const cases = [[[], 'not found'], [[hidden()], 'not visible'], [[new Field('input', { disabled: true })], 'disabled'], [[new Field('input', { readOnly: true })], 'not editable'], [[new Field('div')], 'not editable'],
    [[new Field('select', { accepts: () => false })], 'value not accepted'],
    ...['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'image'].map((type) => [[new Field('input', { type })], 'not editable'])];
  for (const [els, problem] of cases) {
    assert.equal(run(inPage('fill', '#a', 'x'), { found: { '#a': els } }).value, problem);
    for (const el of els) assert.equal(el.log.some((entry) => /^(input|change):/.test(entry)), false, 'no avisa de lo que no escribió');
  }
  for (const [tag, type] of [['select', 'select-one'], ['textarea', 'textarea'], ['input', 'email']]) assert.equal(run(inPage('fill', '#a', 'x'), { found: { '#a': [new Field(tag, { type })] } }).value, '');
});

test('R2: aim da el centro de lo que se puede pulsar, o por qué no se puede', () => {
  const child = new Field('span');
  const button = new Field('button', { children: [child] });
  for (const top of [button, child]) assert.deepEqual(run(inPage('aim', '#a'), { found: { '#a': [button] }, top }), { value: { problem: '', x: 60, y: 40 }, asked: ['#a', [60, 40]] });
  assert.deepEqual(button.log[0], ['scroll', 'instant'], 'se trae a la vista sin animación');
  const veil = new Field('div');
  const problems = [[[], null, 'not found'], [[hidden()], null, 'not visible'], [[new Field('button', { disabled: true })], null, 'disabled'], [[button], veil, 'covered by <div>'], [[button], null, 'out of view']];
  for (const [els, top, problem] of problems) assert.equal(run(inPage('aim', '#a'), { found: { '#a': els }, top }).value.problem, problem);
});

test('R2: fill no escribe en una página que ya no es de esta máquina, salvo que se hayan aceptado las de fuera', () => {
  const outside = ['https://example.com/login', 'http://localhost.evil.test/', 'http://localhost@evil.test/', 'http://localhost:80@evil.test/', 'http://127.0.0.1.evil.test/', 'http://evil.test/?u=http://localhost/', 'ftp://localhost/', 'data:text/html,x'];
  for (const href of outside) {
    const field = new Field('input');
    assert.equal(run(inPage('fill', '#a', 'secreto'), { found: { '#a': [field] }, href }).value, 'left this machine', href);
    assert.deepEqual(field.log, [], href);
    assert.equal(field.value, '', href);
  }
  const allowed = new Field('input');
  assert.equal(run(inPage('fill', '#a', 'x', true), { found: { '#a': [allowed] }, href: 'https://example.com/login' }).value, '');
  assert.equal(allowed.value, 'x');
});

test('R2: fill escribe en cualquier dirección de esta máquina', () => {
  const inside = ['http://localhost', 'http://localhost/', 'https://LOCALHOST:3000/a?b#c', 'http://127.0.0.1:8080/x', 'http://[::1]:5173/', 'http://localhost?x=1', 'http://localhost#a', 'file:///tmp/a.html', 'about:blank'];
  for (const href of inside) assert.equal(run(inPage('fill', '#a', 'Ana'), { found: { '#a': [new Field('input')] }, href }).value, '', href);
});
