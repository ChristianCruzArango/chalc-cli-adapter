// redact.mjs — lo que se quita de una sesión antes de guardarla o mostrarla (spec 044, R47). Responsabilidad
// ÚNICA: ocultar secretos y valores de `.env`, cambiar las rutas del usuario por `~/` y recortar.
// Razón de cambio: qué se considera secreto.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.
//
// El texto viene de registros ajenos al control de chalc: ningún patrón puede retroceder de forma cuadrática.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { cmp, readSafeFile } from './fsutil.mjs';

const HIDDEN = '[oculto]';
const MAX_ENV_BYTES = 256 * 1024;
const MIN_ENV_VALUE = 8;   // «3000», «true» o «localhost:1» no son secretos y taparían texto normal.

// Valores que siempre se ocultan enteros.
const TOKENS = [
  /-----BEGIN [A-Z0-9 ]{1,60}-----[\s\S]*?(?:-----END [A-Z0-9 ]{1,60}-----|$(?![\s\S]))/g,
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g,
  /(?<![A-Za-z0-9])[srp]k[-_][A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9])(?:gh[pousr]_|github_pat_|glpat-|npm_)[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{12,}/g,
  /(?<![A-Za-z0-9])xox[a-z]-[A-Za-z0-9-]{8,}/g,
  /(?<![A-Za-z0-9])AIza[A-Za-z0-9_-]{30,}/g
];
// Valores que se reconocen por lo que llevan delante: se conserva el nombre y se oculta el valor.
const VALUE = String.raw`(?:\\*"[^"\\\n]{1,500}\\*"|\\*'[^'\\\n]{1,500}\\*'|[^\s,;"'<>\\]{1,500})`;
const NAMED = [
  [/\b(bearer|basic)[ \t]{1,4}[A-Za-z0-9._~+/=-]{12,}/gi, `$1 ${HIDDEN}`],
  [/:\/\/[^\s/@:"'<>]{1,200}:[^\s/@"'<>]{1,200}@/g, `://${HIDDEN}@`],
  [new RegExp(String.raw`(passw(?:or)?d|passwd|pwd|contrase(?:ñ|n)a|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)([A-Za-z0-9_-]{0,20}\\*["']?[ \t]{0,4}[:=][ \t]{0,4})(?!\[oculto\]|bearer |basic )${VALUE}`, 'gi'), `$1$2${HIDDEN}`]
];
const HOME_PATHS = [
  /(?:\/Users|\/home)\/[^\s/\\"'`<>:;,)(\]]{1,64}(?=\/)/g, /(?:\/Users|\/home)\/[^\s/\\"'`<>:;,)(\]]{1,64}/g,
  // La carpeta de sesiones de Claude lleva la ruta con guiones, y con ella el nombre del usuario.
  /(?<![A-Za-z0-9])-(?:Users|home)-[A-Za-z0-9]{1,64}(?=-)/g,
  /\b[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)[^\s/\\"'`<>:;,)(\]]{1,64}/g
];
// Todo C0 menos salto de línea y tabulador, y DEL.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

// Un comentario detrás del valor (`K="v" # nota`) no es parte del secreto: sin quitarlo, el valor quedaría a la vista.
function valuesOf(raw) {
  const quoted = /^(["'])(.*?)\1\s*(?:#.*)?$/.exec(raw);
  if (quoted) return [quoted[2]];
  const comment = raw.search(/\s#/);
  return comment === -1 ? [raw] : [raw, raw.slice(0, comment).trim()];
}

/** Los valores de los `.env*` de la raíz del proyecto, del más largo al más corto. */
export async function envSecrets(root) {
  const names = (await readdir(root).catch(() => [])).filter((name) => /^\.env(?:\.|$)/.test(name)).slice(0, 20);
  const values = new Set();
  for (const name of names) {
    const { text } = await readSafeFile(root, join(root, name), MAX_ENV_BYTES);
    for (const line of (text ?? '').split(/\r?\n/)) {
      const raw = /^\s{0,8}(?:export\s{1,4})?[A-Za-z_][A-Za-z0-9_.]{0,200}\s{0,4}=\s{0,4}(.*)$/.exec(line)?.[1].trim();
      for (const value of valuesOf(raw ?? '')) if (value.length >= MIN_ENV_VALUE) values.add(value);
    }
  }
  return [...values].sort((a, b) => b.length - a.length || cmp(a, b));
}

/** Una función `(texto, máximo) → texto` sin secretos, sin rutas del usuario, sin controles y recortada. */
export function createRedactor(secrets = []) {
  return (text, max) => {
    let out = String(text ?? '').replace(CONTROL, '');
    for (const secret of secrets) out = out.split(secret).join(HIDDEN);
    for (const pattern of TOKENS) out = out.replace(pattern, HIDDEN);
    for (const [pattern, kept] of NAMED) out = out.replace(pattern, kept);
    for (const pattern of HOME_PATHS) out = out.replace(pattern, '~');
    out = out.replace(/~\\{1,2}/g, '~/').trim();
    return out.length > max ? `${out.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '')}…` : out;
  };
}
