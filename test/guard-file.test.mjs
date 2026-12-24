// lib/guardfile.mjs — leer y cambiar un JSON de configuración del usuario sin pisar nada (spec 023, R4; spec 050,
// R16): lo que no se puede leer con seguridad no se toca, y el resultado dice exactamente qué pasó.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { MISSING, UPDATE, readJson, updateJson } from '../lib/guardfile.mjs';

const REL = '.codex/hooks.json';
const at = (dir) => join(dir, '.codex', 'hooks.json');
const put = async (dir, text) => { await mkdir(join(dir, '.codex'), { recursive: true }); await writeFile(at(dir), text); };
// Un JSON válido pero tan anidado que recorrerlo desbordaría la pila.
const DEEP = `${'{"a":'.repeat(20000)}1${'}'.repeat(20000)}`;
const add = (file) => ({ settings: { ...file, chalc: true }, changed: true });

test('R4: los tres estados son distintos y se llaman como lo que dicen', () => {
  assert.deepEqual({ ...UPDATE }, { changed: 'changed', same: 'same', invalid: 'invalid' });
  assert.ok(Object.isFrozen(UPDATE));
});

test('R4: leer da el objeto, MISSING si no existe, y null si no es JSON, es otra cosa o está demasiado anidado', async (t) => {
  const dir = await tempDir(t, 'chalc-guardfile-');
  assert.equal(await readJson(dir, REL), MISSING);
  await put(dir, '{"a":[1]}');
  assert.deepEqual(await readJson(dir, REL), { a: [1] });
  for (const bad of ['{ roto', '']) { await put(dir, bad); assert.equal(await readJson(dir, REL), null, bad); }
  const warn = t.mock.method(console, 'warn', () => {});
  await put(dir, DEEP);
  assert.equal(await readJson(dir, REL), null);
  assert.equal(warn.mock.calls.length, 1, 'se avisa de que se dejó intacto');
  assert.ok(String(warn.mock.calls[0].arguments[0]).includes(REL));
});

test('R4: cambiar crea el archivo, lo fusiona, y si queda vacío lo borra', async (t) => {
  const dir = await tempDir(t, 'chalc-guardfile-');
  assert.equal(await updateJson(dir, REL, add), UPDATE.changed);
  assert.equal(await readFile(at(dir), 'utf8'), '{\n  "chalc": true\n}\n');
  await put(dir, '{"mio":1}');
  assert.equal(await updateJson(dir, REL, add), UPDATE.changed);
  assert.deepEqual(JSON.parse(await readFile(at(dir), 'utf8')), { mio: 1, chalc: true });
  assert.equal(await updateJson(dir, REL, (file) => ({ settings: file, changed: false })), UPDATE.same);
  assert.equal(await updateJson(dir, REL, () => ({ settings: {}, changed: true })), UPDATE.changed);
  assert.equal(existsSync(at(dir)), false);
});

test('R4: con dryRun dice qué pasaría y no escribe', async (t) => {
  const dir = await tempDir(t, 'chalc-guardfile-');
  assert.equal(await updateJson(dir, REL, add, { dryRun: true }), UPDATE.changed);
  assert.equal(existsSync(at(dir)), false);
});

test('R4: lo que no se entiende o no se puede leer queda intacto, y el cambio ni se intenta con datos inventados', async (t) => {
  const dir = await tempDir(t, 'chalc-guardfile-');
  t.mock.method(console, 'warn', () => {});
  for (const text of ['{ roto', DEEP]) {
    await put(dir, text);
    const seen = [];
    assert.equal(await updateJson(dir, REL, (file) => { seen.push(file); return file && add(file); }), UPDATE.invalid);
    assert.deepEqual(seen, [null]);
    assert.equal(await readFile(at(dir), 'utf8'), text);
  }
  await put(dir, '{"mio":1}');
  assert.equal(await updateJson(dir, REL, () => null), UPDATE.invalid);
  assert.equal(await readFile(at(dir), 'utf8'), '{"mio":1}');
});

test('R4: un resultado que no se puede escribir como JSON no deja nada a medias', async (t) => {
  const dir = await tempDir(t, 'chalc-guardfile-');
  const warn = t.mock.method(console, 'warn', () => {});
  await put(dir, '{"mio":1}');
  const loop = {}; loop.loop = loop;
  assert.equal(await updateJson(dir, REL, () => ({ settings: loop, changed: true })), UPDATE.invalid);
  assert.equal(await readFile(at(dir), 'utf8'), '{"mio":1}');
  assert.equal(warn.mock.calls.length, 1);
});

test('R16: no se lee ni se escribe a través de una carpeta enlazada hacia fuera del proyecto', async (t) => {
  const dir = await tempDir(t, 'chalc-guardfile-');
  const outside = await tempDir(t, 'chalc-guardfile-fuera-');
  await writeFile(join(outside, 'hooks.json'), '{"ajeno":1}');
  await symlink(outside, join(dir, '.codex'), 'junction');
  assert.equal(await readJson(dir, REL), null);
  assert.equal(await updateJson(dir, REL, add), UPDATE.invalid);
  assert.equal(await readFile(join(outside, 'hooks.json'), 'utf8'), '{"ajeno":1}');
});
