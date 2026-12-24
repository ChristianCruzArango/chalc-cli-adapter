// relevance.mjs — clasificación de relevancia del proyecto (spec 044, R2, R2r, R3, R4). Responsabilidad
// ÚNICA: distinguir qué elementos del inventario son propios, de catálogo modificado o de catálogo genérico y
// aplicar las decisiones de `evals/relevance.json`. Razón de cambio: reglas de clasificación de relevancia.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { dirname } from 'node:path';
import { digestOf } from '../../gate/lib/integrity.mjs';
import { configDigest, treeDigest } from './digest.mjs';
import { validEquippedItems } from './equipped.mjs';
import {
  isRealInsideRoot,
  isSafeFile,
  readProjectFile,
  realDirInsideRoot,
  realPathInsideRoot,
  resolveInsideRoot
} from './fsutil.mjs';
import { isManagedHook } from './hooks.mjs';
import { itemLocations, readMcpServersFromFile } from './inventory.mjs';

// Reexportación conservada por compatibilidad con pruebas congeladas (`evals-block1-hardening`, `evals-review-relevance`).
export { RELEVANCE_REL, readOverrides, updateOverrides } from './overrides.mjs';

const START = '<!-- chalc:start -->';
const END = '<!-- chalc:end -->';
const MANAGED_MARK = 'chalc:managed';
const SKILL_MARK_FILE = '.chalc-managed';
const CURSOR_RULE_RE = /^\.cursor\/rules\/chalc-[^/]+\.mdc$/;

const occurrences = (text, marker) => text.split(marker).length - 1;
const pathMatches = (locPath, entryPath) => locPath === entryPath || locPath.startsWith(`${entryPath}/`);
const isManagedCursorRule = (relPath, text) => CURSOR_RULE_RE.test(relPath) && String(text ?? '').includes(MANAGED_MARK);

async function readProjectText(root, relPath) {
  const fullPath = root ? resolveInsideRoot(root, relPath) : null;
  return fullPath ? (await readProjectFile(root, fullPath)).text ?? '' : '';
}

async function cachedRealPath(root, relPath, cache) {
  if (cache.has(relPath)) return cache.get(relPath);
  const fullPath = resolveInsideRoot(root, relPath);
  const real = fullPath ? await realPathInsideRoot(root, fullPath) : null;
  cache.set(relPath, real);
  return real;
}

// Comprueba si un documento de instrucciones contiene ÚNICAMENTE un bloque HTML gestionado por chalc.
function isManagedInstructionsOnly(text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n');
  if (occurrences(norm, START) !== 1 || occurrences(norm, END) !== 1) return false;
  const from = norm.indexOf(START);
  const to = norm.indexOf(END);
  if (to < from) return false;
  return `${norm.slice(0, from)}${norm.slice(to + END.length)}`.trim().length === 0;
}

async function isManagedCommandFile(item, locPath, ctx) {
  if ((item.kind !== 'command' && item.kind !== 'skill') || !item.id.startsWith('chalc-')) return false;
  return String((await ctx.readTextFn(locPath)) ?? '').includes(MANAGED_MARK);
}

async function hasSkillMark(locPath, ctx) {
  if (!ctx.root) return false;
  const markPath = resolveInsideRoot(ctx.root, `${dirname(locPath)}/${SKILL_MARK_FILE}`);
  return Boolean(markPath && await isSafeFile(ctx.root, markPath));
}

async function mcpDigestAt(item, locPath, entry, ctx) {
  if (ctx.digestOfItem) return ctx.digestOfItem(item, entry);
  if (!ctx.root) return null;
  const servers = await readMcpServersFromFile(ctx.root, locPath, ctx.mcpCache);
  return Object.hasOwn(servers, item.id) ? configDigest(servers[item.id]) : null;
}

async function classifyMcpFromEquipped(item, locations, ctx) {
  const ownEntries = ctx.mcpOwn.get(item.id) || [];
  const expEntries = ctx.mcpExp.get(item.id) || [];
  if (!ownEntries.length && !expEntries.length) return null;
  if (ownEntries.some((e) => e.mcpKind === 'node-local') || expEntries.some((e) => e.mcpKind === 'node-local')) {
    return { origin: 'own', relevant: true, reason: 'mcp-node-local' };
  }
  for (const locPath of locations) {
    const entry = ownEntries.find((c) => c.path === locPath) || expEntries.find((c) => c.path === locPath);
    if (!entry) return { origin: 'catalog-modified', relevant: true, reason: 'catalog-modified' };
    if ((await mcpDigestAt(item, locPath, entry, ctx)) !== entry.digest) {
      return { origin: 'catalog-modified', relevant: true, reason: 'catalog-modified' };
    }
  }
  return { origin: 'catalog-generic', relevant: false, reason: 'catalog-generic' };
}

async function matchNonMcpEntry(locPath, nonMcp, ctx) {
  const direct = nonMcp.find((entry) => pathMatches(locPath, entry.path));
  if (direct || !ctx.root) return direct || null;
  const realLoc = await cachedRealPath(ctx.root, locPath, ctx.realCache);
  if (!realLoc) return null;
  for (const entry of nonMcp) {
    const realEntry = await cachedRealPath(ctx.root, entry.path, ctx.realCache);
    if (realEntry && (realLoc === realEntry || isRealInsideRoot(realEntry, realLoc))) return entry;
  }
  return null;
}

async function itemDigestAt(item, entry, ctx) {
  if (ctx.digestOfItem) return ctx.digestOfItem(item, entry);
  if (!ctx.root) return null;
  if (entry.kind !== 'skill') return digestOf(await ctx.readTextFn(entry.path));
  const skillDir = resolveInsideRoot(ctx.root, entry.path);
  const realDir = skillDir ? await realDirInsideRoot(ctx.root, skillDir) : null;
  return realDir ? treeDigest(realDir) : null;
}

async function classifyOtherFromEquipped(item, locations, ctx) {
  const pairs = [];
  for (const locPath of locations) {
    const entry = (await matchNonMcpEntry(locPath, ctx.ownNonMcp, ctx))
      || (await matchNonMcpEntry(locPath, ctx.expNonMcp, ctx));
    pairs.push([locPath, entry]);
  }
  if (!pairs.some(([, entry]) => entry)) return null;

  for (const [locPath, entry] of pairs) {
    if (!entry) {
      // R2j / R2d: sin entrada propia ni esperada para esta ubicación, usar las marcas de respaldo.
      const managed = await isManagedCommandFile(item, locPath, ctx)
        || (item.kind === 'skill' && await hasSkillMark(locPath, ctx));
      if (!managed) return { origin: 'catalog-modified', relevant: true, reason: 'catalog-modified' };
      continue;
    }
    if ((await itemDigestAt(item, entry, ctx)) !== entry.digest) {
      return { origin: 'catalog-modified', relevant: true, reason: 'catalog-modified' };
    }
  }
  return { origin: 'catalog-generic', relevant: false, reason: 'catalog-generic' };
}

async function baseClassification(item, ctx) {
  const locations = await itemLocations(ctx.root, item, ctx.mcpCache);
  if (ctx.registered.size) {
    const fromEquipped = item.kind === 'mcp'
      ? await classifyMcpFromEquipped(item, locations, ctx)
      : await classifyOtherFromEquipped(item, locations, ctx);
    if (fromEquipped) return fromEquipped;
  }
  // R2o: si el registro cubre este tipo, las marcas solo valen si `tipo:id` figura en el registro (R2j).
  const allowMarks = !ctx.registeredKinds.has(item.kind) || ctx.registered.has(`${item.kind}:${item.id}`);
  if (item.kind === 'instructions') {
    const text = await ctx.readTextFn(item.path);
    const managed = isManagedInstructionsOnly(text) || (allowMarks && isManagedCursorRule(item.path, text));
    return managed
      ? { origin: 'catalog-generic', relevant: false, reason: 'instructions-managed' }
      : { origin: 'own', relevant: true, reason: 'instructions-own' };
  }
  if (item.kind === 'hook' && !item.assistants?.includes('cursor') && await isManagedHook(item.id, ctx.readTextFn, ctx.hookCache)) {
    return { origin: 'catalog-generic', relevant: false, reason: 'managed-hook' };
  }
  if (allowMarks && await isManagedCommandFile(item, item.path, ctx)) {
    return { origin: 'catalog-generic', relevant: false, reason: 'managed-command' };
  }
  if (allowMarks && item.kind === 'skill' && ctx.root) {
    for (const locPath of locations) {
      if (await hasSkillMark(locPath, ctx)) {
        return { origin: 'catalog-generic', relevant: false, reason: 'catalog-generic' };
      }
    }
  }
  return { origin: 'own', relevant: true, reason: 'own' };
}

// R4c: una decisión explícita por `kind:id` prevalece siempre sobre una por `id` a secas.
function overrideDecision(item, include, exclude) {
  const qualified = `${item.kind}:${item.id}`;
  if (include.has(qualified)) return { relevant: true, reason: 'override-include' };
  if (exclude.has(qualified)) return { relevant: false, reason: 'override-exclude' };
  if (include.has(item.id)) return { relevant: true, reason: 'override-include' };
  if (exclude.has(item.id)) return { relevant: false, reason: 'override-exclude' };
  return null;
}

// Indexa entradas MCP por id en un Map (seguro frente a claves reservadas) y separa las no-MCP.
function indexEntries(list) {
  const mcp = new Map();
  const nonMcp = [];
  for (const entry of list) {
    if (entry.kind === 'mcp') {
      const bucket = mcp.get(entry.id) || [];
      bucket.push(entry);
      mcp.set(entry.id, bucket);
    } else {
      nonMcp.push(entry);
    }
  }
  return { mcp, nonMcp };
}

/**
 * Clasifica cada elemento de `items` añadiendo `origin`, `relevant` y `reason`.
 * Las decisiones explícitas en `overrides` (`include`/`exclude`, por `kind:id` o `id`) prevalecen.
 */
export async function classify(items, { root = '', equipped = null, overrides = null, readText = null, digestOfItem = null } = {}) {
  const readTextFn = readText || ((relPath) => readProjectText(root, relPath));
  const entries = validEquippedItems(equipped?.items, root);
  const expected = validEquippedItems(equipped?.expected, root);
  const allEntries = [...entries, ...expected];
  const ownIdx = indexEntries(entries);
  const expIdx = indexEntries(expected);
  const include = new Set(Array.isArray(overrides?.include) ? overrides.include : []);
  const exclude = new Set(Array.isArray(overrides?.exclude) ? overrides.exclude : []);
  const ctx = {
    root,
    mcpOwn: ownIdx.mcp,
    mcpExp: expIdx.mcp,
    ownNonMcp: ownIdx.nonMcp,
    expNonMcp: expIdx.nonMcp,
    registeredKinds: new Set(allEntries.map((entry) => entry.kind)),
    registered: new Set(allEntries.map((entry) => `${entry.kind}:${entry.id}`)),
    readTextFn,
    digestOfItem,
    realCache: new Map(),
    mcpCache: new Map(),
    hookCache: new Map()
  };

  const classified = [];
  for (const item of items) {
    let base;
    try {
      base = await baseClassification(item, ctx);
    } catch {
      base = { origin: 'catalog-modified', relevant: true, reason: 'catalog-modified' };
    }
    const override = overrideDecision(item, include, exclude);
    classified.push(override ? { ...item, origin: base.origin, ...override } : { ...item, ...base });
  }
  return classified;
}
