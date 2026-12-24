// Spec 044, R16 y R35a. Plazo de cada llamada, independiente del plazo del caso.
export const AI_TIMEOUT_MS = Object.freeze({
  author: 600_000,
  'improve-ai': 600_000,
  queries: 300_000,
  rewrite: 300_000,
  grader: 300_000,
  activation: 180_000,
  judge: 60_000
});
