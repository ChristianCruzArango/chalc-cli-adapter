// itemevals.mjs — las evals de un elemento (spec 044, R44). Responsabilidad ÚNICA: decir en qué carpeta de
// `evals/` vive un elemento y listar sus evals válidas con su partición. Razón de cambio: dónde se guardan
// las evals de un elemento o qué cuenta como eval suya.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { posix } from 'node:path';
import { listEvalFiles, readEvalFile } from './evalfile.mjs';
import { lintEval } from './evallint.mjs';
import { inventory } from './inventory.mjs';
import { isSplit, splitOf } from './splits.mjs';

/** `<id>`, o `<tipo>.<id>` cuando otro tipo de elemento comparte el id. */
export async function itemFolder(root, item) {
  const shared = (await inventory(root)).some((other) => other.id === item.id && other.kind !== item.kind);
  return shared ? `${item.kind}.${item.id}` : item.id;
}

/** Las evals válidas del elemento: `[{ file, value, split, declared }]`. Solo nombres del listado acotado. */
export async function itemEvals(root, item) {
  const dir = `evals/${await itemFolder(root, item)}`;
  const found = [];
  for (const file of await listEvalFiles(root)) {
    if (posix.dirname(file) !== dir) continue;
    const read = await readEvalFile(root, file);
    if (!read.ok || lintEval(read.value, file).length) continue;
    if (![item.id, `${item.kind}:${item.id}`].includes(read.value.target)) continue;
    found.push({ file, value: read.value, split: splitOf(read.value), declared: isSplit(read.value.split) });
  }
  return found;
}
