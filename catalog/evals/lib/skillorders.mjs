// Spec 044, R39. Deducir órdenes de la documentación local sin tomar instrucciones del modelo.
import { join, posix } from 'node:path';
import { allowedScript, MAX_ALLOW, scriptFile } from './allow.mjs';
import { readProjectFile } from './fsutil.mjs';
import { itemLocations } from './inventory.mjs';

const INTERPRETER = { '.py': 'python3 -I', '.js': 'node', '.mjs': 'node', '.sh': 'bash' };

export async function skillOrders(root, { kind, id }) {
  if (kind !== 'skill') return [];
  const scripts = new Map();
  const locations = await itemLocations(root, { kind, id });
  for (const path of locations.sort()) {
    const folder = posix.dirname(path);
    const { text } = await readProjectFile(root, join(root, path), { maxBytes: 1024 * 1024 });
    if (!text) continue;
    // Una ruta explícita debe designar esta ubicación. También valen scripts/x.py y el nombre solo.
    const mentions = text.matchAll(/(?:python3?(?: -I)? |node |bash |sh )?[\p{L}\p{N}_./-]+/gu);
    for (const [mention] of mentions) {
      const split = mention.lastIndexOf(' ');
      const word = mention.slice(split + 1).replace(/^\.\//, '').replace(/\.$/, '');
      const name = posix.basename(word);
      const fallback = INTERPRETER[posix.extname(name)];
      if (!fallback) continue;
      const stated = split > 0 ? mention.slice(0, split) : '';
      const interpreter = (fallback === 'python3 -I' && stated.startsWith('python')) ||
        (fallback === 'bash' && stated === 'sh') ? stated : fallback;
      const relative = posix.join('scripts', name);
      const full = posix.join(folder, relative);
      if (word !== name && word !== relative && word !== full) continue;
      const order = interpreter + ' ' + full + ' *';
      const file = await scriptFile(root, allowedScript(order, id));
      if (file && !scripts.has(file)) scripts.set(file, order);
      if (scripts.size === MAX_ALLOW) return [...scripts.values()];
    }
  }
  return [...scripts.values()];
}
