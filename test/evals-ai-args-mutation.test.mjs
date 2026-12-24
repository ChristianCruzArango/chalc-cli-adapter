// Spec 044, R30, R33, R34 y R43 (brief 44). Argumentos de las órdenes de IA y elección del contexto: cada opción vale solo
// en su orden, y lo que se junta para la IA respeta el presupuesto y no se repite. La IA es una función del test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { aiOptions } from '../catalog/evals/lib/aiargs.mjs';
import { gatherContext, parseContextReply } from '../catalog/evals/lib/contextpick.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const RUN = '20261223-120000-abcxyz';

// ── Argumentos ────────────────────────────────────────────────────────────────────────────────────
test('R30: cada orden admite sus opciones, en cualquier orden', () => {
  assert.deepEqual(aiOptions('author', ['x']), { id: 'x', yes: false });
  assert.deepEqual(aiOptions('author', ['x', '--context', 'a.md', '--yes', '--context', 'b-']), { id: 'x', yes: true, context: ['a.md', 'b-'] });
  assert.deepEqual(aiOptions('improve-ai', ['x', '--ai', '--run', RUN, '--yes']), { id: 'x', yes: true, runId: RUN });
  assert.deepEqual(aiOptions('optimize', ['x', '--iterations', '10', '--queries', '20']), { id: 'x', yes: false, n: 20, maxIterations: 10 });
  assert.deepEqual(aiOptions('optimize', ['x-', '--queries', '1', '--iterations', '1']), { id: 'x-', yes: false, n: 1, maxIterations: 1 });
  assert.deepEqual(aiOptions('queries', ['x', '--yes']), { id: 'x', yes: true });
});

test('R30: una opción de otra orden se rechaza', () => {
  const options = { author: ['--context', 'a.md'], 'improve-ai': ['--run', RUN], optimize: ['--iterations', '2'] };
  for (const action of ['author', 'improve-ai', 'optimize', 'queries']) {
    const base = action === 'optimize' ? ['x', '--queries', '1'] : ['x'];
    for (const [owner, option] of Object.entries(options)) {
      assert.equal(aiOptions(action, [...base, ...option]) !== null, action === owner, `${action} ${option[0]}`);
    }
    if (action !== 'improve-ai') assert.equal(aiOptions(action, [...base, '--ai']), null, action);
    if (action !== 'optimize') assert.equal(aiOptions(action, ['x', '--queries', '1']), null, action);
  }
});

test('R30: sin id, con una opción repetida, sin valor o con un valor fuera de rango se rechaza', () => {
  for (const args of [[], [''], ['--yes'], ['x', '--yes', '--yes'], ['x', 'suelto'], ['x', '--context'], ['x', '--context', '--yes'], ['x', '--context', ''], ['x', 'a.md', 'b.md']]) {
    assert.equal(aiOptions('author', args), null, args.join(' '));
  }
  for (const args of [['x', '--run'], ['x', '--run', '../x'], ['x', '--ai', '--ai'], ['x', '--run', RUN, '--run', RUN], ['x', '--otra', RUN]]) assert.equal(aiOptions('improve-ai', args), null, args.join(' '));
  assert.equal(aiOptions('optimize', ['x']), null, 'optimize necesita las consultas');
  for (const n of ['0', '21', '100', '1a', 'a1', '1:', undefined]) assert.equal(aiOptions('optimize', ['x', '--queries', n]), null, String(n));
  for (const n of ['0', '11', '100', '1a', 'a1', undefined]) assert.equal(aiOptions('optimize', ['x', '--queries', '1', '--iterations', n]), null, String(n));
  for (const flag of ['--otra', '--queries']) assert.equal(aiOptions('optimize', ['x', '--queries', '1', flag, '2']), null, flag);
  assert.equal(aiOptions('optimize', ['x', '--queries', '19']).n, 19);
});

test('R43: hasta 10 archivos de contexto', () => {
  const args = (n) => ['x', ...Array.from({ length: n }, (_, i) => ['--context', `f${i}`]).flat()];
  assert.equal(aiOptions('author', args(10)).context.length, 10);
  assert.equal(aiOptions('author', args(11)), null);
});

// ── Elección del contexto ─────────────────────────────────────────────────────────────────────────
const ITEM = { kind: 'skill', id: 'notas' };
const reply = (...paths) => ({ output: JSON.stringify({ files: paths.map((path) => ({ path })) }), costUsd: 0.5 });

async function gather(t, files, { text = 'x', answer = reply(), ...options } = {}) {
  const root = await tempDir(t, 'chalc-044-pick-');
  await writeFiles(root, { 'SKILL.md': text, ...files });
  const asked = [];
  const ask = async (prompt) => { asked.push(prompt); return answer; };
  const res = await gatherContext({ root, item: ITEM, sources: [{ path: 'SKILL.md', text }], lang: 'es', ask, ...options });
  return { res, asked, paths: res.files?.map((file) => file.path) };
}

test('R43: lo que ya se envía no se ofrece a la IA ni se repite aunque lo pida', async (t) => {
  const { asked, paths, res } = await gather(t, { 'citado.md': 'C', 'otro.md': 'O', 'nada.md': 'N' }, { text: 'Lee citado.md', answer: reply('otro.md', 'citado.md', 'SKILL.md') });
  assert.deepEqual(paths, ['citado.md', 'otro.md']);
  assert.equal(res.costUsd, 0.5);
  assert.equal(asked.length, 1);
  assert.ok(asked[0].includes('skill:notas'));
  assert.ok(asked[0].includes('["nada.md","otro.md"]'), 'el árbol ofrecido no lleva lo ya incluido');
});

test('R43: si no queda nada que ofrecer no se llama a la IA', async (t) => {
  const { asked, res } = await gather(t, { 'citado.md': 'C' }, { text: 'Lee citado.md' });
  assert.equal(asked.length, 0);
  assert.deepEqual(res, { ok: true, files: [{ path: 'citado.md', text: 'C' }], costUsd: null });
});

test('R43: si la elección falla se dice por qué; sin coste conocido es desconocido', async (t) => {
  const failed = await gather(t, { 'a.md': 'A' }, { answer: { status: 'env-error', detail: 'judge-timeout' } });
  assert.deepEqual([failed.res.ok, failed.res.reason, failed.res.detail], [false, 'env-error', 'judge-timeout']);
  assert.equal((await gather(t, { 'a.md': 'A' }, { answer: { output: 'nada útil' } })).res.costUsd, null);
});

test('R43: el contexto que da el usuario no llama a la IA y no repite lo citado; si no vale, se rechaza', async (t) => {
  const files = { 'citado.md': 'C', 'mio.md': 'M' };
  const good = await gather(t, files, { text: 'Lee citado.md', context: ['mio.md', 'citado.md'] });
  assert.deepEqual([good.asked.length, good.paths], [0, ['citado.md', 'mio.md']]);
  const bad = await gather(t, files, { context: ['falta.md'] });
  assert.deepEqual([bad.asked.length, bad.res], [0, { ok: false, reason: 'invalid-context', path: 'falta.md' }]);
});

test('R43: lo citado comparte los 64 KB y los 20 archivos con las fuentes del elemento', async (t) => {
  const pad = 'x'.repeat(63 * 1024);
  const tight = await gather(t, { 'cabe.md': 'c'.repeat(500), 'grande.md': 'g'.repeat(2000) }, { text: `Lee cabe.md y grande.md ${pad}` });
  assert.deepEqual(tight.paths, ['cabe.md']);
  const names = Array.from({ length: 25 }, (_, i) => `f${String(i).padStart(2, '0')}.md`);
  const many = await gather(t, Object.fromEntries(names.map((name) => [name, 'x'])), { text: names.join(' ') });
  assert.deepEqual(many.paths, names.slice(0, 19));
});

test('R43: una ruta que no es texto no cuenta aunque el árbol la nombre', () => {
  assert.deepEqual(parseContextReply('{"files":[{"path":["a.md"]},{"path":"a.md"},{}]}', ['a.md', undefined]), ['a.md']);
});
