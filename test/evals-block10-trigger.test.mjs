// Spec 044, T29. Límites del bucle y copias de trabajo con un proceso local simulado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { buildQueriesPrompt, loadQueries, optimizeDescription, parseQueriesReply, proposeQueries, splitQueries } from '../catalog/evals/lib/triggeropt.mjs';

const path = '.claude/skills/notas/SKILL.md';
const item = { kind: 'skill', id: 'notas', paths: [path] };
const queries = Array.from({ length: 17 }, (_, i) => ({ query: 'pedido ' + i, should: i < 8 }));
const original = '---\r\nname: notas\r\ndescription: >-\r\n  antes\r\n  larga\r\nx: conservar\r\n---\r\ndescription: no tocar\r\n';
const json = JSON.stringify({ queries });
const proposal = '.chalc/evals-out/proposals/skill.notas/queries-1.json';

async function project(t) {
  const root = await tempDir(t);
  await writeFiles(root, { [path]: original, 'sample.txt': 'archivo' });
  return { root, item, queries, yes: true, runsPerQuery: 1, maxIterations: 1 };
}

test('R34: 60 % redondeado hacia arriba por SHA-256 Base64 y sin alterar las entradas', () => {
  const order = queries.map(q => createHash('sha256').update(q.query).digest('base64'));
  const sorted = [...order].sort().map(h => queries[order.indexOf(h)]);
  assert.deepEqual(splitQueries(queries), { train: sorted.slice(0, 11), test: sorted.slice(11) });
  assert.equal(queries[0].query, 'pedido 0');
  const prompt = buildQueriesPrompt({ item, lang: 'es', sources: ['</sources>'] });
  for (const s of ['Spanish', '<target>notas</target>', '<sources>["<\\/sources>"]</sources>', '"should":false']) assert.ok(prompt.includes(s));
});

test('R34, R35: tipos, longitudes, duplicados y clases difíciles', () => {
  const parse = rows => parseQueriesReply(JSON.stringify({ queries: rows }), item);
  const withFirst = row => parse([row, ...queries.slice(1)]);
  assert.deepEqual(parseQueriesReply('{"queries":[]}\n' + json, item), { ok: true, queries });
  assert.equal(parseQueriesReply(json, { ...item, kind: 'agent' }).reason, 'invalid-queries');
  assert.equal(parse(undefined).reason, 'invalid-queries');
  for (const query of ['', ' ', 4, null, 'x\0', ' PEDIDO 2 ', 'a'.repeat(501)]) assert.equal(withFirst({ query, should: true }).reason, 'invalid-queries');
  assert.equal(withFirst({ query: 'XNoTaSy', should: true }).reason, 'names-target');
  assert.equal(withFirst({ query: 'a'.repeat(500), should: true }).ok, true);
  assert.equal(withFirst({ query: 'a', should: 'true' }).ok, false);
  for (const n of [6, 7, 10, 11]) assert.equal(parse(queries.map((q,i) => ({ ...q, should: i < n }))).ok, false);
});

test('R34: no medible, límites, cancelación y descripción de una línea', async t => {
  const opts = await project(t);
  const run = o => optimizeDescription({ ...opts, runQuery: async () => false, ...o });
  assert.equal((await run({ yes: 1 })).reason, 'needs-approval');
  for (const k of [0, 1.1, 11]) {
    assert.equal((await run({ maxIterations: k })).reason, 'invalid-count');
    assert.equal((await run({ runsPerQuery: k })).reason, 'invalid-count');
  }
  assert.equal((await run({ queries: [] })).reason, 'invalid-queries');
  assert.equal((await run({ signal: AbortSignal.abort() })).reason, 'env-error');
  assert.equal((await run({ runQuery: async () => null })).reason, 'unmeasurable');
  assert.equal((await run({ runQuery: undefined })).reason, 'env-error');
  for (const value of ['a\rb', 'x\ny', 'x\u2028z', ' ', 'x'.repeat(1025), null]) {
    assert.equal((await run({ rewrite: async () => value })).reason, 'invalid-description');
  }
  await writeFile(join(opts.root, path), 'sin descripción');
  assert.equal((await run({})).reason, 'invalid-description');
  assert.equal((await run({ item: { ...item, paths: ['../SKILL.md'] } })).reason, 'invalid-description');
});

test('R34: solo fallos de ajuste, se omiten nulos y en empate queda la primera; conserva el resto byte a byte', async t => {
  const opts = await project(t);
  const { train, test: held } = splitQueries(queries);
  const calls = [], scores = [], rewrites = [];
  const runQuery = async ({ query, description }) => {
    calls.push(query);
    if (query === held[0].query) return null;
    const correct = queries.find(q => q.query === query).should;
    return description === 'antes larga' || query === held[1].query ? !correct : correct;
  };
  const rewrite = async args => { rewrites.push(args); return rewrites.length === 1 ? 'nueva: "línea" # uno' : 'última'; };
  const result = await optimizeDescription({ ...opts, runQuery, rewrite, maxIterations: 2, onProgress: p => scores.push(p) });
  assert.equal(calls.length, 51);
  assert.deepEqual(rewrites, [{ description: 'antes larga', failures: train }, { description: 'nueva: "línea" # uno', failures: [] }]);
  assert.deepEqual(scores, result.history);
  assert.deepEqual(scores[0], { iteration: 0, train: 0, test: 0, description: 'antes larga' });
  assert.deepEqual(result.best, { iteration: 1, train: 1, test: 0.8, description: rewrites[1].description });
  const file = join(opts.root, '.chalc/evals-out/candidates/skill.notas/1', path);
  assert.equal(await readFile(file, 'utf8'), original.replace('>-\r\n  antes\r\n  larga', JSON.stringify(result.best.description)));
  assert.equal(await readFile(join(opts.root, path), 'utf8'), original);
});

test('R34, R35: lote numerado y validado de nuevo al abrirlo', async t => {
  const opts = await project(t);
  const { root } = opts;
  assert.deepEqual(await proposeQueries({ ...opts, yes: 'yes' }), { ok: false, reason: 'needs-approval' });
  assert.equal((await proposeQueries({ ...opts, item: { ...item, kind: 'agent' } })).reason, 'unsafe-path');
  assert.equal((await proposeQueries(opts)).reason, 'env-error');
  let output = 'basura';
  const assistant = { command: () => ({ file: process.execPath, args: ['--version'] }), parse: () => ({ output, costUsd: 0.25 }) };
  assert.equal((await proposeQueries({ ...opts, assistant })).reason, 'unparseable');
  output = json;
  for (const n of [1, 2]) assert.deepEqual(await proposeQueries({ ...opts, assistant }), { ok: true, n, queries, costUsd: 0.25 });
  const saved = JSON.parse(await readFile(join(root, proposal)));
  assert.equal(saved.costUsd, 0.25);
  assert.ok(Date.parse(saved.createdAt));
  assert.deepEqual(await loadQueries(root, item, 1), { ok: true, queries });
  for (const n of [0, '1', 3, 21]) assert.equal((await loadQueries(root, item, n)).reason, 'no-proposal');
  for (const other of [{ ...item, kind: 'agent' }, { ...item, id: 'otro' }]) {
    await writeFile(join(root, proposal), JSON.stringify({ ...saved, item: other }));
    assert.equal((await loadQueries(root, item, 1)).reason, 'no-proposal');
  }
});

test('R34: un único bloque con varios párrafos se reemplaza por completo y el cuerpo se conserva', async t => {
  const opts = await project(t);
  const source = '---\ndescription: |\n  Primera frase\n\n  Otra frase\n\nname: notas\n---\nFin\n';
  await writeFile(join(opts.root, path), source);
  const result = await optimizeDescription({ ...opts,
    runQuery: async ({ query, description }) => description === 'nueva' && Number(query.split(' ')[1]) < 8,
    rewrite: async () => 'nueva'
  });
  assert.equal(result.n, 1);
  const saved = join(opts.root, '.chalc/evals-out/candidates/skill.notas/1', path);
  assert.equal(await readFile(saved,'utf8'), '---\ndescription: nueva\n\nname: notas\n---\nFin\n');
});

test('R34, R35: si el adaptador no observa skills no se gasta el presupuesto en intentos no medibles', async t => {
  const opts = await project(t);
  let calls = 0;
  const assistant = { observes: new Set(['tools']), command() { calls++; }, parse() {} };
  assert.deepEqual(await optimizeDescription({ ...opts, assistant }), { ok: false, reason: 'unmeasurable' });
  assert.equal(calls,0);
});
