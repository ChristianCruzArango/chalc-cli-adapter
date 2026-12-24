// page-evals.mjs — lógica de cliente para la pestaña Evals del tablero (spec 044, R22–R24).
// Responsabilidad ÚNICA: el estado de la pestaña, las acciones contra `POST /evals/<acción>` y el armado de la
// sección. Las tarjetas, la ventana modal, la tabla de corridas, el detalle y el formulario viven en sus
// módulos `page-eval-*`. Todo se pinta con DOM (`createElement`/`textContent`), nunca como HTML.
// Razón de cambio: presentación o acciones del panel de evals en el navegador.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { EVAL_AI } from './page-eval-ai.mjs';
import { EVAL_CARDS } from './page-eval-cards.mjs';
import { EVAL_DATASETS } from './page-eval-datasets.mjs';
import { EVAL_DETAIL } from './page-eval-detail.mjs';
import { EVAL_FORM } from './page-eval-form.mjs';
import { EVAL_MODAL } from './page-eval-modal.mjs';
import { EVAL_RUNS } from './page-eval-runs.mjs';
import { EVAL_TOOLS } from './page-eval-tools.mjs';

export const EVALS_CLIENT = EVAL_RUNS + EVAL_DETAIL + EVAL_AI + EVAL_CARDS + EVAL_MODAL + EVAL_FORM + EVAL_DATASETS + EVAL_TOOLS + String.raw`
const evalsUi = { message: '', error: false, confirm: null, detail: null, pending: new Map(), content: null, layer: null };
function chalcToken() {
  const meta = document.querySelector('meta[name="chalc-token"]');
  return meta ? meta.getAttribute('content') || '' : '';
}
async function evalsPost(action, payload) {
  const res = await fetch('/evals/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-chalc-token': chalcToken() },
    body: JSON.stringify(payload || {})
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { ok: res.ok, status: res.status, data };
}
function evalsBtn(label, onClick, cls) {
  const b = el('button', 'eval-btn ' + (cls || ''), label);
  b.type = 'button';
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    b.disabled = true;
    try { await onClick(); } catch { evalsNotify(L.evals.actionError, true); }
    finally { b.disabled = false; }
  });
  return b;
}
function evalsNotify(text, isError) {
  evalsUi.message = text;
  evalsUi.error = !!isError;
  if (lastView) paintEvals(lastView.evals);
}
async function evalsRefresh() { last = ''; await tick(); }
async function doRelevance(id, action) {
  const r = await evalsPost('relevance', { id, action });
  if (!r.ok) return evalsNotify(L.evals.actionError, true);
  evalsUi.message = '';
  await evalsRefresh();
}
async function doDraft(id) {
  const r = await evalsPost('draft', { id });
  if (!r.ok) return evalsNotify(L.evals.actionError, true);
  evalsNotify(L.evals.draftDone, false);
  await evalsRefresh();
}
async function doLint() {
  const r = await evalsPost('lint', {});
  if (!r.ok || !r.data) return evalsError(r);
  const errs = r.data.errors || [];
  if (!errs.length) return evalsNotify(L.evals.lintOk, false);
  const lines = errs.map((e) => [e.file, e.field || (e.line ? L.evals.line + ' ' + e.line : ''), L.evalLint[e.code] || e.code].filter(Boolean).join(' · '));
  if (r.data.truncated) lines.push(L.evals.truncated);
  evalsNotify(L.evals.lintErrors + ': ' + lines.join(' | '), true);
}
function evalsError(r) {
  const code = r.data?.error;
  const messages = { 'stale-preview': L.evals.stale, 'no-assistant': L.evals.noAssistant, limit: L.evals.limit };
  evalsNotify(Object.hasOwn(messages, code) ? messages[code] : aiError(code, r.data), true);
}
// R41: toda aprobación se muestra en una ventana modal; se arma una vez y sobrevive a los repintados.
function preview(c) {
  evalsUi.confirm = c;
  if (evalsUi.message) {
    evalsUi.message = '';
    paintEvals(lastView.evals);
  }
  confirmDialog(c);
}
async function askPlanRun(file, candidate) {
  const r = await evalsPost('plan', { file, candidate });
  if (!r.ok || !r.data?.revision) return evalsError(r);
  preview({ kind: 'run', file, candidate, plan: r.data, tools: r.data.tools });
}
async function approve(c) {
  if (evalsUi.confirm !== c) return;
  closeModal();
  if (c.kind === 'check-refs' || c.kind === 'candidate') return launchSets(c);
  if (c.payload) return launchAI(c);
  if (c.kind === 'improve') return doImprove(c);
  const run = c.kind === 'run';
  const payload = run ? { file: c.file, candidate: c.candidate, ...c.picked, revision: c.plan.revision }
    : { id: c.id, n: c.n, revision: c.revision, ...(c.force && { force: true }) };
  const prior = run && lastView.evals.relevant.find((item) => item.evalFiles.includes(c.file))?.lastRun;
  const r = await evalsPost(c.kind, { ...payload, confirm: true });
  if (!r.ok) return evalsError(r);
  if (run) evalsUi.pending.set(c.file, prior?.id);
  evalsNotify(run ? '' : L.evals.applied + ' #' + c.n, false);
  await evalsRefresh();
}
async function doCancel(runId) {
  const r = await evalsPost('cancel', { runId });
  if (!r.ok) return evalsNotify(L.evals.actionError, true);
  await evalsRefresh();
}
function copyGuide(c, created) {
  const fields = { ...c, ...created };
  return evalText((created ? L.evals.madeCopy : L.evals.makeCopy) + ' ' + L.evals.nextCopy, fields);
}
function askImprove(item, id, numbers) {
  const n = [1, 2, 3, 4, 5].find((slot) => !numbers.includes(slot));
  if (!n) return evalsNotify(L.evals.limit, true);
  const dir = '.chalc/evals-out/candidates/' + item.kind + '.' + item.id + '/' + n;
  preview({ kind: 'improve', item: item.name || item.id, id, n, dir });
}
async function doImprove(c) {
  const r = await evalsPost('improve', { id: c.id, confirm: true });
  if (!r.ok || !r.data) return evalsError(r);
  evalsNotify(copyGuide(c, r.data), false);
  await evalsRefresh();
}
function changeCount(n) {
  if (n == null) return L.evals.unreadable;
  if (!n) return L.evals.unchanged;
  return n === 1 ? L.evals.oneChange : evalText(L.evals.changes, { n });
}
function copies(item) {
  const numbers = asList(item.candidates);
  if (!numbers.length || !item.candidateChanges) return null;
  const descriptions = numbers.map((n) => '#' + n + ' (' + changeCount(item.candidateChanges[n]) + ')');
  return el('div', 'eval-notice', L.evals.copies + ': ' + descriptions.join(' · '));
}
function copyComparison(r) {
  if (!r?.candidate || !r.comparison || r.status !== 'done') return null;
  return el('div', 'eval-status small', L.evals.original + ' ' + evalRate(r.comparison.before) + ' → ' +
    L.evals.copy + ' #' + r.candidate + ' ' + evalRate(r.comparison.after));
}
async function askCandidate(id, numbers, file) {
  let n = numbers.at(-1);
  if (numbers.length > 1) {
    const raw = window.prompt(L.evals.pickCandidate + ' (' + numbers.join(', ') + ')', String(n));
    if (raw === null) return;
    n = Number(raw);
    if (!numbers.includes(n)) return evalsNotify(L.evals.actionError, true);
  }
  if (file) return askPlanRun(file, n);
  const r = await evalsPost('apply', { id, n });
  if (r.data?.error !== 'needs-approval' || !Array.isArray(r.data.diff) || !r.data.revision) return evalsError(r);
  preview({ kind: 'apply', id, n, diff: r.data.diff, revision: r.data.revision, comparison: r.data.comparison });
}
async function openRunDetail(id) {
  const request = {};
  evalsUi.request = request;
  try {
    const res = await fetch('/evals/run/' + encodeURIComponent(id) + '.json', { cache: 'no-store' });
    const data = res.ok && await res.json();
    if (evalsUi.request !== request) return;
    if (data.id !== id) return evalsNotify(L.evals.actionError, true);
    evalsUi.detail = data;
    paintEvals(lastView.evals);
  } catch { evalsNotify(L.evals.actionError, true); }
}
const evalStatus = (code) => Object.hasOwn(L.evals, code) ? L.evals[code] : L.evals.unknown;
const evalRate = (value) => Number.isFinite(value) ? Math.round(value * 100) + L.evals.percent : '—';
const asList = (items) => Array.isArray(items) ? items : [];
const itemKey = (item) => item.kind + ':' + item.id;
// El elemento de una clave «tipo:id» y su nombre legible: en pantalla nunca va la clave cruda.
function itemOf(id) {
  return asList(lastView?.evals?.relevant).find((item) => itemKey(item) === id || item.id === id) || null;
}
function itemLabel(id) {
  const item = itemOf(id);
  return item ? item.name || item.id : String(id).replace(/^(skill|agent|instructions|mcp|command|hook):/, '');
}
function evalName(file, info) {
  if (typeof file !== 'string' || !file) return L.evals.unknown;
  const name = file.split('/').at(-1);
  if (/^typical\.eval\.(yaml|json)$/.test(name)) return L.evals.typical;
  if (/^trigger\.eval\.(yaml|json)$/.test(name)) return L.evals.trigger;
  return info?.label || name;
}
function improveButton(item) {
  return evalsBtn(L.evals.improve, () => askImprove(item, item.kind + ':' + item.id, asList(item.candidates)));
}
function genericRow(item) {
  const key = item.kind + ':' + item.id;
  return el('div', 'eval-row', undefined, [
    el('div', 'eval-info', undefined, [el('span', 'pill', L.evalKinds[item.kind]), el('span', '', item.name || item.id), el('span', 'mute small', L.evalReasons[item.reason])]),
    el('div', 'eval-actions', undefined, [evalsBtn(L.evals.include, () => doRelevance(key, 'include'))])
  ]);
}
function evals(v) {
  const e = v.evals;
  if (!e) {
    evalsUi.content = evalsUi.layer = null;
    return fill('evals', L.sections.evals, [el('div', 'mute', L.evals.noItems)]);
  }
  paintEvals(e);
  const d = evalsUi.detail;
  const summary = d && e.runs.find((r) => r.id === d.id);
  if (summary && (summary.status !== d.status || summary.progress.done !== d.progress?.done
    || summary.current?.startedAt !== d.current?.startedAt)) return openRunDetail(d.id);
}
// El contenido se repinta en cada cambio; la capa de la ventana modal no, para no perder lo escrito ni el foco.
function paintEvals(e) {
  evalClocks.clear();
  if (evalsUi.message === L.evals.working && e.relevant.some(i => i.ai || i.optimize)) evalsUi.message = '';
  const kids = [
    evalsHeader(), toolsNotice(e.tools), summaryTiles(e),
    evalsUi.message ? el('div', 'eval-msg' + (evalsUi.error ? ' fail' : ''), evalsUi.message) : null,
    ...(e.relevant.length ? cardGroups(e.relevant) : [el('div', 'mute small', L.evals.noItems)]),
    e.generic.length ? fold('evals:generic', false, [el('span', 'small', L.evals.generic + ' (' + e.generic.length + ')')], e.generic.map(genericRow)) : null,
    el('div', 'label', L.evals.runs),
    e.runs.length ? runsTable(e.runs) : el('div', 'mute small', L.evals.noRuns)
  ];
  if (!evalsUi.content) {
    evalsUi.content = el('div', 'eval-content');
    evalsUi.layer = el('div', 'eval-layer');
    fill('evals', L.sections.evals, [evalsUi.content, evalsUi.layer]);
  }
  evalsUi.content.replaceChildren(...kids.filter(Boolean));
}
`;
