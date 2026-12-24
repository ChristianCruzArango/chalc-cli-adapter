// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 3 — tests Red de la segunda revisión
// sobre claves con punto en el lector TOML mínimo de Codex (R2).
//
// Contrato fijado por estos tests:
// - En `.codex/config.toml`, dentro de `[mcp_servers.<id>]`, una clave con punto (p. ej. `env.API = "s"`,
//   `env.nested.TOKEN = "a"` o `env."API.KEY" = "1"`) no puede descartarse en silencio:
//   * Cambiar su valor debe cambiar la huella del servidor (`configDigest(servers.x)`).
//   * Cambiar solo el fin de línea (`flipEol`, regla Windows 12) conserva la misma huella.
//   * `classify` detecta la edición respecto a la huella equipada y clasifica el MCP como `catalog-modified`.
//   * Claves con punto que incluyan segmentos prohibidos (`__proto__`, `constructor`, `prototype`)
//     nunca contaminan `Object.prototype`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { flipEol } from './helpers/eol.mjs';
import { configDigest } from '../catalog/evals/lib/digest.mjs';
import { inventory, readMcpServersFromFile } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

async function digestOfServer(t, tomlText, serverId = 'x', prefix = 'chalc-044-rev2-toml-') {
  const dir = await tempDir(t, prefix);
  await writeFiles(dir, { '.codex/config.toml': tomlText });
  const servers = await readMcpServersFromFile(dir, '.codex/config.toml');
  assert.ok(Object.hasOwn(servers, serverId), `el servidor ${serverId} debe existir en .codex/config.toml`);
  return { dir, servers, digest: configDigest(servers[serverId]) };
}

test('R2: `[mcp_servers.x]` con clave con punto (`env.API = "s"`) cambia la huella del servidor al modificar su valor y se detecta como catalog-modified', async (t) => {
  const v1 = '[mcp_servers.x]\ncommand = "node"\nenv.API = "s"\n';
  const v2 = '[mcp_servers.x]\ncommand = "node"\nenv.API = "otro"\n';

  const r1 = await digestOfServer(t, v1, 'x', 'chalc-044-rev2-toml-dot1-');
  const r1Crlf = await digestOfServer(t, flipEol(v1), 'x', 'chalc-044-rev2-toml-dot1-crlf-');
  const r2 = await digestOfServer(t, v2, 'x', 'chalc-044-rev2-toml-dot2-');

  assert.equal(r1Crlf.digest, r1.digest, 'CRLF y LF del mismo TOML con clave con punto deben dar la misma huella');
  assert.notEqual(
    r2.digest,
    r1.digest,
    'cambiar el valor de `env.API` en `[mcp_servers.x]` debe cambiar la huella del servidor'
  );

  // Flujo con classify: si equipado tenía `env.API = "s"` y en disco está `env.API = "otro"` → catalog-modified.
  const [classified] = await classify(await inventory(r2.dir), {
    root: r2.dir,
    equipped: { version: 1, items: [{ kind: 'mcp', id: 'x', path: '.codex/config.toml', digest: r1.digest }] }
  });
  assert.deepEqual(
    [classified.origin, classified.relevant, classified.reason],
    ['catalog-modified', true, 'catalog-modified']
  );

  // También con claves con punto anidadas o con segmentos entrecomillados (`env."API.KEY"`).
  const q1 = '[mcp_servers.x]\ncommand = "node"\nenv."API.KEY" = "uno"\n';
  const q2 = '[mcp_servers.x]\ncommand = "node"\nenv."API.KEY" = "dos"\n';
  const rq1 = await digestOfServer(t, q1, 'x', 'chalc-044-rev2-toml-q1-');
  const rq2 = await digestOfServer(t, q2, 'x', 'chalc-044-rev2-toml-q2-');
  assert.notEqual(rq2.digest, rq1.digest, 'cambiar `env."API.KEY"` debe cambiar la huella del servidor');

  // Seguridad: claves con punto que nombran `__proto__`/`constructor`/`prototype` no contaminan el prototipo.
  const protoDoc = '[mcp_servers.x]\ncommand = "node"\n__proto__.polluted = "no"\nenv.__proto__.polluted = "no"\n';
  await digestOfServer(t, protoDoc, 'x', 'chalc-044-rev2-toml-proto-');
  assert.equal(({}).polluted, undefined, 'Object.prototype no debe contaminarse con claves con punto peligrosas');
});
