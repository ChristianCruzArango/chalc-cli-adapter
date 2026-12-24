// aicontext.mjs — archivos del proyecto que acompañan a «Crear evals con IA» (spec 044, R43).
// Responsabilidad ÚNICA: decidir qué archivos pueden enviarse como contexto y leerlos con las mismas
// garantías que las fuentes del elemento (sin enlaces, sin binarios, con presupuesto). Nunca salen secretos
// ni archivos ignorados por git. Razón de cambio: las reglas de qué contexto se envía.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { dirname, join, posix } from 'node:path';
import { projectTree } from './aisources.mjs';
import { cmp, inspectDirChain, isSafeFile, readProjectFile, resolveInsideRoot } from './fsutil.mjs';
import { gitIgnored } from './gitignored.mjs';
import { isPortableRelPath } from './workspace.mjs';

export const MAX_CONTEXT_FILES = 10;
export const MAX_CONTEXT_BYTES = 200 * 1024;
export const MAX_CONTEXT_FILE = 64 * 1024;
const MAX_MENTIONS = 500;

const SECRET_NAME = /^(?:\.env.*|.*\.(?:pem|key|p12|pfx)|id_rsa.*|\.npmrc|\.netrc|credentials.*|secrets.*)$/;
const VETOED_DIR = new Set(['.git', 'node_modules']);

/** `true` si la ruta es un secreto o está bajo una carpeta que nunca se envía. Vale para cualquier tramo. */
export function isExcluded(path) {
  const lower = String(path).toLowerCase();
  if (lower === '.chalc/evals-out' || lower.startsWith('.chalc/evals-out/')) return true;
  return lower.split('/').some(part => VETOED_DIR.has(part) || SECRET_NAME.test(part));
}

function validRel(path) {
  return typeof path === 'string' && isPortableRelPath(path) && !path.includes('\\') && path.length <= 4096
    && !/[\x00-\x1f\x7f]/.test(path) && !path.split('/').some(part => part === '.' || part === '..') && !isExcluded(path);
}

// Archivo regular sin enlaces en ningún tramo: ni el archivo ni sus carpetas.
async function isRegular(root, path) {
  const full = resolveInsideRoot(root, path);
  if (!full) return false;
  if (posix.dirname(path) !== '.' && (await inspectDirChain(root, dirname(full))).status !== 'ok') return false;
  return isSafeFile(root, full);
}

/** Las rutas de `paths` que git ignora. Sin git se aplica `.gitignore` de forma conservadora. */
export function ignoredByGit(root, paths, runGit) {
  return gitIgnored(root, paths, runGit);
}

// Solo rutas válidas, regulares y no ignoradas, sin repetir y en el orden recibido.
async function sendable(root, paths) {
  const regular = [];
  for (const path of new Set(paths)) {
    if (validRel(path) && await isRegular(root, path)) regular.push(path);
  }
  const ignored = await ignoredByGit(root, regular);
  return regular.filter(path => !ignored.has(path));
}

function mentionsOf(text) {
  const words = new Set();
  for (const [raw] of text.matchAll(/[\p{L}\p{N}_@.~-]+(?:\/[\p{L}\p{N}_@.~-]+)*/gu)) {
    const word = raw.replace(/^\.\//, '').replace(/\.+$/, '');
    if (word.includes('/') || /\.[A-Za-z0-9]{1,8}$/.test(word)) words.add(word);
    if (words.size >= MAX_MENTIONS) break;
  }
  return words;
}

/** Archivos del proyecto que las fuentes del elemento nombran, por ruta desde la raíz o desde su carpeta. */
export async function citedFiles(root, sources, { max = 20 } = {}) {
  const own = new Set(sources.map(source => source.path));
  const candidates = new Set();
  for (const { path, text } of sources) {
    for (const word of mentionsOf(text)) {
      candidates.add(word);
      candidates.add(posix.join(posix.dirname(path), word));
    }
  }
  const found = await sendable(root, [...candidates].filter(path => !own.has(path)));
  return found.sort(cmp).slice(0, max);
}

/** Lee `paths` como texto dentro del presupuesto. Lo que no cabe, no es texto o no puede enviarse se omite. */
export async function readContext(root, paths, { maxBytes = MAX_CONTEXT_BYTES, maxFile = MAX_CONTEXT_FILE, maxFiles = 20 } = {}) {
  const files = [];
  for (const path of await sendable(root, paths)) {
    if (files.length >= maxFiles || maxBytes <= 0) break;
    const limit = Math.min(maxFile, maxBytes);
    const { text } = await readProjectFile(root, join(root, path), { maxBytes: limit, followLinks: false });
    if (typeof text !== 'string' || text.includes('\0') || text.includes('\uFFFD')) continue;
    maxBytes -= Buffer.byteLength(text);
    files.push({ path, text });
  }
  return files;
}

async function isText(root, path) {
  const { text } = await readProjectFile(root, join(root, path), { maxBytes: MAX_CONTEXT_FILE, followLinks: false });
  return typeof text === 'string' && !text.includes('\0') && !text.includes('\uFFFD');
}

/** Valida el contexto que elige el usuario: hasta 10 archivos de texto enviables. Nombra el que falla. */
export async function userContext(root, rels) {
  const invalid = path => ({ ok: false, reason: 'invalid-context', path });
  if (!Array.isArray(rels) || rels.length > MAX_CONTEXT_FILES) return invalid('');
  const paths = [];
  for (const rel of rels) {
    const path = typeof rel === 'string' ? rel.replace(/^\.\//, '') : '';
    if (!path || (await sendable(root, [path])).length !== 1 || !await isText(root, path)) return invalid(typeof rel === 'string' ? rel : '');
    if (!paths.includes(path)) paths.push(path);
  }
  return { ok: true, paths };
}

/** El árbol del proyecto sin secretos ni ignorados: lo que el usuario o la IA pueden elegir como contexto. */
export async function contextTree(root, { max = 300 } = {}) {
  const all = (await projectTree(root, { max: 5000 })).filter(validRel);
  const ignored = await ignoredByGit(root, all);
  return all.filter(path => !ignored.has(path)).slice(0, Math.max(0, max));
}
