// Spec 050, R21–R22 — `AGENTS.md` nombra a cada rol y dice dónde están sus instrucciones, sin copiarlas.
//
// Con los ocho roles enteros el bloque pasaba de 80 KB y Codex solo carga los primeros 32 KB: la mitad de los roles
// no llegaba nunca al asistente. Las instrucciones siguen completas en `.chalc/roles/<rol>.md` y en el agente propio.

import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRoles } from '../lib/roles.mjs';
import { roleFileRel } from '../lib/rolesemit.mjs';
import { chalcBlock } from '../lib/targetkit.mjs';
import { roleLines, roleText } from '../lib/targetkit/roles.mjs';

const CATALOG = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'catalog');
const LANGS = ['es', 'en'];
const section = async (role, specLang) => roleLines(role, { specLang }).join('\n');

test('R21: each role section names the role, when it enters, its summary, its scope and where its instructions are', async () => {
  for (const specLang of LANGS) {
    for (const role of await loadRoles()) {
      const text = await section(role, specLang);
      assert.match(text, new RegExp(`^## 🔍 .*\\b${role.id}\\b.*\\(.+\\)$`, 'm'), `${specLang} ${role.id}: título`);
      assert.ok(text.includes(role.summary[specLang]), `${specLang} ${role.id}: resumen`);
      assert.match(text, specLang === 'es' ? /^> \*\*Alcance/m : /^> \*\*Scope/m, `${specLang} ${role.id}: alcance`);
      assert.equal(text.split(`\`${roleFileRel(role.id)}\``).length, 2, `${specLang} ${role.id}: la ruta, una vez`);
    }
  }
});

test('R21: the section does not copy the instructions of the role', async () => {
  for (const specLang of LANGS) {
    for (const role of await loadRoles()) {
      const lines = (await section(role, specLang)).split('\n');
      const { text } = await roleText(CATALOG, role, { skills: ['clean-code'], specLang });
      // Cualquier línea larga del cuerpo vale de testigo: ninguna puede aparecer en la sección.
      const body = text.split('\n').filter((line) => line.trim().length > 60);
      assert.ok(body.length > 0, `${specLang} ${role.id}: el rol tiene cuerpo`);
      assert.deepEqual(body.filter((line) => lines.includes(line)), [], `${specLang} ${role.id}`);
      assert.ok(lines.length <= 8, `${specLang} ${role.id}: ${lines.length} líneas`);
    }
  }
});

test('R21: a role that writes nothing says so, and one that writes names its paths', async () => {
  const roles = await loadRoles();
  const lider = roles.find((role) => role.id === 'lider');
  const revisor = roles.find((role) => role.id === 'revisor');
  assert.match(await section(lider, 'es'), /ÚNICAMENTE ningún archivo/);
  assert.match(await section(lider, 'en'), /ONLY no file at all/);
  for (const write of revisor.writes) assert.ok((await section(revisor, 'es')).includes(`\`${write}\``), write);
});

test('R22: the sections of every role of the catalog weigh under 8 KB together, and so the block fits what Codex loads', async () => {
  const roles = await loadRoles();
  for (const specLang of LANGS) {
    const sections = (await Promise.all(roles.map((role) => section(role, specLang)))).join('\n');
    assert.ok(Buffer.byteLength(sections) < 8 * 1024, `${specLang}: ${Buffer.byteLength(sections)} bytes`);
    const block = await chalcBlock(CATALOG, { projectPath: CATALOG, skills: [], roles, specLang });
    assert.ok(Buffer.byteLength(block) < 32 * 1024, `${specLang}: el bloque pesa ${Buffer.byteLength(block)} bytes`);
    for (const role of roles) assert.ok(block.includes(`\`${roleFileRel(role.id)}\``), `${specLang} ${role.id}`);
    // Cada sección entra línea a línea, tal como la da `roleLines`.
    const lines = block.split('\n');
    for (const role of roles) for (const line of roleLines(role, { specLang })) assert.ok(lines.includes(line), `${specLang} ${role.id}: ${line}`);
  }
});

test('R21: the section is exactly title, summary, scope and pointer, each apart by one blank line, in the language of the spec', async () => {
  const revisor = (await loadRoles()).find((role) => role.id === 'revisor');
  const es = roleLines(revisor, { specLang: 'es' });
  const en = roleLines(revisor, { specLang: 'en' });
  for (const lines of [es, en]) assert.deepEqual([0, 2, 4, 6].map((at) => lines[at]), ['', '', '', ''], 'separadores');
  assert.equal(es.length, 8);
  assert.equal(es[1], '## 🔍 Agente revisor (al cerrar cada tarea)');
  assert.equal(en[1], '## 🔍 revisor agent (when closing each task)');
  assert.deepEqual([es[3], en[3]], [revisor.summary.es, revisor.summary.en]);
  assert.equal(es[7], 'Instrucciones completas: `.chalc/roles/revisor.md`. Léelas enteras antes de actuar como este rol; si tu asistente lo tiene como agente `revisor`, lánzalo así.');
  assert.equal(en[7], 'Full instructions: `.chalc/roles/revisor.md`. Read them in full before acting as this role; if your assistant has it as the `revisor` agent, launch it that way.');
});

test('R21: the title says when the role enters, for every cadence and for one it does not know', () => {
  const role = (cadence) => ({ id: 'x', cadence, writes: [], summary: { es: 's', en: 's' } });
  const title = (cadence, specLang) => roleLines(role(cadence), { specLang })[1];
  assert.deepEqual(['spec', 'task', 'feature', 'team', 'otra'].map((cadence) => title(cadence, 'es')), [
    '## 🔍 Agente x (al preparar la spec)', '## 🔍 Agente x (al cerrar cada tarea)', '## 🔍 Agente x (al cerrar la feature)',
    '## 🔍 Agente x (en el equipo de una feature)', '## 🔍 Agente x (al cerrar cada tarea)']);
  assert.deepEqual(['spec', 'task', 'feature', 'team', 'other'].map((cadence) => title(cadence, 'en')), [
    '## 🔍 x agent (when preparing the spec)', '## 🔍 x agent (when closing each task)', '## 🔍 x agent (when closing the feature)',
    '## 🔍 x agent (in the team of a feature)', '## 🔍 x agent (when closing each task)']);
});

test('R21: without a spec language the section comes in the language of the CLI', () => {
  const role = { id: 'x', cadence: 'task', writes: [], summary: { es: 'resumen', en: 'summary' } };
  const expected = String(process.env.CHALC_LANG || '').startsWith('es') ? 'resumen' : 'summary';
  if (process.env.CHALC_LANG) assert.equal(roleLines(role)[3], expected);
  assert.deepEqual(roleLines(role), roleLines(role, {}));
  assert.deepEqual(roleLines(role), roleLines(role, { specLang: '' }));
});
