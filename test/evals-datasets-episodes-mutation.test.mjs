// Spec 044, R47 (brief 44). Refuerzo de cómo se arma un episodio (encargo, resultado y reacción), de la etiqueta que
// sugiere la reacción y de qué archivos de sesión son de este proyecto. HOME temporal: nunca se lee el real.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, symlink, utimes, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createEpisodeLog } from '../catalog/evals/lib/episodelog.mjs';
import { suggestLabel } from '../catalog/evals/lib/reactions.mjs';
import { claudeFolderName, sessionFiles } from '../catalog/evals/lib/sessionfiles.mjs';
import { readLines } from '../catalog/evals/lib/sessionlines.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const cut = (text, max) => text.slice(0, max);
const logOf = (kind, limit = 200) => createEpisodeLog({ kind, limit, clean: cut });
const brief = (log) => log.finish().episodes.map((e) => [e.prompt, e.output, e.reaction]);

// ── Episodios de skill ────────────────────────────────────────────────────────────────────────────
test('R47: el episodio de una skill lleva la última respuesta con texto y la primera forma de activarla', () => {
  const log = logOf('skill');
  log.human('pide', 'ayer');
  log.used('skill');
  log.used('read');
  log.answer('primera');
  log.answer('última');
  log.answer('  \n');
  log.human('gracias', 'hoy');
  const { episodes, activation } = log.finish();
  assert.deepEqual(episodes, [{ at: 'ayer', source: 'skill', prompt: 'pide', output: 'última', reaction: 'gracias' }]);
  assert.deepEqual(activation, { used: ['pide'], unused: ['gracias'] });
});

test('R47: sin respuesta no hay episodio, y lo que llega antes del primer mensaje se ignora', () => {
  const log = logOf('skill');
  log.used('skill');
  log.answer('sin encargo');
  log.human('pide', 'ayer');
  log.used('skill');
  assert.deepEqual(log.finish(), { episodes: [], activation: { used: ['pide'], unused: [] } });
});

test('R47: se conservan los episodios más recientes hasta el límite y las 50 últimas peticiones', () => {
  const log = logOf('skill', 2);
  for (let i = 0; i < 60; i += 1) { log.human(`p${i}`, 'x'); log.used('skill'); log.answer('r'); }
  const { episodes, activation } = log.finish();
  assert.deepEqual(episodes.map((e) => e.prompt), ['p58', 'p59']);
  assert.deepEqual([activation.used.length, activation.used[0], activation.used.at(-1)], [50, 'p10', 'p59']);
});

// ── Episodios de agente ───────────────────────────────────────────────────────────────────────────
test('R47: una llamada de agente se une a su resultado y no anota activaciones', () => {
  const log = logOf('agent');
  log.human('hola', 'x');
  log.call('c1', 'Revisa', 'ayer');
  log.answer('no es del agente');
  log.result('c1', 'APROBADO');
  log.result('c1', 'repetido');
  log.human('bien', 'x');
  assert.deepEqual(log.finish(), { episodes: [{ at: 'ayer', source: 'agent', prompt: 'Revisa', output: 'APROBADO', reaction: 'bien' }], activation: { used: [], unused: [] } });
});

test('R47: una llamada o un resultado sin datos válidos no crea un episodio', () => {
  const log = logOf('agent');
  for (const [id, prompt] of [[7, 'P'], [undefined, 'P'], ['c1', undefined], ['c1', 5], ['c1', ''], ['c1', '  ']]) {
    log.call(id, prompt, 'x');
    log.result(id, 'R');
  }
  log.call('c2', 'P', 'x');
  for (const text of [undefined, null, 5, '', ' \n']) log.result('c2', text);
  log.result('otra', 'R');
  assert.deepEqual(log.finish().episodes, []);
});

test('R47: el resultado de una tarea en segundo plano se encuentra por el id de la tarea', () => {
  const log = logOf('agent');
  log.call('c1', 'P1', 'x');
  log.launched('c1', 't1');
  log.call('c2', 'P2', 'x');
  log.launched('c2', undefined);
  log.launched('desconocida', 't3');
  log.result(undefined, 'de nadie');
  log.result('t3', 'de nadie');
  log.result('t1', 'R1');
  assert.deepEqual(brief(log), [['P1', 'R1', null]]);
});

test('R47: el informe definitivo sustituye al aviso solo si aún no hubo reacción', () => {
  const run = (reactsFirst, options) => {
    const log = logOf('agent');
    log.call('c1', 'P', 'x');
    log.result('c1', 'aviso', { final: false });
    if (reactsFirst) log.human('ya vi el aviso', 'x');
    log.result('c1', 'informe', options);
    log.human('siguiente', 'x');
    return brief(log);
  };
  assert.deepEqual(run(false), [['P', 'informe', 'siguiente']]);
  assert.deepEqual(run(true), [['P', 'aviso', 'ya vi el aviso']]);
  assert.deepEqual(run(false, { final: false }), [['P', 'aviso', 'siguiente']], 'otro aviso no cambia el primero');
});

test('R47: hay un tope de 1000 llamadas a la espera: se olvida la más antigua', () => {
  const pending = (n) => {
    const log = logOf('agent');
    for (let i = 0; i < n; i += 1) log.call(`c${i}`, `P${i}`, 'x');
    log.result('c0', 'R');
    log.result('c1', 'R');
    return brief(log).map(([prompt]) => prompt);
  };
  assert.deepEqual(pending(1000), ['P0', 'P1']);
  assert.deepEqual(pending(1001), ['P1']);
});

// ── Reacción ──────────────────────────────────────────────────────────────────────────────────────
test('R47: más formas de corregir y de aprobar, con acentos, comillas tipográficas y singular o plural', () => {
  for (const text of ['corrige el título', 'corrígelo', 'Está mal', 'that’s not it', 'thats not it', 'it doesnt work', 'it doesn’t work', 'it does not work', 'No.']) {
    assert.equal(suggestLabel(text), 'fail', text);
  }
  for (const text of ['claro, eso que no importa se queda', 'without error, go on', 'without errors', 'no error at all', 'no errors', 'sin error, sigue', 'no hay problema no te preocupes', 'No worries, no issue, no issues']) {
    assert.equal(suggestLabel(text), 'pass', text);
  }
});

test('R47: solo cuenta el principio de la reacción', () => {
  assert.equal(suggestLabel(`perfecto ${'x '.repeat(200)} wrong`), 'pass');
  assert.equal(suggestLabel(`perfecto ${'x '.repeat(100)} wrong`), 'fail');
});

// ── Archivos de sesión ────────────────────────────────────────────────────────────────────────────
async function homeOf(t) {
  const root = await tempDir(t, 'chalc-044-proj-');
  const home = await tempDir(t, 'chalc-044-home-');
  const put = async (path, text = '', seconds = 1000) => {
    const file = join(home, ...path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
    await utimes(file, seconds, seconds);
  };
  const names = async (assistant, options = {}) => (await sessionFiles({ root, home, assistant, ...options })).map((f) => basename(f.path));
  return { root, home, put, names };
}

test('R47: las sesiones de Claude salen de la más reciente a la más antigua, y solo los .jsonl', async (t) => {
  const { root, home, put, names } = await homeOf(t);
  assert.deepEqual(await names('claude'), [], 'sin carpeta no hay sesiones');
  const dir = ['.claude', 'projects', claudeFolderName(root)];
  await put([...dir, 'b.jsonl'], 'xx', 2000);
  await put([...dir, 'a.jsonl'], '', 2000);
  await put([...dir, 'c.jsonl'], '', 3000);
  await put([...dir, 'd.jsonl'], '', 1000);
  await put([...dir, 'notas.txt'], '', 4000);
  await put([...dir, 'carpeta.jsonl', 'x.jsonl'], '', 4000);
  assert.deepEqual(await names('claude'), ['c.jsonl', 'a.jsonl', 'b.jsonl', 'd.jsonl']);
  assert.deepEqual(await names('claude', { sinceMs: 2_000_000 }), ['c.jsonl', 'a.jsonl', 'b.jsonl'], 'el instante justo entra');
  const b = (await sessionFiles({ root, home, assistant: 'claude' })).find((f) => f.path.endsWith('b.jsonl'));
  assert.deepEqual([b.bytes, b.mtimeMs], [2, 2_000_000]);
});

test('R47: una carpeta de proyecto de Claude que es un enlace no se lee', async (t) => {
  const { root, home, names } = await homeOf(t);
  const outside = await tempDir(t, 'chalc-044-out-');
  await writeFile(join(outside, 'a.jsonl'), '');
  await mkdir(join(home, '.claude', 'projects'), { recursive: true });
  await symlink(outside, join(home, '.claude', 'projects', claudeFolderName(root)), 'junction');
  assert.deepEqual(await names('claude'), []);
});

test('R47: un proyecto abierto a través de un enlace encuentra las sesiones de su ruta real', async (t) => {
  const { root, home, put } = await homeOf(t);
  const alias = join(await tempDir(t, 'chalc-044-alias-'), 'proyecto');
  await symlink(root, alias, 'junction');
  await put(['.claude', 'projects', claudeFolderName(alias), 'por-alias.jsonl']);
  await put(['.codex', 'sessions', '2026', 'x.jsonl'], JSON.stringify({ payload: { cwd: alias } }));
  assert.equal((await sessionFiles({ root: alias, home, assistant: 'claude' })).length, 1);
  assert.equal((await sessionFiles({ root: alias, home, assistant: 'codex' })).length, 1);
});

test('R47: de Codex solo valen las sesiones cuyo cwd es el proyecto', async (t) => {
  const { root, put, names } = await homeOf(t);
  assert.deepEqual(await names('codex'), []);
  const day = ['.codex', 'sessions', '2026', '11', '01'];
  const meta = (cwd) => JSON.stringify({ payload: { cwd } });
  await put([...day, 'una-linea.jsonl'], meta(root), 9000);
  await put([...day, 'con-mas.jsonl'], `${meta(root)}\n{rota`, 8000);
  await put([...day, 'antigua.jsonl'], JSON.stringify({ cwd: root }), 7000);
  await put([...day, 'normaliza.jsonl'], meta(join(root, 'x') + '/..'), 6000);
  for (const [name, text] of [['sub', meta(join(root, 'sub'))], ['otro', meta('/otro')], ['numero', meta(7)], ['vacio', meta('')], ['sin-cwd', '{}'], ['nulo', 'null'], ['roto', '{x'], ['cero', '']]) {
    await put([...day, `${name}.jsonl`], text);
  }
  await put([...day, 'otra.json'], meta(root));
  assert.deepEqual(await names('codex'), ['una-linea.jsonl', 'con-mas.jsonl', 'antigua.jsonl', 'normaliza.jsonl']);
  assert.deepEqual(await names('codex', { sinceMs: 8_000_000 }), ['una-linea.jsonl', 'con-mas.jsonl']);
});

test('R47: en Codex no se baja más allá de la carpeta del día ni se lee una cabecera enorme', async (t) => {
  const { root, put, names } = await homeOf(t);
  const text = JSON.stringify({ payload: { cwd: root } });
  await put(['.codex', 'sessions', 'raiz.jsonl'], text, 3000);
  await put(['.codex', 'sessions', '2026', '11', '01', 'dia.jsonl'], text, 2000);
  await put(['.codex', 'sessions', '2026', '11', '01', 'extra', 'hondo.jsonl'], text);
  await put(['.codex', 'sessions', 'gigante.jsonl'], JSON.stringify({ pad: 'x'.repeat(300 * 1024), payload: { cwd: root } }));
  assert.deepEqual(await names('codex'), ['raiz.jsonl', 'dia.jsonl']);
});

test('R47: un asistente sin lector de sesiones se distingue de no tener ninguna', async (t) => {
  const { root, home } = await homeOf(t);
  for (const assistant of ['cursor', '__proto__', 'toString', undefined]) assert.equal(await sessionFiles({ root, home, assistant }), null);
});

test('R47: una línea del tamaño justo entra; con un byte más se salta', async (t) => {
  const file = join(await tempDir(t, 'chalc-044-lines-'), 'a.jsonl');
  await writeFile(file, '12345\n\n123456\nfin');
  const seen = [];
  assert.deepEqual(await readLines(file, (line) => seen.push(line), { maxLineBytes: 5 }), { lines: 2, skipped: 1, timedOut: false });
  assert.deepEqual(seen, ['12345', 'fin']);
});
