// inventory.mjs — inventario de personalizaciones de un proyecto (spec 044, R1, R1b–R1j, R2r).
// Responsabilidad ÚNICA: escanear skills, servidores MCP, agentes, comandos/prompts, hooks e instrucciones
// de los cinco asistentes soportados y devolver una lista deduplicada y ordenada. Razón de cambio: nuevas
// ubicaciones de personalización o formatos de declaración.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readEquipped } from './equipped.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { FORBIDDEN_KEYS, cmp, isProjectFile, readProjectFile, realDirInsideRoot, resolveInsideRoot } from './fsutil.mjs';
import { CURSOR_HOOKS_FILE, HOOK_FILES } from './hooks.mjs';
import { parseJsoncObject } from './jsonc.mjs';
import { LAYOUT } from './layout.mjs';
import { inspectTomlMcp } from './toml.mjs';

const MCP_ORDER = ['claude', 'antigravity', 'codex', 'copilot', 'cursor'];
const MCP_BY_PATH = new Map(Object.values(LAYOUT).map((layout) => [layout.mcpFile.join('/'), layout]));
// R1c: `.agents/skills` lo usan Antigravity (skills y comandos) y Codex (comandos `chalc-*`).
export const SHARED_SKILL_ASSISTANTS = { '.agents/skills': ['antigravity', 'codex'] };
const MAX_SUBDIR_DEPTH = 8;
const MAX_DIR_FILES = 2000;
export const AGENT_DIRS = [
  { dir: ['.claude', 'agents'], suffix: '.md', assistants: ['claude'] },
  { dir: ['.github', 'agents'], suffix: '.agent.md', assistants: ['copilot'] }
];
export const COMMAND_DIRS = [
  { dir: ['.claude', 'commands'], suffix: '.md', assistants: ['claude'] },
  { dir: ['.cursor', 'commands'], suffix: '.md', assistants: ['cursor'] },
  { dir: ['.github', 'prompts'], suffix: '.prompt.md', assistants: ['copilot'] }
];
const INSTRUCTION_DIRS = [
  { dir: ['.github', 'instructions'], suffix: '.instructions.md', assistants: ['copilot'] },
  { dir: ['.cursor', 'rules'], suffix: '.mdc', assistants: ['cursor'] }
];

async function readJsoncFile(root, fullPath) {
  const { text } = await readProjectFile(root, fullPath);
  return text === null ? null : parseJsoncObject(text);
}

async function listDirEntries(root, fullPath) {
  const realDir = await realDirInsideRoot(root, fullPath);
  if (!realDir) return [];
  try { return (await readdir(realDir)).sort(cmp); } catch { return []; }
}

// R1i, R1j: recorre subcarpetas de forma iterativa sin seguir carpetas enlazadas (`lstat`), acotado a
// MAX_SUBDIR_DEPTH niveles y MAX_DIR_FILES archivos totales por carpeta raíz, en orden determinista;
// un archivo enlazado cuyo destino real quede dentro del proyecto cuenta como archivo.
async function walkRegularFiles(root, baseDir, suffix) {
  const realBase = await realDirInsideRoot(root, baseDir);
  if (!realBase) return [];
  const stack = [{ rel: '', depth: 0 }];
  const found = [];
  let seen = 0;
  while (stack.length && seen < MAX_DIR_FILES) {
    const { rel, depth } = stack.pop();
    const current = rel ? join(realBase, ...rel.split('/')) : realBase;
    let names;
    try { names = (await readdir(current)).sort(cmp); } catch { continue; }
    const dirs = [];
    for (const name of names) {
      const childPath = join(current, name);
      let info;
      try { info = await lstat(childPath); } catch { continue; }
      const childRel = rel ? `${rel}/${name}` : name;
      if (info.isDirectory()) {
        if (depth < MAX_SUBDIR_DEPTH) dirs.push({ rel: childRel, depth: depth + 1 });
        continue;
      }
      if (!info.isFile() && !(info.isSymbolicLink() && await isProjectFile(root, childPath))) continue;
      seen += 1;
      if (name.endsWith(suffix)) found.push(childRel);
      if (seen >= MAX_DIR_FILES) break;
    }
    for (let i = dirs.length - 1; i >= 0; i -= 1) stack.push(dirs[i]);
  }
  return found.sort(cmp);
}

function narrowAssistants(candidates, equipped, fallback = candidates) {
  if (!equipped.length) return fallback;
  const matched = candidates.filter((assistant) => equipped.includes(assistant));
  return matched.length ? matched : fallback;
}

// R1g: filtra claves prohibidas de un objeto de servidores JSON señalando si apareció alguna.
function extractJsonMcpServers(parsed, key) {
  const servers = parsed && Object.hasOwn(parsed, key) ? parsed[key] : null;
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) {
    return { servers: {}, hasReserved: false };
  }
  const clean = {};
  let hasReserved = false;
  for (const [id, cfg] of Object.entries(servers)) {
    if (FORBIDDEN_KEYS.has(id)) { hasReserved = true; continue; }
    clean[id] = cfg;
  }
  return { servers: clean, hasReserved };
}

// R1f, R1g, R1h, R2r: lee y parsea un archivo MCP (JSONC o TOML) como mucho una vez si se pasa `cache`.
async function readMcpFile(root, relPath, cache = null) {
  if (cache?.has(relPath)) return cache.get(relPath);
  const empty = { servers: {}, hasReserved: false };
  const layout = MCP_BY_PATH.get(relPath);
  if (!layout || !root) { cache?.set(relPath, empty); return empty; }
  const { text } = await readProjectFile(root, join(root, ...relPath.split('/')));
  let result = empty;
  if (text !== null) {
    result = layout.mcpFormat === 'toml'
      ? inspectTomlMcp(text)
      : extractJsonMcpServers(parseJsoncObject(text), layout.mcpKey);
  }
  cache?.set(relPath, result);
  return result;
}

/** Lee los servidores MCP declarados en `relPath` (JSONC o TOML según `LAYOUT`). Devuelve `{ [id]: config }`. */
export async function readMcpServersFromFile(root, relPath, cache = null) {
  return (await readMcpFile(root, relPath, cache)).servers;
}

// Inserta o fusiona un elemento por `kind:id`: gana el primero en precedencia y se unen sus `assistants`.
function upsert(map, item) {
  const key = `${item.kind}:${item.id}`;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { ...item, assistants: [...new Set(item.assistants)].sort(cmp) });
    return;
  }
  existing.assistants = [...new Set([...existing.assistants, ...item.assistants])].sort(cmp);
}

// Agrupa los asistentes que comparten `skillsDir` respetando la precedencia de deduplicación.
function skillSources(equipped = []) {
  const byPath = new Map();
  for (const assistant of MCP_ORDER) {
    const dir = LAYOUT[assistant].skillsDir;
    const key = dir.join('/');
    if (!byPath.has(key)) byPath.set(key, { dir, assistants: [] });
    byPath.get(key).assistants.push(assistant);
  }
  const sources = [...byPath.entries()].map(([key, src]) => {
    const candidates = SHARED_SKILL_ASSISTANTS[key] || src.assistants;
    return { dir: src.dir, assistants: narrowAssistants(candidates, equipped, src.assistants) };
  });
  return [
    ...sources,
    { dir: ['.github', 'skills'], assistants: ['copilot'] },
    { dir: ['skills'], assistants: equipped }
  ];
}

async function scanSkills(root, map, equipped) {
  for (const { dir, assistants } of skillSources(equipped)) {
    for (const id of await listDirEntries(root, join(root, ...dir))) {
      const { text } = await readProjectFile(root, join(root, ...dir, id, 'SKILL.md'));
      if (text === null) continue;
      const fm = parseFrontmatter(text);
      upsert(map, { kind: 'skill', id, name: fm.name || id, description: fm.description, path: [...dir, id, 'SKILL.md'].join('/'), assistants });
    }
  }
}

async function scanMcps(root, map) {
  const cache = new Map();
  for (const assistant of MCP_ORDER) {
    const rel = LAYOUT[assistant].mcpFile.join('/');
    const { servers, hasReserved } = await readMcpFile(root, rel, cache);
    for (const id of Object.keys(servers).sort(cmp)) {
      upsert(map, { kind: 'mcp', id, name: id, description: '', path: rel, assistants: [assistant] });
    }
    if (hasReserved) {
      upsert(map, { kind: 'mcp', id: rel, name: rel, description: '', path: rel, assistants: [assistant] });
    }
  }
}

async function scanMarkdownDir(root, map, { kind, dir, suffix, assistants }) {
  for (const relFile of await walkRegularFiles(root, join(root, ...dir), suffix)) {
    const baseName = relFile.slice(relFile.lastIndexOf('/') + 1);
    if (baseName.length <= suffix.length) continue;
    const id = relFile.slice(0, -suffix.length);
    const { text } = await readProjectFile(root, join(root, ...dir, ...relFile.split('/')));
    if (text === null) continue;
    const fm = parseFrontmatter(text);
    upsert(map, { kind, id, name: fm.name || id, description: fm.description, path: [...dir, ...relFile.split('/')].join('/'), assistants });
  }
}

async function scanClaudeHooks(root, map) {
  for (const rel of HOOK_FILES) {
    const parsed = await readJsoncFile(root, join(root, ...rel.split('/')));
    const hooks = parsed?.hooks;
    if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) continue;
    for (const [id, value] of Object.entries(hooks)) {
      if (FORBIDDEN_KEYS.has(id)) continue;
      if (Array.isArray(value) ? !value.length : !value) continue;
      upsert(map, { kind: 'hook', id, name: id, description: '', path: rel, assistants: ['claude'] });
    }
  }
}

// R1e, R1h: `.cursor/hooks.json` (`{ version, hooks: { <evento>: [{ command }] } }`).
async function scanCursorHooks(root, map) {
  const parsed = await readJsoncFile(root, join(root, ...CURSOR_HOOKS_FILE.split('/')));
  const hooks = parsed?.hooks;
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return;
  for (const [id, entries] of Object.entries(hooks)) {
    if (FORBIDDEN_KEYS.has(id)) continue;
    if (!Array.isArray(entries) || !entries.length) continue;
    upsert(map, { kind: 'hook', id, name: id, description: '', path: CURSOR_HOOKS_FILE, assistants: ['cursor'] });
  }
}

function instructionSources(equipped = []) {
  const byPath = new Map();
  for (const [assistant, layout] of Object.entries(LAYOUT)) {
    const rel = layout.rulesFile.join('/');
    if (!byPath.has(rel)) byPath.set(rel, []);
    byPath.get(rel).push(assistant);
  }
  const entries = [...byPath.entries()].map(([rel, assistants]) => [
    rel,
    narrowAssistants(assistants, equipped)
  ]);
  entries.push(['.github/copilot-instructions.md', ['copilot']], ['GEMINI.md', ['antigravity']]);
  return entries;
}

async function scanInstructions(root, map, equipped) {
  for (const [rel, assistants] of instructionSources(equipped)) {
    const { text } = await readProjectFile(root, join(root, ...rel.split('/')));
    if (text === null) continue;
    upsert(map, { kind: 'instructions', id: rel, name: rel, description: '', path: rel, assistants });
  }
  for (const { dir, suffix, assistants } of INSTRUCTION_DIRS) {
    for (const relFile of await walkRegularFiles(root, join(root, ...dir), suffix)) {
      const { text } = await readProjectFile(root, join(root, ...dir, ...relFile.split('/')));
      if (text === null) continue;
      const rel = [...dir, ...relFile.split('/')].join('/');
      upsert(map, { kind: 'instructions', id: rel, name: rel, description: '', path: rel, assistants });
    }
  }
}

/** Todas las rutas relativas en `root` donde existe `item` (incluye `item.path`, sin duplicar). */
export async function itemLocations(root, item, mcpCache = null) {
  const found = new Set(item.path ? [item.path] : []);
  if (!root) return [...found];
  if (item.kind === 'skill') {
    for (const { dir } of skillSources()) {
      const rel = [...dir, item.id, 'SKILL.md'].join('/');
      const full = resolveInsideRoot(root, rel);
      if (full && await isProjectFile(root, full)) found.add(rel);
    }
  } else if (item.kind === 'mcp') {
    for (const assistant of MCP_ORDER) {
      const rel = LAYOUT[assistant].mcpFile.join('/');
      if (Object.hasOwn(await readMcpServersFromFile(root, rel, mcpCache), item.id)) found.add(rel);
    }
  } else if (item.kind === 'agent' || item.kind === 'command') {
    const dirs = item.kind === 'agent' ? AGENT_DIRS : COMMAND_DIRS;
    for (const { dir, suffix } of dirs) {
      const rel = [...dir, `${item.id}${suffix}`].join('/');
      const full = resolveInsideRoot(root, rel);
      if (full && await isProjectFile(root, full)) found.add(rel);
    }
  }
  return [...found];
}

/** Escanea todas las personalizaciones del proyecto en `root`, ordenadas por `kind` y luego `id`. */
export async function inventory(root) {
  const map = new Map();
  const equipped = (await readEquipped(root))?.assistants || [];
  await scanSkills(root, map, equipped);
  await scanMcps(root, map);
  for (const source of AGENT_DIRS) await scanMarkdownDir(root, map, { kind: 'agent', ...source });
  for (const source of COMMAND_DIRS) await scanMarkdownDir(root, map, { kind: 'command', ...source });
  await scanClaudeHooks(root, map);
  await scanCursorHooks(root, map);
  await scanInstructions(root, map, equipped);
  return [...map.values()].sort((a, b) => cmp(a.kind, b.kind) || cmp(a.id, b.id));
}
