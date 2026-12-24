// visibility.mjs — qué asistentes ven un elemento (spec 044, R51). Responsabilidad ÚNICA: cruzar las rutas donde
// existe un elemento con la disposición de cada asistente, para no correr evals de algo que no va a encontrar y
// leer un 0 % falso. Razón de cambio: dónde busca cada asistente.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { cmp } from './fsutil.mjs';
import { CURSOR_HOOKS_FILE, HOOK_FILES } from './hooks.mjs';
import { AGENT_DIRS, COMMAND_DIRS, SHARED_SKILL_ASSISTANTS } from './inventory.mjs';
import { LAYOUT } from './layout.mjs';

const EXTRA_SKILL_DIRS = { '.github/skills': ['copilot'] };
const readersOf = (key, path) => Object.keys(LAYOUT).filter((id) => LAYOUT[id][key].join('/') === path);

function skillReaders(path) {
  const dir = path.split('/').slice(0, -2).join('/');
  return SHARED_SKILL_ASSISTANTS[dir] ?? EXTRA_SKILL_DIRS[dir] ?? readersOf('skillsDir', dir);
}

/** Ids, ordenados, de los asistentes que ven `item` (`{ kind, id, paths, assistants }`) en su propia disposición. */
export function visibleTo(item) {
  let found = item.assistants ?? [];
  // El inventario estrecha skills e instrucciones al equipado; aquí importa quién las lee de verdad.
  if (item.kind === 'skill') found = item.paths.flatMap(skillReaders);
  if (item.kind === 'instructions') {
    const readers = readersOf('rulesFile', item.id);
    if (readers.length) found = readers;
  }
  return [...new Set(found)].sort(cmp);
}

/** Dónde busca `assistant` los elementos de este tipo, o `''` si no los admite. Es una ruta relativa. */
export function lookupPlace(assistant, kind) {
  const layout = LAYOUT[assistant];
  if (kind === 'skill') return layout.skillsDir.join('/');
  if (kind === 'mcp') return layout.mcpFile.join('/');
  if (kind === 'instructions') return layout.rulesFile.join('/');
  if (kind === 'hook') return { claude: HOOK_FILES[0], cursor: CURSOR_HOOKS_FILE }[assistant] ?? '';
  const dirs = kind === 'agent' ? AGENT_DIRS : COMMAND_DIRS;
  return dirs.find((entry) => entry.assistants.includes(assistant))?.dir.join('/') ?? '';
}
