// lib/init-aitext.mjs — texto de la IA (y lo que el usuario responde a sus preguntas) apto para la
// terminal y para docs/architecture.md durante `chalc init`. Responsabilidad ÚNICA: dejarlo en UNA
// línea, sin caracteres de control y con un tope de longitud. El modelo lee una propuesta que no
// escribió chalc (un Word, un PDF): lo que devuelve es tan poco fiable como ese documento.

import { stripControl } from './termsafe.mjs';

export const MAX_CLARIFICATIONS = 2;            // preguntas de aclaración por análisis
export const MAX_CLARIFICATION_CHARS = 300;     // una pregunta es una frase, no un documento
export const MAX_REASONING_CHARS = 600;         // el «porqué» que se muestra junto a la sugerencia
export const MAX_ANSWER_CHARS = 500;            // la respuesta del usuario que se guarda en el documento
export const MAX_ID_CHARS = 80;                 // un id de arquitectura que el modelo inventó

// Marcas de dirección (bidi): no son «de control» para la terminal, pero reordenan lo que se lee.
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const HIGH_SURROGATE = /[\ud800-\udbff]$/;

/**
 * Una sola línea limpia: los saltos y tabuladores pasan a espacio, los controles (ESC incluido) se
 * quitan con `stripControl`, y si supera `max` se recorta con «…» para que el recorte se vea.
 */
export function aiLine(text, max = Infinity) {
  const line = stripControl(String(text ?? '').replace(/\s/g, ' ')).replace(BIDI, '').replace(/ {2,}/g, ' ').trim();
  if (line.length <= max) return line;
  return line.slice(0, max - 1).replace(HIGH_SURROGATE, '').trimEnd() + '…';
}
