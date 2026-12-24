// equipped.mjs — registro de los elementos que chalc equipó en el proyecto (spec 044, R2, R3, R25).
// Responsabilidad ÚNICA: calcular, escribir y leer `.chalc/evals/equipped.json` con las huellas de lo que
// quedó escrito en disco. Razón de cambio: el esquema o las categorías registradas en `equipped.json`.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { dirname, join } from 'node:path';
import { digestOf } from '../../gate/lib/integrity.mjs';
import { configDigest, treeDigest } from './digest.mjs';
import { cmp, readRegularFile, readSafeFile, realDirInsideRoot, resolveInsideRoot, writeAtomicFile } from './fsutil.mjs';
import { readMcpServersFromFile } from './inventory.mjs';
import { LAYOUT } from './layout.mjs';

export { resolveInsideRoot } from './fsutil.mjs';
export const EQUIPPED_REL = '.chalc/evals/equipped.json';
const VALID_KINDS = new Set(['skill', 'mcp', 'agent', 'command', 'instructions', 'hook']);
const entryKey = (item) => `${item.kind}:${item.id}:${item.path}`;
const compareEntry = (a, b) => cmp(a.kind, b.kind) || cmp(a.id, b.id) || cmp(a.path, b.path);
// Copilot añade `type: 'stdio'` por defecto al escribir servidores MCP (ver `targets/copilot.mjs`).
const expectedMcpServer = (targetName, server) => (
  targetName === 'copilot' ? { type: 'stdio', ...server } : server
);

/** Filtra las entradas válidas de `equipped.json` (R2g, R2i). Único punto de validación para `readEquipped` y `classify`. */
export function validEquippedItems(items, root = '') {
  if (!Array.isArray(items)) return [];
  return items.filter((entry) => (
    entry
    && typeof entry === 'object'
    && VALID_KINDS.has(entry.kind)
    && typeof entry.id === 'string'
    && typeof entry.digest === 'string'
    && resolveInsideRoot(root, entry.path) !== null
  ));
}

/** Construye `{ version: 1, items }` con las huellas de lo equipado para `targetName` en `root`. */
export async function buildEquipped(root, { targetName = 'claude', skills = [], mcps = [], agents = [], commands = [], instructions = [] } = {}) {
  const layout = LAYOUT[targetName] || LAYOUT.claude;
  const byKey = new Map();
  const put = (item) => byKey.set(entryKey(item), item);

  for (const id of [...new Set(skills)]) {
    const rel = [...layout.skillsDir, id].join('/');
    const dir = resolveInsideRoot(root, rel);
    const realDir = dir ? await realDirInsideRoot(root, dir) : null;
    if (!realDir) continue;
    put({ kind: 'skill', id, path: rel, digest: await treeDigest(realDir) });
  }

  for (const [kind, list] of [['command', commands], ['agent', agents], ['instructions', instructions]]) {
    for (const { id, path } of list) {
      const fullPath = resolveInsideRoot(root, path);
      const content = fullPath ? await readRegularFile(fullPath) : null;
      if (content === null) continue;
      put({ kind, id, path, digest: digestOf(content) });
    }
  }

  if (mcps.length) {
    const mcpRel = layout.mcpFile.join('/');
    const servers = await readMcpServersFromFile(root, mcpRel);
    for (const mcp of mcps) {
      if (!Object.hasOwn(servers, mcp.id)) continue;
      // R2c: si viene `mcp.server` (config del catálogo), se usa para la huella en lugar del disco
      // (que puede conservar una versión modificada por el usuario cuando se equipa sin `--force`).
      const server = mcp.server ? expectedMcpServer(targetName, mcp.server) : servers[mcp.id];
      const entry = { kind: 'mcp', id: mcp.id, path: mcpRel, digest: configDigest(server) };
      if (mcp.mcpKind) entry.mcpKind = mcp.mcpKind;
      put(entry);
    }
  }

  const items = [...byKey.values()].sort(compareEntry);
  return { version: 1, items };
}

function mergeEntries(previous, fresh, excludeKeys = null) {
  const byKey = new Map();
  for (const item of previous || []) byKey.set(entryKey(item), item);
  for (const item of fresh || []) byKey.set(entryKey(item), item);
  if (excludeKeys) {
    for (const key of excludeKeys) byKey.delete(key);
  }
  return [...byKey.values()].sort(compareEntry);
}

/** Escribe `.chalc/evals/equipped.json` acumulando entradas sin lanzar en ruta insegura (R2m); devuelve `{ status, rel, data }`. */
export async function saveEquipped(root, spec = {}) {
  const previous = await readEquipped(root);
  const fresh = await buildEquipped(root, spec);
  const items = mergeEntries(previous?.items, fresh.items);
  const itemKeys = new Set(items.map(entryKey));
  const expected = mergeEntries(previous?.expected, validEquippedItems(spec.expected, root), itemKeys);
  const assistants = [...new Set([...(previous?.assistants || []), spec.targetName].filter(Boolean))].sort(cmp);
  const data = { version: 1, assistants, items, ...(expected.length ? { expected } : {}) };
  const file = join(root, ...EQUIPPED_REL.split('/'));
  const written = await writeAtomicFile(root, dirname(file), 'equipped.json', `${JSON.stringify(data, null, 2)}\n`);
  return written ? { status: 'ok', rel: EQUIPPED_REL, data } : { status: 'unsafe', rel: EQUIPPED_REL, data: null };
}

/** Compatibilidad con pruebas congeladas: escribe `equipped.json` y rechaza si la ruta no es segura. */
export async function writeEquipped(root, spec = {}) {
  const saved = await saveEquipped(root, spec);
  if (saved.status !== 'ok') throw new Error('Unsafe equipped.json path');
  return { rel: saved.rel, data: saved.data };
}

/** Lee `.chalc/evals/equipped.json` en `root`, descartando entradas inválidas (R2g, R2i), o null si falta o no es válido. */
export async function readEquipped(root) {
  const file = await readSafeFile(root, join(root, ...EQUIPPED_REL.split('/')));
  if (file.status !== 'ok') return null;
  try {
    const parsed = JSON.parse(file.text);
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1 || !Array.isArray(parsed.items)) return null;
    const out = { version: 1, items: validEquippedItems(parsed.items, root) };
    if (Array.isArray(parsed.assistants)) {
      out.assistants = parsed.assistants.filter((entry) => typeof entry === 'string');
    }
    if (Array.isArray(parsed.expected)) {
      out.expected = validEquippedItems(parsed.expected, root);
    }
    return out;
  } catch {
    return null;
  }
}
