// Spec 044, R39 (brief 44). Refuerzo de las órdenes que una eval puede permitir: solo scripts de la propia skill, dentro
// de su carpeta real, y las que la skill documenta. Ningún script se ejecuta.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { allowedScript, lintAllow, lintScriptFiles, scriptFile } from '../catalog/evals/lib/allow.mjs';
import { skillOrders } from '../catalog/evals/lib/skillorders.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const ID = 'notas';
const DIR = `.claude/skills/${ID}`;

async function repo(t, files) {
  const root = await tempDir(t, 'chalc-044-allow-');
  await writeFiles(root, files);
  return root;
}

// ── Gramática ─────────────────────────────────────────────────────────────────────────────────────
test('R39: la orden da la carpeta y el script de la skill, en cualquiera de sus ubicaciones', () => {
  assert.deepEqual(allowedScript(`node ${DIR}/scripts/a.mjs *`, ID), { folder: DIR, path: `${DIR}/scripts/a.mjs` });
  assert.deepEqual(allowedScript(`bash ./skills/${ID}/a.sh`, `skill:${ID}`), { folder: `skills/${ID}`, path: `skills/${ID}/a.sh` });
  assert.deepEqual(allowedScript(`python3 -I .agents/skills/${ID}/v./../a.py`, ID), null);
});

test('R39: lo que no es exactamente un script de la skill se rechaza', () => {
  for (const command of [undefined, null, 5, [`node ${DIR}/a.js`], '', `sudo node ${DIR}/a.js`, `node ${DIR}/a.js; ls`, `node -e ${DIR}/a.js`, `node ${DIR}/../otra/a.js`, `node ${DIR}`,
    `node ${DIR}/a.js **`, `node .claude/skills/otra/a.js`, `node ${DIR}/carpeta./a.js`, `node ${DIR}/a.js.`, `node ${DIR}/CON.js`, `node ${DIR}//a.js`, `node /skills/${ID}/a.js`, `node .otro/skills/${ID}/a.js`]) {
    assert.equal(allowedScript(command, ID), null, String(command));
  }
  assert.equal(allowedScript(`node ${DIR}/a.js`, `agent:${ID}`), null, 'solo una skill puede pedir órdenes');
});

function lint(allow, files) {
  const errors = [];
  lintAllow({ allow, target: `skill:${ID}`, ...(files && { setup: { files } }) }, (field, code) => { errors.push(`${field}:${code}`); });
  return errors;
}

test('R39: el lint señala cada orden que no vale y admite como mucho 10', () => {
  const good = `node ${DIR}/a.js`;
  assert.deepEqual([lint(undefined), lint([]), lint(Array(10).fill(good))], [[], [], []]);
  for (const bad of [null, 'x', {}, Array(11).fill(good)]) assert.deepEqual(lint(bad), ['allow:invalid-value']);
  assert.deepEqual(lint([good, 'rm -rf .', good, 7]), ['allow[1]:invalid-value', 'allow[3]:invalid-value']);
});

test('R39: un archivo de ejemplo no puede ocupar el sitio del script, se escriba como se escriba', () => {
  const order = [`node ${DIR}/a.js`];
  for (const path of [`${DIR}/a.js`, `${DIR.toUpperCase()}/A.JS`, `${DIR}/x/../a.js`, DIR.replaceAll('/', '\\') + '\\a.js', `./${DIR}//a.js`]) {
    assert.deepEqual(lint(order, { [path]: 'x' }), ['allow[0]:invalid-value'], path);
  }
  assert.deepEqual(lint([`node ${DIR}/canción.js`], { [`${DIR}/canción.js`.normalize('NFD')]: 'x' }), ['allow[0]:invalid-value']);
  assert.deepEqual(lint(order, { 'a.js': 'x', [`${DIR}/b.js`]: 'x' }), []);
});

// ── En disco ──────────────────────────────────────────────────────────────────────────────────────
test('R39: el script tiene que ser un archivo dentro de una skill de verdad', async (t) => {
  const root = await repo(t, { [`${DIR}/SKILL.md`]: 'x', [`${DIR}/a.js`]: 'x', [`${DIR}/carpeta.js/x`]: 'x', '.claude/skills/sin/a.js': 'x', 'fuera.js': 'x' });
  const find = (path, folder = DIR) => scriptFile(root, { folder, path });
  assert.ok((await find(`${DIR}/a.js`)).endsWith('a.js'));
  assert.equal(await scriptFile(root, null), null);
  assert.equal(await find(`${DIR}/falta.js`), null);
  assert.equal(await find(`${DIR}/carpeta.js`), null, 'una carpeta no es un script');
  assert.equal(await find('.claude/skills/sin/a.js', '.claude/skills/sin'), null, 'sin SKILL.md no es una skill');
  assert.equal(await find('.claude/skills/nada/a.js', '.claude/skills/nada'), null);
  assert.equal(await find('fuera.js'), null, 'fuera de la carpeta no');
  const value = { target: ID, allow: [`node ${DIR}/a.js`, `node ${DIR}/falta.js`, 'rm x'] };
  assert.deepEqual(await lintScriptFiles(root, value, 'f'), [{ file: 'f', field: 'allow[1]', code: 'unsafe' }, { file: 'f', field: 'allow[2]', code: 'unsafe' }]);
});

test('R39: una subcarpeta de la skill enlazada hacia fuera no aporta scripts', async (t) => {
  const root = await repo(t, { [`${DIR}/SKILL.md`]: 'usa scripts/a.js', 'otra/a.js': 'x' });
  await symlink(join(root, 'otra'), join(root, DIR, 'scripts'), 'junction');
  assert.equal(await scriptFile(root, { folder: DIR, path: `${DIR}/scripts/a.js` }), null);
  assert.deepEqual(await skillOrders(root, { kind: 'skill', id: ID }), []);
});

// ── Órdenes documentadas ──────────────────────────────────────────────────────────────────────────
async function ordersOf(t, text, scripts = ['a.py', 'b.js', 'c.mjs', 'd.sh'], kind = 'skill') {
  const files = Object.fromEntries(scripts.map((name) => [`${DIR}/scripts/${name}`, 'x']));
  const root = await repo(t, { [`${DIR}/SKILL.md`]: text, ...files });
  return (await skillOrders(root, { kind, id: ID })).map((order) => order.replaceAll(`${DIR}/scripts/`, '~'));
}

test('R39: cada script documentado se permite con su intérprete', async (t) => {
  assert.deepEqual(await ordersOf(t, 'Corre a.py, scripts/b.js, ./scripts/c.mjs y .claude/skills/notas/scripts/d.sh.'), ['python3 -I ~a.py *', 'node ~b.js *', 'node ~c.mjs *', 'bash ~d.sh *']);
});

test('R39: se conserva el intérprete que dice la skill solo si es de esa familia', async (t) => {
  assert.deepEqual(await ordersOf(t, 'python scripts/a.py; sh scripts/d.sh; node scripts/b.js'), ['python ~a.py *', 'sh ~d.sh *', 'node ~b.js *']);
  assert.deepEqual(await ordersOf(t, 'python3 a.py y python3 -I a.py'), ['python3 ~a.py *'], 'la primera mención manda');
  assert.deepEqual(await ordersOf(t, 'node a.py; python d.sh; sh b.js; bash c.mjs'), ['python3 -I ~a.py *', 'bash ~d.sh *', 'node ~b.js *', 'node ~c.mjs *']);
});

test('R39: no se deduce nada de otra ruta, otra extensión, un script que falta o algo que no es una skill', async (t) => {
  assert.deepEqual(await ordersOf(t, 'Mira otra/scripts/a.py, .claude/skills/otra/scripts/b.js, lib/c.mjs, scripts/x/d.sh, falta.py y README.md'), []);
  assert.deepEqual(await ordersOf(t, ''), []);
  assert.deepEqual(await ordersOf(t, 'usa e.rb', ['e.rb']), []);
  assert.deepEqual(await ordersOf(t, 'usa a.py', ['a.py'], 'agent'), []);
});

test('R39: como mucho 10 órdenes, y un SKILL.md enorme no se analiza', async (t) => {
  const names = Array.from({ length: 12 }, (_, i) => `s${String(i).padStart(2, '0')}.js`);
  assert.deepEqual(await ordersOf(t, names.join(' '), names), names.slice(0, 10).map((name) => `node ~${name} *`));
  assert.deepEqual(await ordersOf(t, `a.py ${'x '.repeat(600 * 1024)}`), []);
});

test('R39: dos ubicaciones que son la misma carpeta no duplican la orden', async (t) => {
  const root = await repo(t, { [`${DIR}/SKILL.md`]: 'usa a.py', [`${DIR}/scripts/a.py`]: 'x' });
  await mkdir(join(root, '.agents', 'skills'), { recursive: true });
  await symlink(join(root, DIR), join(root, '.agents', 'skills', ID), 'junction');
  assert.equal((await skillOrders(root, { kind: 'skill', id: ID })).length, 1);
});
