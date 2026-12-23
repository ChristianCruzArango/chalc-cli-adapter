// S-11 — un servidor MCP stdio que nunca envía fin de línea no puede agotar la memoria del CLI.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createStdioClient } from '../cli/mcp/client.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

test('the stdio buffer is capped and the request fails cleanly', async (tc) => {
  const dir = await tempDir(tc, 'chalc-s11-mcp-');
  await writeFile(join(dir, 'flood.mjs'), "const s = 'x'.repeat(1 << 20); const w = () => process.stdout.write(s, w); w();");
  // El plazo es holgado a propósito: lo que tiene que cortar es el TOPE del buffer, no el reloj. Con 10 s, en
  // Node 20 y la suite entera en paralelo, el servidor no llegaba a escribir 8 MiB y ganaba el timeout de
  // `initialize` (fallo intermitente en la réplica de CI). Si el tope dejara de actuar, el test falla igual.
  const client = createStdioClient({ command: process.execPath, args: ['flood.mjs'], cwd: dir, timeoutMs: 120000 });
  await assert.rejects(() => client.start(), /sin fin de línea|terminó|without a line break|exited/);
  await client.stop();
});
