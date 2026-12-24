// guard.mjs — la guarda del asistente (spec 017, R1–R5; spec 050, R16–R19). Responsabilidad ÚNICA: juzgar el
// evento de un hook `PreToolUse` y contestar. Razón de cambio: cómo se invoca la guarda. El formato de cada
// asistente está en `lib/guard-adapt.mjs`. Qué se pregunta o se bloquea lo deciden `lib/guard-rules.mjs` y, para lo
// que escribe un rol, `lib/guard-scope.mjs`; aquí no hay criterio.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/`. Se invoca desde un hook:
//
//   node .chalc/gate/guard.mjs                                       (Claude Code)
//   node .chalc/gate/guard.mjs --from codex
//   node .chalc/gate/guard.mjs --from antigravity --role <rol>
//
// Tres reglas de oficio, porque corre DENTRO del turno del asistente:
//   - Cuando la acción pasa, NO responde nada. Responder `allow` la aprobaría saltándose los permisos
//     que el usuario tiene configurados; callar deja que el asistente siga su flujo normal.
//   - Sale SIEMPRE con 0 y nunca espera una entrada que no llega: un hook que rompe o cuelga el turno es
//     peor que no tener hook.
//   - Sube el listón, no es inviolable: un comando ofuscado a propósito puede esquivarla.

import { basename, dirname, resolve } from 'node:path';
import { adapterFor, preToolUse } from './lib/guard-adapt.mjs';
import { decide } from './lib/guard-rules.mjs';
import { scopeVerdict } from './lib/guard-scope.mjs';
import { loadConfig } from './lib/config.mjs';
import { messageOf } from './lib/i18n.mjs';
import { RULES } from './lib/rules.mjs';
import { readStdin } from './lib/stdin.mjs';

/** La respuesta `PreToolUse` de Claude Code para un veredicto, o null si la acción pasa sin más. */
export function hookOutput({ decision, rule, data }, lang) {
  if (decision === 'allow') return null;
  return preToolUse(decision, messageOf(rule, data, lang));
}

const parsed = (stdin) => { try { return JSON.parse(stdin); } catch { return null; } };

// El veredicto sobre un evento ya en la forma común y el idioma en que se cuenta, o null si la acción pasa.
async function judge(event, root) {
  const verdict = await scopeVerdict(event, { root }) || decide(event, { root });
  // Volver aquí antes evita leer `gate.json` en CADA acción del asistente, que es cuando corre la guarda.
  if (verdict.decision === 'allow') return null;
  // El idioma es el del proyecto (`gate.json`) o, sin él, el del entorno: el del resto del portón.
  const { config } = await loadConfig(root);
  return { verdict, lang: config.language };
}

/** La respuesta para el texto de un evento de Claude Code, o null si no hay nada que decir (también si es ilegible). */
export async function guardEvent(stdin, { root }) {
  const judged = await judge(parsed(stdin), root);
  return judged && hookOutput(judged.verdict, judged.lang);
}

const SILENT = Object.freeze({ stdout: '', code: 0 });

/** Lo que el proceso contesta al asistente `from`: `{ stdout, code }`. Calla ante lo que no reconoce (spec 050, R17). */
export async function guardAnswer(stdin, { root, from = 'claude', role = '' }) {
  const adapter = adapterFor(from);
  const event = adapter?.read(parsed(stdin), { role });
  const judged = event && await judge(event, root);
  if (!judged) return SILENT;
  const { decision, rule, data } = judged.verdict;
  // Donde el hook no sabe preguntar, preguntar es denegar; salvo el commit normal, que ya miden los hooks de git:
  // denegarlo dejaría sin poder entregar a quien escribe el código.
  if (decision === 'ask' && from !== 'claude' && rule === RULES.guardGitCommit) return SILENT;
  return adapter[decision](messageOf(rule, data, judged.lang));
}

/** Quién llama y, si el asistente no lo dice en el evento, con qué rol. Un `--from` sin valor no es nadie conocido. */
export function guardOptions(argv) {
  const valueOf = (flag, missing) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? '' : missing);
  return { from: valueOf('--from', 'claude'), role: valueOf('--role', '') };
}

// El proyecto donde está instalada la guarda (`<raíz>/.chalc/gate/guard.mjs`), o '' si `script` no está ahí.
function installedRoot(script) {
  const gate = dirname(String(script || ''));
  return basename(gate) === 'gate' && basename(dirname(gate)) === '.chalc' ? dirname(dirname(gate)) : '';
}

/**
 * La raíz del proyecto para el asistente `from`. A Claude Code se la da `CLAUDE_PROJECT_DIR`; el `cwd` del evento es
 * dónde está la shell ahora, que puede ser una subcarpeta. Otro asistente puede HEREDAR esa variable de una sesión de
 * Claude Code que lo lanzó, y no es su proyecto: ahí la raíz es el proyecto donde está instalada la guarda, porque
 * la carpeta desde la que corre el hook no siempre es la raíz (Antigravity lo lanza desde la del archivo de hooks).
 */
export function rootFor(from, { env, cwd, script }) {
  return from === 'claude' ? env.CLAUDE_PROJECT_DIR || cwd : installedRoot(script) || cwd;
}

// Entrada de línea de comandos.
if (process.argv[1] && /guard\.mjs$/.test(process.argv[1])) {
  try {
    const options = guardOptions(process.argv.slice(2));
    const root = rootFor(options.from, { env: process.env, cwd: process.cwd(), script: resolve(process.argv[1]) });
    const { stdout, code } = await guardAnswer(await readStdin(), { root, ...options });
    process.stdout.write(stdout);
    process.exitCode = code;
  } catch { /* la guarda nunca puede romper el turno de quien está trabajando */ }
  process.exit();
}
