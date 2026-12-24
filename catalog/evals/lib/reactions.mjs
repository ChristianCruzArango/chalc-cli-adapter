// reactions.mjs — qué sugiere la reacción del usuario sobre una respuesta (spec 044, R47). Responsabilidad
// ÚNICA: la lista es/en de correcciones y la etiqueta sugerida. Razón de cambio: las palabras de la lista.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Es una sugerencia para ordenar la revisión, nunca un veredicto: decide el usuario.

// Solo cuenta el principio del mensaje: más allá suele venir el encargo siguiente.
const MAX_READ = 400;

// Frases con aspecto de queja que en realidad aprueban; se quitan antes de buscar correcciones.
const HARMLESS = [
  /\bno (?:hay|veo|tengo) (?:ningun )?(?:problema|error|errores|problemas)\b/g, /\bno esta (?:nada )?mal\b/g, /\bsin (?:ningun )?(?:error|errores|problemas?)\b/g,
  /\bno (?:problem|worries|errors?|issues?)\b/g, /\bnot bad\b/g, /\bwithout (?:errors?|issues?)\b/g
];

const CORRECTIONS = [
  /^no\b/, /\beso no\b/, /\basi no\b/, /\bno es (?:asi|eso|correcto|lo que)\b/, /\bno era (?:asi|eso)\b/, /\b(?:esta|muy|quedo|salio) mal\b/, /^mal\b/,
  /\bte dije\b/, /\bya te (?:habia dicho|dije|lo dije)\b/, /\bte pedi\b/, /\botra vez\b/, /\bde nuevo (?:mal|lo mismo)\b/, /\berror(?:es)?\b/, /\bfalla\b/,
  /\bno (?:funciona|sirve|me gusta|quiero|has|hiciste|cumple)\b/, /\bte (?:equivocas|equivocaste|falto)\b/, /\bincorrecto\b/, /\bcorrige(?:lo)?\b/, /\bsigue (?:mal|igual|fallando)\b/,
  /\bwrong\b/, /\bincorrect\b/, /\bi (?:told you|said|asked)\b/, /\bthat'?s not\b/, /\bthat is not\b/, /\bnot (?:right|what i|correct)\b/,
  /\bstill (?:broken|failing|wrong|not)\b/, /\bdoes(?:n'?t| not) work\b/, /\btry again\b/, /\bagain\?/, /\bfix (?:it|this|that)\b/, /\byou (?:missed|forgot)\b/
];

const plain = (text) => text.slice(0, MAX_READ).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'").trim();

/** `fail` si la reacción corrige, `pass` si aprueba o sigue adelante, `null` si no hubo reacción. */
export function suggestLabel(reaction) {
  if (typeof reaction !== 'string' || !reaction.trim()) return null;
  const text = HARMLESS.reduce((rest, phrase) => rest.replace(phrase, ' ok '), plain(reaction)).trim();
  return CORRECTIONS.some((phrase) => phrase.test(text)) ? 'fail' : 'pass';
}
