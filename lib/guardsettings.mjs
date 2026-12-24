// lib/guardsettings.mjs — la guarda dentro de `.claude/settings.local.json` (spec 023, R1–R3, R15, R16).
// Responsabilidad ÚNICA: dado el objeto del archivo, devolver el objeto con (o sin) lo que chalc añade para
// activar la guarda. Razón de cambio: qué entradas activan la guarda en Claude Code. Puro: no lee ni escribe
// disco (eso es `guardemit.mjs`) y no tiene idioma.
//
// Dos capas, las dos fuera del modelo:
//   - permisos `ask` nativos: Claude Code pregunta antes de `git commit` / `git push` aunque un hook diga
//     `allow`, también dentro de una cadena (`a && git push`);
//   - el hook `PreToolUse` de la guarda: ve lo que un permiso por prefijo no ve (`git -C . push`,
//     `bash -c "git push"`) y bloquea el push forzado, los secretos y los borrados fuera del proyecto.
// `ask` y nunca `deny` (R16): si el usuario lo ordena, aprueba el aviso y se hace.
//
// Lo de chalc se reconoce por IGUALDAD exacta: lo que se parece pero no es idéntico es del usuario y no
// se toca. Lo del usuario conserva su orden; lo de chalc va al final.

import { isPlainObject } from '../catalog/gate/lib/data.mjs';

export const GUARD_COMMAND = 'node .chalc/gate/guard.mjs';
// El mismo texto que `.chalc/gate-hook.md` manda pegar: quien ya lo pegó a mano no recibe un segundo grupo.
export const GUARD_MATCHER = 'Bash|Read|Grep|Glob|NotebookRead|Write|Edit|MultiEdit|NotebookEdit';
// Los que escribieron versiones anteriores: siguen siendo de chalc, se ponen al día al activar y se quitan al quitar.
const OLD_MATCHERS = Object.freeze(['Bash|Read|Grep|Glob|NotebookRead']);
export const GUARD_ASK = Object.freeze(['Bash(git commit *)', 'Bash(git push *)']);
// Aprobar la spec y el cierre es del usuario, desde su terminal (spec 024, R15; spec 028, R6): aquí sí es
// `deny`. No hay orden del usuario que el asistente pueda cumplir por él; lo que se le pide es justo que lo
// haga la persona.
// Y la fusión de la rama de integración (spec 035, R11): fusionarla es aprobar el cierre.
export const GUARD_DENY = Object.freeze(['Bash(node .chalc/gate.mjs --approve-spec*)', 'Bash(node .chalc/gate.mjs --approve-feature*)', 'Bash(git merge chalc/int-*)']);
// Las listas de `permissions` que chalc extiende, con sus reglas.
const GUARD_PERMISSIONS = Object.freeze({ ask: GUARD_ASK, deny: GUARD_DENY });

const guardGroup = () => ({ matcher: GUARD_MATCHER, hooks: [{ type: 'command', command: GUARD_COMMAND }] });

const isGuardHook = (hook) => isPlainObject(hook) && hook.type === 'command' && hook.command === GUARD_COMMAND;
const runsGuard = (group, matchers) => isPlainObject(group) && matchers.includes(group.matcher)
  && Array.isArray(group.hooks) && group.hooks.some(isGuardHook);
const isCurrentGroup = (group) => runsGuard(group, [GUARD_MATCHER]);
const isOldGroup = (group) => runsGuard(group, OLD_MATCHERS);
const isGuardGroup = (group) => isCurrentGroup(group) || isOldGroup(group);

// Un JSON válido con otra forma (`permissions` como lista, `ask` como texto…) no se puede extender sin
// pisar algo del usuario: se deja como está.
export const objectOrMissing = (value) => value === undefined || isPlainObject(value);
export const listOrMissing = (value) => value === undefined || Array.isArray(value);
const extensible = (settings) => isPlainObject(settings)
  && objectOrMissing(settings.permissions) && listOrMissing(settings.permissions?.ask) && listOrMissing(settings.permissions?.deny)
  && objectOrMissing(settings.hooks) && listOrMissing(settings.hooks?.PreToolUse);

/** El objeto con la guarda activa: `{ settings, changed }`, o null si su forma no se puede extender. No muta la entrada. */
export function withGuard(settings) {
  if (!extensible(settings)) return null;
  const out = structuredClone(settings);
  let changed = false;
  for (const [key, rules] of Object.entries(GUARD_PERMISSIONS)) {
    const list = out.permissions?.[key] ?? [];
    const missing = rules.filter((rule) => !list.includes(rule));
    // Sin reglas que falten, la lista queda igual: no hace falta otra rama.
    out.permissions = { ...out.permissions, [key]: [...list, ...missing] };
    changed = changed || missing.length > 0;
  }
  const preToolUse = out.hooks?.PreToolUse ?? [];
  const staleHook = preToolUse.some(isOldGroup) || !preToolUse.some(isCurrentGroup);
  if (staleHook) out.hooks = { ...out.hooks, PreToolUse: withCurrentGroup(preToolUse) };
  return { settings: out, changed: changed || staleHook };
}

// La lista con UN grupo de la guarda al día: si ya está, el de una versión anterior sobra; si no, ese mismo grupo
// cambia de `matcher` (conserva los hooks que el usuario le añadió); y sin ninguno, se añade al final.
function withCurrentGroup(list) {
  if (list.some(isCurrentGroup)) return list.flatMap((group) => (isOldGroup(group) ? groupWithoutGuard(group) : [group]));
  if (list.some(isOldGroup)) return list.map((group) => (isOldGroup(group) ? { ...group, matcher: GUARD_MATCHER } : group));
  return [...list, guardGroup()];
}

// El grupo de la guarda pierde solo el hook de chalc: si el usuario le añadió otro, el grupo sigue con el
// suyo. Un grupo que queda sin hooks desaparece (lista vacía, para `flatMap`); cualquier otra entrada sigue.
const groupWithoutGuard = (group) => {
  if (!isGuardGroup(group)) return [group];
  const hooks = group.hooks.filter((hook) => !isGuardHook(hook));
  return hooks.length ? [{ ...group, hooks }] : [];
};

// Deja `list` en `out[section][key]`. Lo que la retirada deja vacío se borra; lo que ya venía vacío no
// llega aquí, porque solo se llama cuando algo se quitó.
export function replaceList(out, section, key, list) {
  if (list.length) { out[section][key] = list; return; }
  delete out[section][key];
  if (!Object.keys(out[section]).length) delete out[section];
}

/** El objeto sin lo que chalc añadió: `{ settings, changed }`, o null si su forma no se puede leer. No muta la entrada. */
export function withoutGuard(settings) {
  if (!extensible(settings)) return null;
  const out = structuredClone(settings);
  let changed = false;
  for (const [key, rules] of Object.entries(GUARD_PERMISSIONS)) {
    // Si retirar la lista anterior dejó `permissions` vacío y se borró, aquí ya no hay nada que quitar.
    const list = out.permissions?.[key] ?? [];
    const kept = list.filter((rule) => !rules.includes(rule));
    if (kept.length === list.length) continue;
    replaceList(out, 'permissions', key, kept);
    changed = true;
  }
  const preToolUse = out.hooks?.PreToolUse ?? [];
  const hooksChanged = preToolUse.some(isGuardGroup);
  if (hooksChanged) replaceList(out, 'hooks', 'PreToolUse', preToolUse.flatMap(groupWithoutGuard));
  return { settings: out, changed: changed || hooksChanged };
}
