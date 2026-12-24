// importcmd.mjs — órdenes `import-sessions` e `import-accept` del terminal (spec 044, R47). Responsabilidad
// ÚNICA: leer sus argumentos, delegar en la importación y decir el resultado. Razón de cambio: los argumentos
// o los mensajes de esas dos órdenes.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { acceptEpisode, loadBatch } from './importstore.mjs';
import { sanitizeTerminal } from './sanitize.mjs';
import { DEFAULT_LIMIT, importSessions } from './sessionimport.mjs';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PREVIEW = 160;

/** Una fecha `AAAA-MM-DD` que existe en el calendario. */
export function isDay(value) {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

/** De 1 a 1000 episodios. */
export const isLimit = (value) => Number.isInteger(value) && value >= 1 && value <= 1000;

function sessionOptions([id, ...args]) {
  if (!id || id.startsWith('-')) return null;
  const options = { id, limit: DEFAULT_LIMIT, since: null };
  while (args.length) {
    const flag = args.shift();
    const value = args.shift();
    if (value === undefined) return null;
    if (flag === '--assistant') options.assistant = value;
    else if (flag === '--since' && isDay(value)) options.since = value;
    else if (flag === '--limit' && /^\d{1,4}$/.test(value) && isLimit(Number(value))) options.limit = Number(value);
    else return null;
  }
  return options;
}

/** `import-sessions <id> [--assistant claude|codex] [--since AAAA-MM-DD] [--limit n]`. Sin IA y sin coste. */
export async function importSessionsCommand(ctx, { relevantTarget, targetOf }) {
  const { t, write, root } = ctx;
  const parsed = sessionOptions(ctx.args);
  if (!parsed) { write(t.usage); return 1; }
  const found = await relevantTarget(ctx, parsed.id);
  if (!found) return 1;
  const { kind, id } = found.target;
  const D = t.datasets;
  const res = await importSessions({
    root, item: { kind, id }, assistant: parsed.assistant ?? await targetOf(root), since: parsed.since, limit: parsed.limit,
    now: ctx.now, home: ctx.home, onProgress: ({ file, files }) => write(D.importReading(file, files))
  });
  if (res.stats?.timedOut) write(D.importTimedOut);
  if (!res.ok) { write(D.importErrors[res.reason] ?? D.importErrors.failed); return 1; }
  write(D.importDone(res));
  if (res.stats.skipped) write(D.importSkipped(res.stats.skipped));
  write(D.importNoAI);
  write(D.importReview(sanitizeTerminal(`${kind}:${id}`), res.n));
  return 0;
}

const DECISION_OPTIONS = { '--to': 'split', '--case': 'name', '--prompt': 'prompt', '--note': 'note' };

function decisionOf([verdict, ...args]) {
  if (!['good', 'bad', 'discard'].includes(verdict)) return null;
  const decision = { verdict, expectations: [] };
  while (args.length) {
    const flag = args.shift();
    const value = args.shift();
    if (value === undefined) return null;
    if (flag === '--expect') decision.expectations.push(value);
    else if (Object.hasOwn(DECISION_OPTIONS, flag) && decision[DECISION_OPTIONS[flag]] === undefined) decision[DECISION_OPTIONS[flag]] = value;
    else return null;
  }
  return decision;
}

const brief = (text) => sanitizeTerminal((text ?? '—').replace(/\s+/g, ' ').slice(0, PREVIEW));

function listEpisodes(ctx, batch) {
  const D = ctx.t.datasets;
  for (const [index, e] of batch.episodes.entries()) {
    ctx.write(D.episode(index + 1, sanitizeTerminal(e.at.slice(0, 10)), D.suggested[e.suggested ?? 'none'], D.decided[e.decided ?? 'none'](D.splitNames[e.split])));
    ctx.write(`   ${D.episodeFields.prompt}: ${brief(e.prompt)}`);
    ctx.write(`   ${D.episodeFields.output}: ${brief(e.output)}`);
    ctx.write(`   ${D.episodeFields.reaction}: ${brief(e.reaction)}`);
  }
  return 0;
}

function writeErrors(ctx, res) {
  const { t, write } = ctx;
  if (!res.errors) write(t.datasets.importErrors[res.reason] ?? t.datasets.importErrors.failed);
  for (const e of res.errors ?? []) write(t.createErrors[e.code](t.createFields[e.field], e.index === undefined ? undefined : e.index + 1));
  return 1;
}

/** `import-accept <id> <n>` lista el lote; con `<k> good|bad|discard …` decide un episodio. Sin IA. */
export async function importAcceptCommand(ctx, { relevantTarget }) {
  const { t, write, root } = ctx;
  const [id, number, k, ...rest] = ctx.args;
  const decision = k === undefined ? null : decisionOf(rest);
  if (!id || !/^(?:[1-9]|1[0-9]|20)$/.test(number ?? '') || (k !== undefined && (!/^[1-9]\d{0,3}$/.test(k) || !decision))) { write(t.usage); return 1; }
  const found = await relevantTarget(ctx, id);
  if (!found) return 1;
  const item = { kind: found.target.kind, id: found.target.id };
  const n = Number(number);
  if (!decision) {
    const batch = await loadBatch(root, item, n);
    return batch ? listEpisodes(ctx, batch) : writeErrors(ctx, { reason: 'no-import' });
  }
  const res = await acceptEpisode({ root, item, shared: found.shared, n, k: Number(k), ...decision, now: ctx.now });
  if (!res.ok) return writeErrors(ctx, res);
  if (res.discarded) { write(t.datasets.importDiscarded); return 0; }
  write(res.file ? t.evalWritten(sanitizeTerminal(res.file)) : t.datasets.importLabelled(res.labels));
  write(t.datasets.importVersioned);
  return 0;
}
