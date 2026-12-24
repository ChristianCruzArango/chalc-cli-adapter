// DOM simulado compartido por las pruebas del tablero de evals (spec 044, R22–R24).
import assert from 'node:assert/strict';
import { pageHtml } from '../../catalog/live/lib/page.mjs';

const token = '0123456789abcdef'.repeat(4);

// El script es el de la página emitida. Solo se sustituyen el DOM, el reloj y la red.
export function client(lang, view, respond, prompt = () => '2') {
  const panel = node('section');
  const chip = node('div');
  let stateText = '';
  function node(tag) {
    assert.match(tag, /^[a-z][a-z0-9-]*$/, 'createElement exige un nombre de elemento válido');
    return {
      tag, style: {}, children: [],
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(...nodes) { this.children = nodes; },
      addEventListener(event, fn) { this[event] = fn; },
      setAttribute(name, value) { (this.attributes ??= {})[name] = String(value); },
      set innerHTML(_) { assert.fail('HTML'); }
    };
  }
  const document = {
    createElement: node, getElementById: (id) => id === 'evals' ? panel : id === 'agent' ? chip : node('div'),
    querySelector: (selector) => selector === 'meta[name="chalc-token"]' ? { getAttribute: () => token } : null
  };
  const calls = [];
  const fetch = async (url, init) => {
    if (url === '/state.json') return { text: async () => stateText };
    const body = init.body && JSON.parse(init.body);
    calls.push([url, body]);
    if (body) {
      assert.equal(init.method, 'POST');
      assert.equal(init.headers['x-chalc-token'], token);
      assert.equal(init.headers['content-type'], 'application/json');
    }
    const { status = 200, data } = respond(url, body);
    return { ok: status < 400, status, json: async () => data };
  };
  const page = pageHtml(lang, token);
  const script = page.match(/<script>([\s\S]*)<\/script>/)[1];
  const make = new Function('document', 'fetch', 'window', 'setInterval', script + '\nreturn (v) => { lastView = v; return evals(v); };');
  let refresh;
  const render = make(document, fetch, { prompt }, (fn) => { refresh = fn; });
  render(view);
  const nodes = (root = panel) => {
    const flat = [root];
    for (const item of flat) flat.push(...item.children);
    return flat;
  };
  const button = (name) => nodes().find((n) => n.tag === 'button' && n.textContent === name);
  return {
    panel, chip, nodes, render, calls, button, refresh, poll: (data) => { stateText = JSON.stringify(data); return refresh(); },
    click: (name) => { const b = button(name); assert.ok(b, name); return b.click(); },
    text: (root) => nodes(root).map((n) => n.textContent).join(' ')
  };
}
