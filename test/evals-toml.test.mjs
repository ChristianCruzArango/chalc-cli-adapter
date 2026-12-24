// Spec 044 (evals de las personalizaciones), Bloque 1 — pruebas unitarias del lector TOML mínimo (R1, R2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { flipEol } from './helpers/eol.mjs';
import { TOML_START, TOML_END, tomlMcpServers } from '../lib/targetkit/formats.mjs';
import { parseTomlMcpServers } from '../catalog/evals/lib/toml.mjs';

test('R1, R2: parsea tablas [mcp_servers.<id>], sub-tablas, strings con escapes, literales, enteros, booleanos y arrays en una línea', () => {
  const doc = [
    '[mcp_servers.docs]',
    'command = "node"',
    'args = ["-y", "pkg@1.0", \'--path=C:\\\\tmp\', "a, b", "c\\"d",   ]',
    'emptyArgs = []',
    'timeout = 30',
    'offset = -5',
    'zero = 0',
    'enabled = true',
    'debug = false',
    'escaped = "line1\\nline2\\t\\"quoted\\"\\\\end"',
    'emptyStr = ""',
    "literal = 'C:\\new\\tab#no-comment'",
    "emptyLit = ''",
    '"quoted.key" = "dot-val"',
    "'lit=key' = 'eq=val'",
    '',
    '[mcp_servers.docs.env]',
    'TOKEN = "abc"',
    '',
    '[mcp_servers.docs."sub.cfg"]',
    'flag = true',
    '',
    '# Reabrir la misma tabla conserva lo anterior y añade claves nuevas',
    '[mcp_servers.docs]',
    'extra = "ok"',
    '',
    '[mcp_servers."my.server"]',
    'command = "deno"',
    '',
    "[mcp_servers.'lit.server']",
    'command = "bun"'
  ].join('\n');

  const expected = {
    docs: {
      command: 'node',
      args: ['-y', 'pkg@1.0', '--path=C:\\\\tmp', 'a, b', 'c"d'],
      emptyArgs: [],
      timeout: 30,
      offset: -5,
      zero: 0,
      enabled: true,
      debug: false,
      escaped: 'line1\nline2\t"quoted"\\end',
      emptyStr: '',
      literal: 'C:\\new\\tab#no-comment',
      emptyLit: '',
      'quoted.key': 'dot-val',
      'lit=key': 'eq=val',
      env: { TOKEN: 'abc' },
      'sub.cfg': { flag: true },
      extra: 'ok'
    },
    'my.server': { command: 'deno' },
    'lit.server': { command: 'bun' }
  };

  assert.deepEqual(parseTomlMcpServers(doc), expected);
  assert.deepEqual(parseTomlMcpServers(flipEol(doc)), expected, 'CRLF debe producir el mismo objeto que LF');
});

test('R1, R2: lee el bloque real que escribe `tomlMcpServers` en `.codex/config.toml` y sobreescribe escalares/arrays con sub-tablas', () => {
  const generated = [
    'model = "gpt-5"',
    '',
    TOML_START,
    tomlMcpServers([
      {
        id: 'postgres',
        server: {
          command: 'node',
          args: ['./.chalc/mcp/postgres/dist/index.js'],
          retries: 3,
          readonly: true,
          env: { DB_ENV_FILE: './.env.local', 'db.host': 'localhost' }
        }
      }
    ]),
    TOML_END
  ].join('\n');

  assert.deepEqual(parseTomlMcpServers(generated), {
    postgres: {
      command: 'node',
      args: ['./.chalc/mcp/postgres/dist/index.js'],
      retries: 3,
      readonly: true,
      env: { DB_ENV_FILE: './.env.local', 'db.host': 'localhost' }
    }
  });

  // Una sub-tabla que coincide con una clave escalar o array anterior la sustituye por objeto sin fallar.
  const overridden = [
    '[mcp_servers.app]',
    'env = "texto"',
    'headers = ["a"]',
    '[mcp_servers.app.env]',
    'A = "1"',
    '[mcp_servers.app.headers]',
    'B = "2"'
  ].join('\n');

  assert.deepEqual(parseTomlMcpServers(overridden), {
    app: { env: { A: '1' }, headers: { B: '2' } }
  });
});

test('R1, R2: ignora comentarios fuera de comillas, otras tablas y arrays de tablas, pero preserva # dentro de cadenas', () => {
  const doc = [
    '# Comentario de cabecera',
    'orphan = "ignorado"',
    '[other_section]',
    'command = "ignorado"',
    '[mcp_servers]',
    'command = "sin-id"',
    '[mcp_servers.api] # comentario en cabecera',
    'url = "https://example.com/path#frag" # comentario tras valor',
    'escapedHash = "a\\"#todavia-cadena" # comentario real',
    "litHash = 'x#y' # otro comentario",
    '[[mcp_servers.api]]',
    'ignored = "array-de-tablas"',
    '[tools]',
    'ignored = "otra-tabla"'
  ].join('\n');

  assert.deepEqual(parseTomlMcpServers(doc), {
    api: {
      url: 'https://example.com/path#frag',
      escapedHash: 'a"#todavia-cadena',
      litHash: 'x#y'
    }
  });

  assert.deepEqual(parseTomlMcpServers(''), {});
  assert.deepEqual(parseTomlMcpServers(null), {});
  assert.deepEqual(parseTomlMcpServers(undefined), {});
});

test('R1, R2: ignora claves peligrosas (__proto__, constructor, prototype) en tablas, sub-tablas y propiedades', () => {
  const doc = [
    '[mcp_servers.__proto__]',
    'polluted = "no"',
    '[mcp_servers.constructor]',
    'polluted = "no"',
    '[mcp_servers.prototype]',
    'polluted = "no"',
    '[mcp_servers.safe.__proto__]',
    'polluted = "no"',
    '[mcp_servers.safe.constructor]',
    'polluted = "no"',
    '[mcp_servers.safe.prototype]',
    'polluted = "no"',
    '[mcp_servers.safe]',
    '__proto__ = "no"',
    'constructor = "no"',
    'prototype = "no"',
    'command = "node"'
  ].join('\n');

  const result = parseTomlMcpServers(doc);
  assert.equal(({}).polluted, undefined, 'Object.prototype no debe contaminarse');
  assert.equal(Object.getPrototypeOf(result), Object.prototype, 'el prototipo del mapa no debe alterarse');
  assert.equal(result.polluted, undefined);
  assert.deepEqual(Object.keys(result), ['safe']);
  assert.deepEqual(result.safe, { command: 'node' });
  assert.equal(Object.getPrototypeOf(result.safe), Object.prototype);
  assert.equal(Object.hasOwn(result.safe, '__proto__'), false);
  assert.equal(Object.hasOwn(result.safe, 'constructor'), false);
  assert.equal(Object.hasOwn(result.safe, 'prototype'), false);
});

test('R1, R2: ignora líneas malformadas y tipos no soportados sin perder las entradas válidas', () => {
  const doc = [
    '[mcp_servers."sin-cerrar]',
    'command = "ignorado"',
    '[mcp_servers..env]',
    'A = "ignorado"',
    '[mcp_servers.id invalido]',
    'command = "ignorado"',
    '[mcp_servers.ok]',
    'sin-igual',
    '= "sin-clave"',
    '"" = "clave-vacia"',
    'clave mala = "espacio"',
    '"clave sin cerrar = "x"',
    'vacio = ',
    'sinCerrarDoble = "hola # con hash',
    "sinCerrarSimple = 'hola",
    'escapeInvalido = "\\q"',
    'basuraDoble = "a" "b"',
    "basuraSimple = 'a' 'b'",
    "prefijoSimple = x'a'",
    "sufijoSimple = 'a'x",
    'flotante = 3.14',
    'guionBajo = 1_000',
    'enteroInvalido = 12abc',
    'prefijoNumero = abc12',
    'arrayConNumero = ["a", 123]',
    'arraySinCerrar = ["a", "b"',
    'arrayComillaAbierta = ["a", "sin-cerrar]',
    'arrayComaDoble = ["a",, "b"]',
    'arraySoloComa = [,]',
    'corcheteSoloAbre = [',
    'corcheteSoloCierra = ]',
    'corcheteConPrefijo = x]',
    'tablaInline = { a = "1" }',
    '[mcp_servers.cabecera-sin-cierre',
    'command = "node"',
    'args = ["index.js"]'
  ].join('\n');

  assert.deepEqual(parseTomlMcpServers(doc), {
    ok: { command: 'node', args: ['index.js'] }
  });
});
