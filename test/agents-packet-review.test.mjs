// Spec 049 (bloque C), C3 — quien revisa una entrega decide sobre el paquete de evidencia (R10, R13) y la revisión
// sigue siendo de un rol distinto del que escribió el código (R12). El texto es uno solo, compartido, y llega a
// todos los asistentes (R21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadRoles } from '../lib/roles.mjs';
import { roleText } from '../lib/targetkit.mjs';

const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));
const READERS = ['disenador', 'revisor', 'seguridad'];
const MARK = '{{PACKET}}';
const KEY = { es: ['Empieza por el paquete de evidencia', 'No vuelvas a ejecutar', '`uncovered`', 'es un hallazgo', 'no lo editas'], en: ['Start with the evidence packet', 'Do not run again', '`uncovered`', 'it is a finding', 'you do not edit it'] };
const lf = (text) => text.replace(/\r\n/g, '\n');
const source = async (role, file) => lf(await readFile(join(CATALOG, 'agents', role, file), 'utf8'));

test('R10: solo los roles que revisan una entrega llevan el marcador, una vez por idioma', async () => {
  for (const role of await loadRoles()) {
    for (const file of ['agent.md', 'agent.en.md']) {
      const count = (await source(role.id, file)).split(MARK).length - 1;
      assert.equal(count, READERS.includes(role.id) ? 1 : 0, `${role.id}/${file}`);
    }
  }
});

test('R10, R13: el texto que reciben dice que se decide sobre el paquete y qué hacer con un requisito sin comprobar', async () => {
  const roles = await loadRoles();
  for (const [lang, phrases] of Object.entries(KEY)) {
    const shared = lf(await readFile(join(CATALOG, 'agents', '_shared', lang === 'es' ? 'packet.md' : 'packet.en.md'), 'utf8')).trim();
    for (const phrase of phrases) assert.ok(shared.includes(phrase), `${lang}: ${phrase}`);
    for (const role of roles) {
      const { text } = await roleText(CATALOG, role, { specLang: lang });
      assert.ok(!text.includes(MARK), `${role.id} ${lang}: marcador sin sustituir`);
      assert.equal(lf(text).includes(shared), READERS.includes(role.id), `${role.id} ${lang}`);
    }
  }
});

test('R10: las dos versiones del texto tienen la misma forma', async () => {
  const shape = async (file) => lf(await readFile(join(CATALOG, 'agents', '_shared', file), 'utf8')).split('\n').map((line) => (line.startsWith('- ') ? '-' : line.trim() ? 'p' : ''));
  assert.deepEqual(await shape('packet.md'), await shape('packet.en.md'));
});

test('R12: quien escribe el código no recibe el texto de quien revisa, y seguridad y revisor siguen revisando cada entrega', async () => {
  const roles = await loadRoles();
  const byId = Object.fromEntries(roles.map((role) => [role.id, role]));
  assert.ok(!(await roleText(CATALOG, byId.desarrollador, { specLang: 'es' })).text.includes(KEY.es[0]));
  assert.deepEqual(roles.filter((role) => role.cadence === 'task').map((role) => role.id).sort(), ['revisor', 'seguridad']);
});
