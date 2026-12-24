// Spec 044 (evals de las personalizaciones), Bloque 1 — refuerzo de mutación revisión 9 sobre `runs.mjs`
// (R5, R10c, R10d, R2h).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, open, realpath, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { RESULTS_REL, evalFilesFor, latestRunsById, readRuns } from '../catalog/evals/lib/runs.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const CHUNK_BYTES = 64 * 1024;
const MAX_LINE_BYTES = 2 * 1024 * 1024;
const MAX_TAIL_BYTES = 64 * 1024 * 1024;

async function writeResults(root, content) {
  const dir = join(root, '.chalc', 'evals-out');
  await mkdir(dir, { recursive: true });
  await writeFile(join(root, ...RESULTS_REL.split('/')), content, 'utf8');
}

test('R10c, R10d: readRuns reconstruye líneas que cruzan 3 bloques, descarta líneas > 2 MB y acepta líneas exactas de 2 MB', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut5-chunks-');

  // Archivo ausente y archivo vacío devuelven [].
  assert.deepEqual(await readRuns(root), []);
  await writeResults(root, '');
  assert.deepEqual(await readRuns(root), []);

  // Línea única sin salto de línea final.
  const single = JSON.stringify({ case: 'unico', label: 'L', percent: 75 });
  await writeResults(root, single);
  assert.deepEqual(await readRuns(root), [{ case: 'unico', label: 'L', percent: 75 }]);

  // Línea válida que cruza 3 bloques de 64 KB (> 128 KB) con partes diferenciables para verificar el orden del carry.
  const multiChunk = JSON.stringify({
    case: 'multibloque',
    label: 'L',
    percent: 88,
    a: 'A'.repeat(CHUNK_BYTES + 100),
    b: 'B'.repeat(CHUNK_BYTES + 100)
  });
  await writeResults(root, `${multiChunk}\n`);
  const multiRuns = await readRuns(root);
  assert.equal(multiRuns.length, 1);
  assert.equal(multiRuns[0].case, 'multibloque');
  assert.equal(multiRuns[0].a.length, CHUNK_BYTES + 100);
  assert.equal(multiRuns[0].b.length, CHUNK_BYTES + 100);

  // Línea de tamaño exacto MAX_LINE_BYTES (2 MB) se acepta; una de MAX_LINE_BYTES + 1 se descarta sin perder la anterior.
  const before = JSON.stringify({ case: 'previa', label: 'L', percent: 50 });
  const exactPrefix = '{"case":"exacta","label":"L","percent":60,"pad":"';
  const exactSuffix = '"}';
  const exactLine = `${exactPrefix}${'x'.repeat(MAX_LINE_BYTES - exactPrefix.length - exactSuffix.length)}${exactSuffix}`;
  assert.equal(Buffer.byteLength(exactLine, 'utf8'), MAX_LINE_BYTES);
  const overPrefix = '{"case":"enorme","label":"L","percent":99,"pad":"';
  const overLine = `${overPrefix}${'y'.repeat(MAX_LINE_BYTES + 1 - overPrefix.length - exactSuffix.length)}${exactSuffix}`;
  assert.equal(Buffer.byteLength(overLine, 'utf8'), MAX_LINE_BYTES + 1);
  // Línea con prefijo JSON válido pero > 2 MB por relleno posterior: `state.oversized` debe impedir que
  // al vaciar `carry` el prefijo se parsee por separado como una corrida válida.
  const trapPrefix = '{"case":"trampa-oversized","label":"L","percent":99}';
  const trapLine = `${trapPrefix}${' '.repeat(MAX_LINE_BYTES + CHUNK_BYTES)}`;
  await writeResults(root, `${before}\n${exactLine}\n${overLine}\n${trapLine}\n`);
  const bounded = await readRuns(root);
  assert.deepEqual(bounded.map((r) => r.case), ['exacta', 'previa']);
});

test('R10c, R10d: readRuns maneja salto de línea en el byte 0 de un bloque y corta exactamente en 10 000 corridas', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut5-boundary-');

  // Coloca `\n` exactamente en el primer byte del último bloque de 64 KB (nl === 0 seguido de end === 0).
  const head = JSON.stringify({ case: 'cabecera', label: 'L', percent: 25 });
  const tailRun = JSON.stringify({ case: 'tras-nl-cero', label: 'L', percent: 95 });
  const padLen = CHUNK_BYTES - Buffer.byteLength(tailRun, 'utf8') - 2; // 1 para `\n` en pos 0 del último bloque y 1 para `\n` final
  const padLine = 'z'.repeat(padLen);
  const payload = `${head}\n${padLine}\n${tailRun}\n`;
  // Verifica que el `\n` antes de `tailRun` cae exactamente en `size - CHUNK_BYTES`? No: con `tailRun` + `\n` al final:
  // Pongamos una línea válida justo al principio del bloque final: `size = CHUNK_BYTES + head.length`, con `\n` en `head.length`.
  const exactBlock = `${head}\n${JSON.stringify({ case: 'justo-en-bloque', label: 'L', percent: 70, pad: 'p'.repeat(CHUNK_BYTES - 70) })}\n`;
  assert.ok(Buffer.byteLength(exactBlock, 'utf8') > CHUNK_BYTES);
  // Además forzamos `\n` exactamente en el índice `size - CHUNK_BYTES` (índice 0 del primer chunk leído desde el final).
  const afterNl = `${tailRun}${' '.repeat(CHUNK_BYTES - Buffer.byteLength(tailRun, 'utf8') - 2)}\n`;
  const aligned = `${head}\n${afterNl}`;
  assert.equal(aligned.charCodeAt(Buffer.byteLength(aligned, 'utf8') - CHUNK_BYTES), 0x0a);
  await writeResults(root, aligned);
  assert.deepEqual((await readRuns(root)).map((r) => r.case), ['tras-nl-cero', 'cabecera']);
  // Comprueba también el caso con padding largo sin fallo.
  await writeResults(root, payload);
  assert.deepEqual((await readRuns(root)).map((r) => r.case), ['tras-nl-cero', 'cabecera']);

  // Exactamente 10 001 líneas válidas: conserva solo las últimas 10 000 y excluye la primera (índice 0 sin `\n` previo).
  const lines = [JSON.stringify({ case: 'descartada-0', label: 'L', percent: 1 })];
  for (let i = 1; i <= 10000; i += 1) {
    lines.push(JSON.stringify({ case: `c${i}`, label: 'L', percent: 50 }));
  }
  await writeResults(root, `${lines.join('\n')}\n`);
  const capped = await readRuns(root);
  assert.equal(capped.length, 10000);
  assert.equal(capped[0].case, 'c10000');
  assert.equal(capped[9999].case, 'c1');
});

test('R10d: en un results.jsonl > 64 MB, la primera línea de la ventana (parcial o sin \\n previo) se descarta', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut5-trunc-');
  const dir = join(root, '.chalc', 'evals-out');
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, 'results.jsonl');
  const handle = await open(filePath, 'w');
  try {
    // Tamaño total = 64 MB + 100 bytes; windowStart = 100.
    // Escribimos una línea JSON válida empezando exactamente en byte 100 (sin `\n` previo dentro de la ventana)
    // y otra línea válida después de un `\n`: la de byte 100 debe descartarse por estar al inicio de la cola truncada.
    const totalSize = MAX_TAIL_BYTES + 100;
    await handle.truncate(totalSize);
    const atBoundary = `${JSON.stringify({ case: 'borde-parcial', label: 'L', percent: 10 })}\n`;
    await handle.write(atBoundary, 100);
    const tailLine = `\n${JSON.stringify({ case: 'cola-valida', label: 'L', percent: 80 })}\n`;
    await handle.write(tailLine, totalSize - Buffer.byteLength(tailLine, 'utf8'));
  } finally {
    await handle.close();
  }
  const runs = await readRuns(root);
  assert.deepEqual(runs.map((r) => r.case), ['cola-valida']);
});

test('R5: evalFilesFor funciona con y sin caché, ordena resultados, soporta subcarpetas y filtra rutas inseguras/no regulares', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut5-evalfiles-');

  // Sin carpeta `evals/` → [] con y sin caché.
  assert.deepEqual(await evalFilesFor(root, 'foo'), []);
  const missCache = new Map();
  assert.deepEqual(await evalFilesFor(root, 'foo', missCache), []);
  assert.deepEqual(await evalFilesFor(root, 'bar', missCache), []);

  // Carpeta `evals/` con varios casos, subcarpetas, archivos no-eval y un subdirectorio con sufijo `.eval.json`.
  await writeFiles(root, {
    'evals/foo/z.eval.json': '{}',
    'evals/foo/a.eval.yaml': 'name: a\n',
    'evals/foo/notas.txt': 'ignorar',
    'evals/ops/deploy/uno.eval.yaml': 'name: uno\n',
    'evals/archivo': 'no-es-carpeta'
  });
  await mkdir(join(root, 'evals', 'foo', 'dir.eval.json'), { recursive: true });

  // Sin caché.
  assert.deepEqual(await evalFilesFor(root, 'foo'), ['evals/foo/a.eval.yaml', 'evals/foo/z.eval.json']);
  // Con caché compartida entre varias consultas: verifica contenido de caché y atajo de `top`.
  const cache = new Map();
  assert.deepEqual(await evalFilesFor(root, 'foo', cache), ['evals/foo/a.eval.yaml', 'evals/foo/z.eval.json']);
  assert.equal(cache.has('root'), true);
  assert.equal(cache.get('root').dir.status, 'ok');
  assert.equal(cache.get('root').top.has('foo'), true);
  assert.deepEqual(await evalFilesFor(root, 'ops/deploy', cache), ['evals/ops/deploy/uno.eval.yaml']);
  assert.deepEqual(await evalFilesFor(root, 'inexistente', cache), []);
  assert.deepEqual(await evalFilesFor(root, 'archivo', cache), []);
  assert.deepEqual(await evalFilesFor(root, 'foo/../../fuera', cache), []);
  assert.deepEqual(await evalFilesFor(root, '../fuera'), []);

  // Caché pre-poblada con `missing` o `top` vacío debe respetarse sin leer disco.
  const missingCache = new Map([['root', { dir: { status: 'missing', realDir: null }, top: null }]]);
  assert.deepEqual(await evalFilesFor(root, 'foo', missingCache), []);
  const realEvals = await realpath(join(root, 'evals'));
  const emptyTopCache = new Map([['root', { dir: { status: 'ok', realDir: realEvals }, top: new Set() }]]);
  assert.deepEqual(await evalFilesFor(root, 'foo', emptyTopCache), []);
});

test('R5, R2h: latestRunsById ignora carpeta ausente/fallo de readdir/JSON inválido y desempata fechas no ISO', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut5-latest-');

  // Sin `.chalc/evals-out/runs/` → Map vacío.
  assert.equal((await latestRunsById(root)).size, 0);

  await writeFiles(root, {
    '.chalc/evals-out/runs/ignorar.txt': 'texto',
    '.chalc/evals-out/runs/roto.json': '{roto',
    '.chalc/evals-out/runs/incompleto.json': JSON.stringify({ target: { id: 'x' }, finishedAt: '2026-01-01T00:00:00Z' }),
    '.chalc/evals-out/runs/kind-num.json': JSON.stringify({ target: { kind: 42, id: 'numkind' }, finishedAt: '2026-01-01T00:00:00Z', passRate: 0.5 }),
    '.chalc/evals-out/runs/a.json': JSON.stringify({ target: { kind: 'skill', id: 's1' }, finishedAt: 'sin-fecha-b', passRate: 0.4 }),
    '.chalc/evals-out/runs/b.json': JSON.stringify({ target: { kind: 'skill', id: 's1' }, finishedAt: 'sin-fecha-b', passRate: 0.9 }),
    '.chalc/evals-out/runs/c.json': JSON.stringify({ target: { kind: 'skill', id: 's1' }, finishedAt: 'sin-fecha-a', passRate: 0.1 }),
    '.chalc/evals-out/runs/d.json': JSON.stringify({ target: { kind: 'skill', id: 's1' }, finishedAt: 'sin-fecha-c', passRate: 0.7 })
  });
  await mkdir(join(root, '.chalc', 'evals-out', 'runs', 'dir.json'), { recursive: true });

  // Error en `readdir` inyectado → Map vacío sin lanzar.
  const onErr = await latestRunsById(root, { readdir: async () => { throw new Error('boom'); } });
  assert.equal(onErr.size, 0);

  // Con fechas genuinamente no ISO (`Number.isNaN(Date.parse(...))`): gana `sin-fecha-c`, y `kind` no-string se ignora.
  assert.ok(Number.isNaN(Date.parse('sin-fecha-a')));
  const runs = await latestRunsById(root);
  assert.deepEqual(runs.get('skill:s1'), { finishedAt: 'sin-fecha-c', passRate: 0.7 });
  assert.deepEqual(runs.get('numkind'), { finishedAt: '2026-01-01T00:00:00Z', passRate: 0.5 });
  assert.equal(runs.has('42:numkind'), false);

  // Empate exacto de fechas no ISO: debe ganar el nombre de archivo menor (`a.json`, passRate 0.4), no `b.json` (0.9).
  const tieRoot = await tempDir(t, 'chalc-044-mut5-tie-');
  await writeFiles(tieRoot, {
    '.chalc/evals-out/runs/a.json': JSON.stringify({ target: { id: 's2' }, finishedAt: 'sin-fecha-b', passRate: 0.4 }),
    '.chalc/evals-out/runs/b.json': JSON.stringify({ target: { id: 's2' }, finishedAt: 'sin-fecha-b', passRate: 0.9 })
  });
  assert.deepEqual((await latestRunsById(tieRoot)).get('s2'), { finishedAt: 'sin-fecha-b', passRate: 0.4 });
});

test('R10d: readRuns rechaza symlink en results.jsonl sin leer fuera del proyecto', POSIX_ONLY, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut5-sym-');
  const root = join(sandbox, 'proj');
  const outside = join(sandbox, 'outside.jsonl');
  await mkdir(join(root, '.chalc', 'evals-out'), { recursive: true });
  await writeFile(outside, `${JSON.stringify({ case: 'secreto', label: 'L', percent: 100 })}\n`);
  await symlink(outside, join(root, ...RESULTS_REL.split('/')));
  assert.deepEqual(await readRuns(root), []);
});
