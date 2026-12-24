// contextpick.mjs — reunir el contexto de código para redactar evals con IA (spec 044, R43).
// Responsabilidad ÚNICA: la «llamada 1» (la IA elige hasta 10 rutas del árbol) y juntar su elección, o la
// del usuario, con los archivos que el elemento nombra. Una respuesta inválida no aborta: se sigue sin
// contexto extra. Razón de cambio: cómo se elige el contexto.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { readFileSync } from 'node:fs';
import { MAX_CONTEXT_FILE, MAX_CONTEXT_FILES, citedFiles, contextTree, readContext, userContext } from './aicontext.mjs';
import { cmp } from './fsutil.mjs';
import { findLastJsonObject, promptFailure, renderPrompt } from './judge.mjs';

const TEMPLATE = readFileSync(new URL('../prompts/context.prompt.xml', import.meta.url), 'utf8');
const SOURCE_BUDGET = 64 * 1024;
const SOURCE_FILES = 20;

export function buildContextPrompt({ item, sources, tree, lang }) {
  return renderPrompt(TEMPLATE, lang, {
    TARGET: `${item.kind}:${item.id}`, SOURCES: JSON.stringify(sources), TREE: JSON.stringify(tree), MAX: MAX_CONTEXT_FILES
  });
}

/** Rutas elegidas por la IA: solo las que están en el árbol ofrecido, sin repetir y hasta 10. */
export function parseContextReply(text, tree) {
  const files = findLastJsonObject(text)?.files;
  if (!Array.isArray(files)) return [];
  const offered = new Set(tree);
  const paths = [];
  for (const file of files) {
    const path = file?.path;
    if (typeof path === 'string' && offered.has(path) && !paths.includes(path)) paths.push(path);
    if (paths.length === MAX_CONTEXT_FILES) break;
  }
  return paths;
}

// Los archivos nombrados comparten el presupuesto de las fuentes del elemento.
async function citedContext(root, sources) {
  const used = sources.reduce((sum, source) => sum + Buffer.byteLength(source.text), 0);
  const limits = { maxBytes: SOURCE_BUDGET - used, maxFile: MAX_CONTEXT_FILE, maxFiles: SOURCE_FILES - sources.length };
  return readContext(root, await citedFiles(root, sources), limits);
}

async function askForContext({ root, item, sources, lang, ask }, known) {
  const tree = (await contextTree(root)).filter(path => !known.has(path));
  if (!tree.length) return { ok: true, paths: [], costUsd: null };
  const reply = await ask(buildContextPrompt({ item, sources, tree, lang }));
  if (reply.status === 'env-error') return promptFailure(reply);
  return { ok: true, paths: parseContextReply(reply.output, tree), costUsd: reply.costUsd ?? null };
}

/**
 * Contexto para la redacción: `{ ok, files: [{ path, text }], costUsd }`. Con `context` del usuario no se
 * llama a la IA; sin él, `ask(prompt)` hace la llamada 1. Un contexto del usuario inválido se rechaza.
 */
export async function gatherContext(options) {
  const { root, sources, context } = options;
  let chosen = { ok: true, paths: [], costUsd: null };
  if (context?.length) {
    const checked = await userContext(root, context);
    if (!checked.ok) return checked;
    chosen.paths = checked.paths;
  }
  const cited = await citedContext(root, sources);
  const known = new Set([...sources, ...cited].map(file => file.path));
  if (!context?.length) chosen = await askForContext(options, known);
  if (!chosen.ok) return chosen;
  const extra = await readContext(root, chosen.paths.filter(path => !known.has(path)));
  const files = [...cited, ...extra].sort((a, b) => cmp(a.path, b.path));
  return { ok: true, files, costUsd: chosen.costUsd };
}
