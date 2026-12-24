// improvefiles.mjs — aplicar en la carpeta de trabajo los archivos que devuelve un proveedor de texto (spec 044,
// R33, R52). Responsabilidad ÚNICA: aceptar solo texto completo dentro del elemento y no reemplazar nunca un archivo
// que no se envió entero. Razón de cambio: qué puede proponer quien mejora sin acceso a los archivos.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { inspectDirChain } from './fsutil.mjs';
import { isPortableRelPath, writeInsideDir } from './workspace.mjs';

const MAX_FILES = 20;
const MAX_TOTAL_BYTES = 256 * 1024;
// Un archivo nuevo solo puede ser documentación o datos, nunca algo ejecutable.
const NEW_FILE_RE = /\.(?:md|mdc|txt|json|ya?ml|toml)$/i;

function skillFolders(item) {
  return item.kind === 'skill' ? item.paths.filter((path) => posix.basename(path) === 'SKILL.md').map((path) => posix.dirname(path)) : [];
}

const isPlainPath = (path) => isPortableRelPath(path) && !path.includes('\\') && posix.normalize(path) === path
  && !path.startsWith('../') && !path.startsWith('/');

const exists = async (path) => { try { await lstat(path); return true; } catch { return false; } };

async function canWrite(workspace, { path, sent, folders }) {
  if (!isPlainPath(path)) return false;
  if (sent.has(path)) return true;
  return folders.some((folder) => path.startsWith(`${folder}/`)) && NEW_FILE_RE.test(path) && !await exists(join(workspace, path));
}

/** Escribe `files` (`[{ path, content }]`) en `workspace`. `sources` son los archivos que se enviaron enteros. */
export async function applyFiles({ workspace, item, sources, files }) {
  const reject = (reason) => ({ ok: false, reason });
  if (!Array.isArray(files) || !files.length || files.some((f) => typeof f?.path !== 'string' || typeof f.content !== 'string')) return reject('unparseable');
  const total = files.reduce((sum, { content }) => sum + Buffer.byteLength(content), 0);
  if (files.length > MAX_FILES || total > MAX_TOTAL_BYTES) return reject('too-large');
  const allowed = { sent: new Set(sources.map(({ path }) => path)), folders: skillFolders(item) };
  // Primero se valida todo: una propuesta con un archivo inválido no se aplica a medias.
  for (const { path, content } of files) {
    if (content.includes('\0') || !await canWrite(workspace, { path, ...allowed })) return reject('unsafe-path');
  }
  for (const { path, content } of files) {
    const full = join(workspace, path);
    const dir = dirname(full);
    if (dir !== workspace && (await inspectDirChain(workspace, dir, { create: true })).status !== 'ok') return reject('unsafe-path');
    if (!await writeInsideDir(workspace, full, content)) return reject('unsafe-path');
  }
  return { ok: true };
}
