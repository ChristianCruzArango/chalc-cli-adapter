// Spec 044, R47 (brief 44). Refuerzo del filtro de secretos: qué valores de `.env` se reconocen, qué claves se ocultan
// y qué texto normal se deja en paz. Las claves son falsas y se arman por trozos para no alarmar a ningún escáner.

import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createRedactor, envSecrets } from '../catalog/evals/lib/redact.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const HIDDEN = '[oculto]';
const clean = createRedactor();

async function secretsOf(t, files) {
  const root = await tempDir(t, 'chalc-044-redact-');
  await writeFiles(root, files);
  return envSecrets(root);
}

// ── Valores de .env ───────────────────────────────────────────────────────────────────────────────
test('R47: un comentario detrás del valor de .env no deja el secreto a la vista', async (t) => {
  const secrets = await secretsOf(t, { '.env': 'A="valor-privado-1" # producción\nB=\'valor-privado-2\'   #x\nC=valor-privado-3 # nota\nD=valor#privado-4\n' });
  const out = createRedactor(secrets)('uno valor-privado-1 dos valor-privado-2 tres valor-privado-3 cuatro valor#privado-4', 4000);
  assert.equal(out, `uno ${HIDDEN} dos ${HIDDEN} tres ${HIDDEN} cuatro ${HIDDEN}`);
});

test('R47: se leen las formas habituales de una línea de .env y se ignora lo demás', async (t) => {
  const lines = [
    '  export   UNO = valor-uno-1  ', 'export DOS=valor-dos-2', 'TRES="valor tres 3"', "CUATRO='valor-cuatro'", 'CINCO="abre-sin-cerrar',
    'SEIS=dice-"hola"', '# COMENTADO=no-es-un-valor', 'no es una asignación', '9MAL=empieza-por-numero', 'texto delante OCHO=valor-ocho-8', 'VACIO=', ''
  ];
  assert.deepEqual((await secretsOf(t, { '.env': lines.join('\r\n') })).sort(),
    ['"abre-sin-cerrar', 'dice-"hola"', 'valor tres 3', 'valor-cuatro', 'valor-dos-2', 'valor-uno-1']);
});

test('R47: solo los .env de la raíz, y solo valores de 8 caracteres o más, una vez y del más largo al más corto', async (t) => {
  const secrets = await secretsOf(t, {
    '.env': 'A=12345678\nB=1234567\nC=zz-del-mismo-largo\nD=12345678', '.env.local': 'E=el-valor-mas-largo-de-todos\nF=aa-del-mismo-largo',
    'mi.env': 'G=de-otro-archivo-1', '.envrc': 'H=de-otro-archivo-2', 'config.json': 'I=de-otro-archivo-3', 'sub/.env': 'J=de-otra-carpeta-4'
  });
  assert.deepEqual(secrets, ['el-valor-mas-largo-de-todos', 'aa-del-mismo-largo', 'zz-del-mismo-largo', '12345678']);
});

test('R47: un secreto que empieza por otro se oculta entero', async (t) => {
  const secrets = await secretsOf(t, { '.env': 'CORTO=clave-base\nLARGO=clave-base-y-mas\n' });
  assert.equal(createRedactor(secrets)('usa clave-base-y-mas', 4000), `usa ${HIDDEN}`);
});

test('R47: sin .env, sin carpeta o con un .env que es una carpeta no hay valores, ni error', async (t) => {
  assert.deepEqual(await secretsOf(t, { 'a.txt': 'X=valor-cualquiera' }), []);
  assert.deepEqual(await secretsOf(t, { '.env/a.txt': 'X=valor-cualquiera' }), []);
  assert.deepEqual(await envSecrets(join(await tempDir(t, 'chalc-044-redact-'), 'no-existe')), []);
});

// ── Patrones ──────────────────────────────────────────────────────────────────────────────────────
test('R47: un JWT sin firma y una cabecera con varios espacios también se ocultan', () => {
  const jwt = ['ey', 'JhbGciOiJub25l.eyJzdWIiOiIxMjM0'].join('');
  assert.equal(clean(`a ${jwt} b`, 4000), `a ${HIDDEN} b`);
  assert.equal(clean('Bearer   abcdefghijkl123 fin', 4000), `Bearer ${HIDDEN} fin`);
});

test('R47: varios bloques de clave se ocultan sin tragarse el texto de en medio', () => {
  const block = (body) => `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;
  assert.equal(clean(`${block('AAA')}\nen medio\n${block('BBB')}\nfin`, 4000), `${HIDDEN}\nen medio\n${HIDDEN}\nfin`);
  assert.equal(clean('-----BEGIN PRIVATE KEY-----\nlinea1\nlinea2\nlinea3', 4000), HIDDEN, 'sin cierre se oculta hasta el final, no hasta el salto de línea');
});

test('R47: el texto normal que se parece a una credencial se conserva', () => {
  for (const text of ['basic idea de diseño', 'el bearer es quien lo trae', 'task-list-de-la-semana-proxima', 'risk-assessment-general-plan', '/usr/local/bin', 'https://host/x@y']) {
    assert.equal(clean(text, 4000), text);
  }
});

test('R47: las rutas del usuario se acortan también con barras dobles escapadas', () => {
  assert.equal(clean('C:\\\\Users\\\\eva\\\\repo', 4000), '~/repo');
  assert.equal(clean('/Users/eva/repo y /home/ana-maria/x', 4000), '~/repo y ~/x');
});

// ── Recorte ───────────────────────────────────────────────────────────────────────────────────────
test('R47: el recorte respeta el tope justo, no parte un emoji y no deja espacios alrededor', () => {
  assert.equal(clean('  1234567890 \n', 10), '1234567890');
  assert.equal(clean('12345678901', 10), '123456789…');
  assert.equal(clean('12345678😀901', 10), '12345678…');
  assert.equal(clean('1😀345678901', 10), '1😀345678…');
  for (const nothing of [null, undefined, '', '  ']) assert.equal(clean(nothing, 10), '');
});
