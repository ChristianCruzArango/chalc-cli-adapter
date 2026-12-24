// sessionimport.mjs — importar episodios de las sesiones reales (spec 044, R47). Responsabilidad ÚNICA:
// recorrer los registros del proyecto dentro de un presupuesto, sugerir etiqueta y destino, y guardar el lote.
// Sin IA y sin escribir nunca en la carpeta del asistente. Razón de cambio: cómo se orquesta la importación.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { homedir } from 'node:os';
import { createEpisodeLog } from './episodelog.mjs';
import { cmp } from './fsutil.mjs';
import { saveBatch, saveImportStatus } from './importstore.mjs';
import { suggestLabel } from './reactions.mjs';
import { createRedactor, envSecrets } from './redact.mjs';
import { claudeReader } from './sessionclaude.mjs';
import { codexReader } from './sessioncodex.mjs';
import { sessionFiles } from './sessionfiles.mjs';
import { readLines } from './sessionlines.mjs';

export const DEFAULT_LIMIT = 200;
export const IMPORT_BUDGET_MS = 5 * 60 * 1000;
const READERS = { claude: claudeReader, codex: codexReader };
const KINDS = { claude: ['skill', 'agent'], codex: ['skill'] };
const MAX_QUERIES = 50;
const reject = (reason, extra) => ({ ok: false, reason, ...extra });

/** Destino sugerido de `total` episodios del más antiguo al más reciente: mejora, calibración y prueba. */
export function suggestSplits(total) {
  const train = Math.max(1, Math.round(total * 0.4));
  const dev = Math.round(total * 0.6);
  return Array.from({ length: total }, (_, i) => (i < train ? 'train' : i < dev ? 'dev' : 'test'));
}

// Un archivo tras otro, del más reciente al más antiguo, hasta reunir el límite o agotar el plazo.
async function readSessions({ files, item, assistant, limit, since, clean, deadline, onProgress }) {
  const stats = { files: 0, lines: 0, skipped: 0, timedOut: false };
  const activation = { used: [], unused: [] };
  const seen = new Set();
  let episodes = [];
  for (const [index, file] of files.entries()) {
    if (Date.now() > deadline) { stats.timedOut = true; break; }
    await onProgress({ file: index + 1, files: files.length, episodes: episodes.length });
    const log = createEpisodeLog({ kind: item.kind, limit, clean });
    const read = await readLines(file.path, READERS[assistant]({ item, log, since, seen }), { deadline });
    if (!read) continue;
    const found = log.finish();
    stats.files += 1;
    stats.lines += read.lines;
    stats.skipped += read.skipped;
    episodes = [...episodes, ...found.episodes].sort((a, b) => cmp(a.at, b.at)).slice(-limit);
    for (const key of Object.keys(activation)) activation[key] = [...found.activation[key], ...activation[key]].slice(-MAX_QUERIES);
    if (read.timedOut) { stats.timedOut = true; break; }
    if (episodes.length >= limit) break;
  }
  return { episodes, activation, stats };
}

function labelled(episodes) {
  const splits = suggestSplits(episodes.length);
  return episodes.map((episode, i) => ({ ...episode, suggested: suggestLabel(episode.reaction), split: splits[i], decided: null }));
}

async function collect(options, onProgress) {
  const { root, item, home, assistant, limit, since, budgetMs, now } = options;
  const sinceMs = since ? Date.parse(since) : null;
  const deadline = Date.now() + budgetMs;
  const files = await sessionFiles({ root, home, assistant, sinceMs: sinceMs ?? 0 });
  const clean = createRedactor(await envSecrets(root));
  const read = await readSessions({ files, item, assistant, limit, since: sinceMs, clean, deadline, onProgress });
  if (!read.episodes.length) return reject('no-episodes', { stats: read.stats });
  const episodes = labelled(read.episodes);
  const count = (label) => episodes.filter((episode) => episode.suggested === label).length;
  const totals = { total: episodes.length, positive: count('pass'), negative: count('fail'), unlabeled: count(null) };
  const saved = await saveBatch(root, item, { assistant, createdAt: now().toISOString(), stats: read.stats, episodes, activation: read.activation });
  return saved.ok ? { ok: true, n: saved.n, ...totals, stats: read.stats } : saved;
}

/**
 * Importa los episodios de `item`. Devuelve `{ ok, n, total, positive, negative, unlabeled, stats }` o
 * `{ ok: false, reason }`: `unsupported-assistant`, `unsupported-kind`, `no-episodes`, `limit`, `unsafe-path`.
 */
export async function importSessions({
  root, item, assistant, home = homedir(), since = null, limit = DEFAULT_LIMIT, budgetMs = IMPORT_BUDGET_MS,
  now = () => new Date(), onProgress = () => {}
}) {
  if (!Object.hasOwn(KINDS, String(assistant))) return reject('unsupported-assistant');
  if (!KINDS[assistant].includes(item.kind)) return reject('unsupported-kind');
  const startedAt = now().toISOString();
  if (!await saveImportStatus(root, item, { status: 'running', startedAt })) return reject('unsafe-path');
  const progress = async (step) => {
    await saveImportStatus(root, item, { status: 'running', startedAt, ...step });
    await onProgress(step);
  };
  let res;
  try { res = await collect({ root, item, home, assistant, limit, since, budgetMs, now }, progress); }
  catch { res = reject('failed'); }
  const { ok, reason, n, total, positive, negative, unlabeled, stats } = res;
  await saveImportStatus(root, item, ok
    ? { status: 'done', startedAt, n, total, pending: total, positive, negative, unlabeled, timedOut: stats.timedOut }
    : { status: 'failed', startedAt, reason });
  return res;
}
