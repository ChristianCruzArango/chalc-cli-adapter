// Spec 050, bloque D — los README dicen, por asistente, qué es garantía, qué es refuerzo y qué se probó (R20).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async (name) => (await readFile(new URL(`../${name}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const ASSISTANTS = ['Claude Code', 'Codex', 'Copilot', 'Antigravity', 'Cursor'];
// Probados en el asistente real (spec 050, Z1): Antigravity, con su CLI 1.6.4 el 2026-12-24.
const TRIED = ['Claude Code', 'Antigravity'];
const LANGS = {
  'README.md': { head: '| Assistant | Base guarantee | Reinforcement with `--guard` | Tried in the real assistant |', yes: /^yes/, no: /^no/, old: /Only Claude Code grants/ },
  'README.es.md': { head: '| Asistente | Garantía base | Refuerzo con `--guard` | Probado en el asistente real |', yes: /^sí/, no: /^no/, old: /Solo Claude Code concede/ }
};

for (const [file, { head, yes, no, old }] of Object.entries(LANGS)) {
  test(`R20: ${file} tiene la tabla por asistente, y solo constan como probados Claude Code y Antigravity`, async () => {
    const doc = await read(file);
    assert.ok(doc.includes(head), 'falta la tabla');
    const rows = doc.slice(doc.indexOf(head)).split('\n\n')[0].split('\n').slice(2).map((row) => row.split('|').slice(1, -1).map((cell) => cell.trim()));
    assert.deepEqual(rows.map((row) => row[0]), ASSISTANTS);
    for (const [name, base, , tried] of rows) {
      assert.match(base, /team\.mjs verdict/, name);
      assert.match(tried, TRIED.includes(name) ? yes : no, name);
    }
    assert.match(rows[1][2], /\.codex\/hooks\.json/);
    assert.match(rows[3][2], /\.agents\/hooks\//);
    // Lo probado en Antigravity lleva su versión y su límite: solo la escritura de archivos.
    assert.match(rows[3][3], /1\.6\.4/);
    assert.doesNotMatch(rows[3][2], /experimental/);
    assert.match(doc, /`\/hooks`/);
    assert.doesNotMatch(doc, old, 'desde el bloque C ya no es exacta');
  });
}
