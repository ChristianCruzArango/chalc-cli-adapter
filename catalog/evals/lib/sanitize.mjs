// sanitize.mjs — saneamiento de texto para la salida en terminal y JSON (spec 044, R27b–R27e).
// Responsabilidad ÚNICA: escapar caracteres de control y formato invisibles (C0, DEL, C1, categoría
// Unicode Cf, Default_Ignorable_Code_Point y separadores U+2028/U+2029) para evitar inyección en la
// terminal o suplantación visual. Razón de cambio: reglas de escapado para la salida.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

// C0 (U+0000..U+001F), DEL (U+007F) y C1 (U+0080..U+009F).
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f]/g;
// Categoría Unicode Cf, puntos de código ignorables por defecto y separadores U+2028/U+2029 (R27c–R27e).
const FORMAT_CHAR_RE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;
// DEL, C1, Cf, Default_Ignorable_Code_Point y U+2028/U+2029 que `JSON.stringify` deja sin escapar (R27c–R27e).
// eslint-disable-next-line no-control-regex
const JSON_DECEPTIVE_RE = /[\u007f-\u009f\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;

const hex = (code, width) => code.toString(16).padStart(width, '0');
const escapeTerminalFormat = (ch) => (
  ch.length === 2 ? `\\u{${ch.codePointAt(0).toString(16)}}` : `\\u${hex(ch.charCodeAt(0), 4)}`
);
const escapeJsonFormat = (ch) => (
  ch.length === 2
    ? `\\u${hex(ch.charCodeAt(0), 4)}\\u${hex(ch.charCodeAt(1), 4)}`
    : `\\u${hex(ch.charCodeAt(0), 4)}`
);

/** Escapa C0, DEL y C1 como `\xHH`, y Cf / Default_Ignorable / U+2028–U+2029 como `\uHHHH` o `\u{hhhhh}` (R27b–R27e). */
export function sanitizeTerminal(value) {
  return String(value ?? '')
    .replace(CONTROL_CHAR_RE, (ch) => `\\x${hex(ch.charCodeAt(0), 2)}`)
    .replace(FORMAT_CHAR_RE, escapeTerminalFormat);
}

/** Serializa `value` a JSON escapando DEL, C1, Cf, Default_Ignorable y U+2028/U+2029 como `\uHHHH` (R27c–R27e). */
export function stringifySafeJson(value, space) {
  return JSON.stringify(value, null, space).replace(JSON_DECEPTIVE_RE, escapeJsonFormat);
}
