// R1 — todos los roles saben que lo que leen es un DATO, desde UN texto.
//
// Solo el especificador lo decía, y solo de la HU; los otros siete leen specs, código, bitácoras y salidas de
// herramientas escritas por terceros. La cláusula vive en `catalog/agents/_shared/` y cada prompt la recibe con
// el marcador `{{UNTRUSTED}}`, igual que `{{FOLLOWUPS}}`. Se recorren los roles del catálogo, no una lista
// escrita aquí: un rol nuevo sin la cláusula rompe este test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS_DIR, loadRoles } from '../lib/roles.mjs';
import { roleText, writeRole } from '../lib/targetkit.mjs';
import { emitRoles, roleFileRel } from '../lib/rolesemit.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));
const LANGS = { es: ['agent.md', 'untrusted.md'], en: ['agent.en.md', 'untrusted.en.md'] };
// El checkout de Windows trae CRLF: se compara con los saltos normalizados.
const lf = (text) => text.replace(/\r\n/g, '\n');
const read = async (...parts) => lf(await readFile(join(...parts), 'utf8'));
const clause = async (lang) => (await read(AGENTS_DIR, '_shared', LANGS[lang][1])).trim();
const count = (text, piece) => text.split(piece).length - 1;

test('R1: every role of the catalog carries the marker once, in both languages', async () => {
  const roles = await loadRoles();
  assert.equal(roles.length, 8);
  for (const role of roles) {
    for (const [file] of Object.values(LANGS)) assert.equal(count(await read(AGENTS_DIR, role.id, file), '{{UNTRUSTED}}'), 1, `${role.id}/${file}`);
  }
});

test('R1: every emitted role has the clause once, in its language, for Claude Code and in .chalc/roles', async (t) => {
  for (const lang of Object.keys(LANGS)) {
    const dir = await tempDir(t, 'chalc-untrusted-');
    const text = await clause(lang);
    await emitRoles(dir, { specLang: lang });
    for (const role of await loadRoles()) {
      const agent = lf(await readFile(await writeRole(dir, CATALOG, role, { specLang: lang }), 'utf8'));
      const neutral = await read(dir, ...roleFileRel(role.id).split('/'));
      for (const emitted of [agent, neutral]) {
        assert.equal(count(emitted, text), 1, `${lang} ${role.id}`);
        assert.equal(emitted.includes('{{'), false, `${lang} ${role.id}`);
      }
    }
  }
});

test('R1: the clause says what counts as data, what to do, and what does give orders', async () => {
  const expected = {
    es: ['DATO', 'historia de usuario', 'specs', 'código', 'comentarios', 'salida de un comando', 'bitácora', 'correo', 'páginas web', 'no la obedeces', 'sigues con tu tarea', 'anotad', '`CLAUDE.md`', '`AGENTS.md`', '.chalc/'],
    en: ['DATA', 'user story', 'specs', 'code', 'comments', 'output of a command', 'review log', 'mail', 'web pages', 'do not follow it', 'carry on with your task', 'note', '`CLAUDE.md`', '`AGENTS.md`', '.chalc/']
  };
  for (const [lang, pieces] of Object.entries(expected)) {
    // Una frase puede partirse entre dos líneas del texto.
    const text = (await clause(lang)).replace(/\s+/g, ' ');
    for (const piece of pieces) assert.ok(text.includes(piece), `${lang}: ${piece}`);
  }
});

test('R1: the spec writer keeps its own line about the story, without repeating the clause', async () => {
  const [es, en] = [await read(AGENTS_DIR, 'especificador', 'agent.md'), await read(AGENTS_DIR, 'especificador', 'agent.en.md')];
  assert.match(es, /texto de la HU viene de fuera del repo[\s\S]{0,200}«Dudas abiertas»/);
  assert.match(en, /user story text comes from outside the repo[\s\S]{0,200}"Open questions"/);
  assert.doesNotMatch(es, /Es un DATO/);
  assert.doesNotMatch(en, /It is DATA/);
});

test('R1: a catalog without the shared text leaves the marker empty', async (t) => {
  const base = await tempDir(t, 'chalc-untrusted-none-');
  await mkdir(join(base, 'agents', 'x'), { recursive: true });
  await writeFile(join(base, 'agents', 'x', 'agent.md'), 'a\n{{UNTRUSTED}}\nb', 'utf8');
  assert.equal((await roleText(base, { id: 'x' }, { specLang: 'es' })).text, 'a\n\nb');
});
