// config.mjs — con qué corre cada rol (spec 034, R4, R6). Responsabilidad ÚNICA: leer `.chalc/team.json` y dar,
// por rol, su lanzador, su nivel de modelo, su comando y sus skills. Razón de cambio: qué se puede configurar.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: ajusta `.chalc/team.json`.
//
// chalc no lanza ningún modelo: dice con qué se lanza cada rol y quien despacha lo ejecuta. Lo que no se entiende
// cae al valor por defecto, y el valor por defecto es el exigente: quien juzga corre en el nivel más alto.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Los niveles de modelo, del más barato al más capaz. */
export const TIERS = Object.freeze(['economico', 'medio', 'alto']);
/** Cómo se lanza un rol: el subagente del propio asistente, o el comando no interactivo de otro. */
export const LAUNCHERS = Object.freeze(['nativo', 'comando']);

// Quien escribe el código no necesita el modelo más caro: lo que escribe lo miden el portón y quien lo revisa.
const DEFAULT_TIER = Object.freeze({ desarrollador: 'medio' });
const DEFAULT_PARALLEL = 3;
/** Con qué modelo de Claude Code corre cada nivel. Se cambia en `models` de `.chalc/team.json`; '' o `inherit`: el de la sesión. */
export const DEFAULT_MODELS = Object.freeze({ economico: 'haiku', medio: 'sonnet', alto: 'opus' });
/** Quién puede tener un modelo por nivel (spec 050, R6): los asistentes que se equipan y el lanzador por comando. */
export const ASSISTANTS = Object.freeze(['claude', 'codex', 'copilot', 'cursor', 'antigravity', 'comando']);
// Solo donde el nombre es estable: los de los demás cambian con el proveedor y el plan, y no se inventan (R8).
const DEFAULTS_BY = Object.freeze({ claude: DEFAULT_MODELS, antigravity: Object.freeze({ economico: 'flash', medio: 'pro', alto: 'pro' }) });
// Un modelo es un identificador: letras, números y `. _ - : / [ ] =`, empezando por letra o número. Viene de un
// archivo del repo y acaba en un YAML, un TOML o un comando: nada con espacios, comillas ni signos de shell (R11).
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/[\]=-]{0,79}$/;

/** ¿Es `text` un nombre de modelo que se puede escribir en un archivo o en un comando? */
export const validModel = (text) => typeof text === 'string' && MODEL.test(text);
// Lo que `cmd.exe` rechaza en un argumento: un comando que lo lleve no se podría lanzar en Windows.
const UNSAFE = /[&|<>()^%!\r\n]/;

/** El contenido de `.chalc/team.json` de `root`, o {} si no existe o no es un objeto. */
export async function readTeamConfig(root) {
  try {
    const raw = JSON.parse(await readFile(join(root, '.chalc', 'team.json'), 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

/** { launcher, tier, command, skills } de `role`. Lo que falta o no vale, por defecto. */
export function roleConfig(raw, role) {
  const roles = raw?.roles && typeof raw.roles === 'object' ? raw.roles : {};
  const own = roles[role] && typeof roles[role] === 'object' ? roles[role] : {};
  return {
    launcher: oneOf(own.launcher, LAUNCHERS, 'nativo'),
    tier: oneOf(own.tier, TIERS, DEFAULT_TIER[role] || 'alto'),
    command: typeof own.command === 'string' ? own.command : '',
    skills: Array.isArray(own.skills) ? own.skills.filter((skill) => typeof skill === 'string' && skill.trim()) : []
  };
}

const own = (object, key) => (object && typeof object === 'object' && !Array.isArray(object) && Object.hasOwn(object, key) ? object[key] : undefined);

// Lo que el usuario declaró para ese asistente y ese nivel. Las claves planas de `models` son las de Claude Code.
function declared(raw, tier, assistant) {
  const mine = own(own(raw?.models, assistant), tier);
  return mine === undefined && assistant === 'claude' ? own(raw?.models, tier) : mine;
}

/**
 * El modelo de `role` según su nivel (o el de `tier`, si se da) en `assistant`, o '' si no se fija ninguno.
 * '' o `inherit` lo apagan; lo que no es un identificador cuenta como no declarado.
 */
export function modelFor(raw, role, tier = roleConfig(raw, role).tier, assistant = 'claude') {
  if (!ASSISTANTS.includes(assistant) || !TIERS.includes(tier)) return '';
  const mine = declared(raw, tier, assistant);
  const text = typeof mine === 'string' ? mine.trim() : null;
  if (text === '' || text === 'inherit') return '';
  return validModel(text) ? text : own(DEFAULTS_BY[assistant], tier) || '';
}

/** [asistente, modelo] del nivel de `role` (o de `tier`), solo de los asistentes que tienen uno. */
export const modelsFor = (raw, role, tier = roleConfig(raw, role).tier) => ASSISTANTS.map((assistant) => [assistant, modelFor(raw, role, tier, assistant)]).filter(([, model]) => model);

/** Los niveles que en `assistant` se quedan sin modelo: sus roles heredan el de la sesión. */
export const missingModels = (raw, assistant) => TIERS.filter((tier) => !modelFor(raw, '', tier, assistant));

/** El nivel que sigue a `tier`, o '' si no hay ninguno por encima. */
export const nextTier = (tier) => TIERS[TIERS.indexOf(tier) + 1 || TIERS.length] || '';

/** Cuántas specs pueden estar en desarrollo a la vez. */
export const maxParallel = (raw) => (Number.isInteger(raw?.maxParallel) && raw.maxParallel > 0 ? raw.maxParallel : DEFAULT_PARALLEL);

/**
 * Por qué `command` no se puede entregar: '', `no-command`, `unsafe-command`, `no-order` o `no-model`.
 * `model` es el del nivel para el lanzador por comando; sin darlo solo se valida la forma.
 */
export function commandProblem(command, { model } = {}) {
  if (!String(command ?? '').trim()) return 'no-command';
  if (UNSAFE.test(command)) return 'unsafe-command';
  if (!command.includes('{orden}')) return 'no-order';
  return model !== undefined && command.includes('{modelo}') && !validModel(model) ? 'no-model' : '';
}

/** El comando con la ruta de la orden, la carpeta de trabajo y el modelo del nivel, entre comillas. */
export const resolveCommand = (command, { order, dir, model }) => command.split('{orden}').join(`"${order}"`).split('{carpeta}').join(`"${dir}"`)
  .split('{modelo}').join(`"${validModel(model) ? model : ''}"`);
