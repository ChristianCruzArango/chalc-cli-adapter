// evalfile.mjs — lectura y listado seguro de archivos de eval en YAML acotado y JSON (spec 044, R6).
// Responsabilidad ÚNICA: leer archivos `.eval.yaml` y `.eval.json` sin seguir enlaces ni superar 1 MiB,
// validar la seguridad de sus claves JSON de forma iterativa y listar `evals/` con topes acotados.
// Razón de cambio: políticas de E/S segura o formatos admitidos en archivos de eval.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { FORBIDDEN_KEYS, cmp, inspectRegularDir, openSafeRead, resolveInsideRoot } from './fsutil.mjs';
import { MAX_YAML_DEPTH, parseYamlSubset } from './yamlsubset.mjs';

export { parseYamlSubset } from './yamlsubset.mjs';

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_LIST_DEPTH = 8;
const MAX_LIST_FILES = 2000;

const isEvalName = (name) => name.endsWith('.eval.yaml') || name.endsWith('.eval.json');

// Verifica de forma iterativa que un valor JSON no contiene claves prohibidas ni supera MAX_YAML_DEPTH.
export function inspectJsonValue(rootValue) {
  const stack = [{ node: rootValue, depth: 1 }];
  while (stack.length) {
    const { node, depth } = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (depth > MAX_YAML_DEPTH) return 'too-deep';
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i -= 1) stack.push({ node: node[i], depth: depth + 1 });
      continue;
    }
    for (const key of Object.keys(node)) {
      if (FORBIDDEN_KEYS.has(key)) return 'forbidden-key';
      stack.push({ node: node[key], depth: depth + 1 });
    }
  }
  return null;
}

// Confirma que ningún segmento de directorio entre `root` y `dirname(fullPath)` es un enlace simbólico.
async function hasRegularAncestors(root, fullPath) {
  const base = resolve(root);
  const parent = dirname(resolve(fullPath));
  if (parent === base) return true;
  const rel = relative(base, parent);
  let cur = base;
  for (const part of rel.split(sep)) {
    cur = join(cur, part);
    if ((await inspectRegularDir(root, cur)).status !== 'ok') return false;
  }
  return true;
}

function parseEvalContent(file, text) {
  if (file.endsWith('.eval.json')) {
    let parsed;
    try { parsed = JSON.parse(text); } catch {
      return { ok: false, errors: [{ file, code: 'invalid-json' }] };
    }
    const jsonErr = inspectJsonValue(parsed);
    return jsonErr ? { ok: false, errors: [{ file, code: jsonErr }] } : { ok: true, value: parsed };
  }
  if (file.endsWith('.eval.yaml')) {
    const parsed = parseYamlSubset(text);
    return parsed.ok
      ? { ok: true, value: parsed.value }
      : { ok: false, errors: [{ file, line: parsed.line, code: parsed.code }] };
  }
  return { ok: false, errors: [{ file, code: 'unsupported' }] };
}

/**
 * Lee un archivo de eval (`.eval.yaml` o `.eval.json`) de forma estricta dentro de `root`:
 * sin seguir enlaces, tope 1 MiB, sin claves prohibidas ni anidamiento > 32.
 */
export async function readEvalFile(root, rel) {
  const file = String(rel ?? '');
  const full = resolveInsideRoot(root, file);
  if (!full || !(await hasRegularAncestors(root, full))) {
    return { ok: false, errors: [{ file, code: 'unsafe' }] };
  }
  const opened = await openSafeRead(root, full);
  if (opened.status !== 'ok') return { ok: false, errors: [{ file, code: 'unsafe' }] };
  if (opened.size > MAX_FILE_BYTES) {
    await opened.handle.close();
    return { ok: false, errors: [{ file, code: 'too-large' }] };
  }
  let text;
  try {
    text = await opened.handle.readFile('utf8');
  } finally {
    await opened.handle.close();
  }
  return parseEvalContent(file, text);
}

/**
 * Lista las rutas relativas con `/` de `evals/**\/*.eval.yaml|json` en orden determinista,
 * con recorrido iterativo sin seguir enlaces y topes de profundidad (8) y archivos (2000).
 */
export async function listEvalFiles(root) {
  const base = await inspectRegularDir(root, join(root, 'evals'));
  if (base.status !== 'ok') return [];
  const stack = [{ rel: '', depth: 0 }];
  const found = [];
  let seen = 0;
  while (stack.length && seen < MAX_LIST_FILES) {
    const { rel, depth } = stack.pop();
    const current = rel ? join(base.realDir, ...rel.split('/')) : base.realDir;
    let names;
    try { names = (await readdir(current)).sort(cmp); } catch { continue; }
    const dirs = [];
    for (const name of names) {
      // En POSIX una barra invertida literal se convertiría en separador al resolver la ruta.
      if (name.includes('\\')) continue;
      const childPath = join(current, name);
      let info;
      try { info = await lstat(childPath); } catch { continue; }
      const childRel = rel ? `${rel}/${name}` : name;
      if (info.isDirectory()) {
        if (depth < MAX_LIST_DEPTH) dirs.push({ rel: childRel, depth: depth + 1 });
        continue;
      }
      if (!info.isFile()) continue;
      seen += 1;
      if (isEvalName(name)) found.push(`evals/${childRel}`);
      if (seen >= MAX_LIST_FILES) break;
    }
    for (let i = dirs.length - 1; i >= 0; i -= 1) stack.push(dirs[i]);
  }
  return found.sort(cmp);
}
