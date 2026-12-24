// Spec 044, R14, R18, R22d y R23c. Diagnóstico local a partir de los intentos registrados.
import { nonDiscriminating } from '../../evals/lib/stats.mjs';

export const EVAL_FEEDBACK = nonDiscriminating.toString() + String.raw`
const trialResults = (tr) => asList(tr?.results).filter(Boolean);
function runError(run) {
  for (const tr of asList(run.trials)) {
    const error = trialResults(tr).find((r) => r.status === 'env-error');
    if (error) return error;
  }
  return typeof run.envError === 'string' ? { detail: run.envError, kind: run.envErrorKind || 'env' } : null;
}
const measured = (status) => status === 'pass' || status === 'fail';
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function assistantName(id) {
  if (id === 'claude') return L.evalVerdict.claude;
  if (id === 'session') return L.evalVerdict.session;
  return Object.hasOwn(L.harness, id) ? L.harness[id] : id || L.evals.unknown;
}
// Las primeras corridas guardaban el nombre, ruta o texto esperado solo en detail.
function checkFields(r) {
  const detail = r.detail;
  return { skill: detail, agent: detail, tool: detail, path: detail, text: r.kind === 'output-contains' && detail,
    pattern: r.kind === 'output-matches' && detail, ...r };
}
function problemText(r) {
  const fields = checkFields(r);
  let key = (negative(r) ? 'no-' : '') + checkKind(fields);
  if (key === 'command') {
    const exit = /^exit (-?\d+)$/.exec(r.detail);
    if (exit) { key = 'exit'; fields.code = exit[1]; }
    else if (r.detail === 'timeout') key = 'timeoutCommand';
    else if (r.detail === 'output') key = 'outputCommand';
  }
  if (Object.hasOwn(L.evalProblem, key)) {
    const template = L.evalProblem[key];
    if (Array.from(template.matchAll(/\{(\w+)\}/g)).every((m) => fields[m[1]])) {
      return evalText(template, fields);
    }
  }
  return [upperFirst(resultWords(r) || L.evals.fail), r.kind !== 'timeout' && r.detail].filter(Boolean).join(' · ');
}
// Agrupar antes de comparar evita mezclar checks homónimos de casos diferentes.
function trialGroups(trials) {
  const groups = new Map();
  for (const tr of trials) {
    if (tr.variant !== 'with' && tr.variant !== 'without') continue;
    if (!groups.has(tr.case)) groups.set(tr.case, { with: [], without: [], baseline: new Map() });
    const group = groups.get(tr.case);
    const results = trialResults(tr);
    group[tr.variant].push(results);
    if (tr.variant === 'with') group.first ??= tr;
    if (tr.variant === 'without' && measured(tr.outcome)) {
      group.baseline.set(tr.attempt, { output: tr.output, checks: new Map(results.map((r) => [r.id, r])) });
    }
  }
  return groups;
}
function contrast(subject, r, other) {
  if (!r.id || !measured(other?.status) || other.kind !== r.kind) return '';
  const pass = other.status === 'pass';
  let key = other.status;
  if (!negative(r) && r.kind === 'agent-used') key = pass ? 'delegated' : 'missedAgent';
  if (!negative(r) && r.kind === 'skill-used') key = pass ? 'active' : 'inactive';
  return evalText(L.evalBase[key], { subject });
}
function whyBox(trials, groups, subject) {
  const reasons = [];
  for (const tr of trials) {
    if (tr.outcome !== 'fail') continue;
    const base = groups.get(tr.case).baseline.get(tr.attempt);
    for (const r of trialResults(tr)) {
      if (r.status !== 'fail' || r.kind === 'expectation') continue;   // R41: las expectativas van en su tabla.
      const comparison = contrast(subject, r, base?.checks.get(r.id));
      const cause = [problemText(r), comparison].filter(Boolean).join('. ');
      const line = trials.length > 1 ? tr.case + ' #' + tr.attempt + ' · ' + cause : cause;
      reasons.push(el('li', '', line));
    }
  }
  return reasons.length ? el('div', 'eval-why', undefined, [
    el('b', '', L.words.why), el('ul', '', undefined, reasons)
  ]) : null;
}
function sharedCheck(groups, subject) {
  for (const group of groups.values()) {
    const ids = new Set(nonDiscriminating(group.with, group.without));
    const check = group.with[0]?.find((r) => r.id && ids.has(r.id));
    if (!check) continue;
    const words = Object.hasOwn(L.evalCheck, check.kind) ? checkText(check) : resultWords(check);
    if (checkKind(check) !== 'response') return words;
    const tr = group.first;
    const base = group.baseline.get(tr.attempt);
    const same = typeof tr.output === 'string' && tr.output === base?.output;
    return words + ' · ' + evalText(same ? L.evalBase.same : L.evalBase.responded, { subject });
  }
  return '';
}
function environmentHint(error) {
  const reason = error.detail;
  if (/not logged in|sign in|\/login|sin sesión|inicia sesión|unauthenticated/i.test(reason)) return L.evalHint.login;
  if (error.kind === 'env' && /ENOENT|not found|not installed|no instalado|no se encontr[oó]/i.test(reason)) return L.evalHint.install;
  return L.evalHint.environment;
}
function usageHints(trials, target) {
  const hints = new Set();
  for (const tr of trials) {
    if (tr.outcome !== 'fail') continue;
    for (const r of trialResults(tr)) {
      if (r.status !== 'fail' || !['skill-used', 'agent-used'].includes(r.kind)) continue;
      if (r.kind !== target?.kind + '-used' || checkFields(r)[target.kind] !== target.id) continue;
      if (!negative(r)) hints.add('unused');
      else if (r.kind === 'skill-used') hints.add('overuse');
    }
  }
  return hints;
}
function hintBox(d, trials, shared, error) {
  const hints = [];
  const fields = { item: d.target?.id || L.evalVerdict.customization, assistant: assistantName(d.assistant) };
  const usage = usageHints(trials, d.target);
  if (error) hints.push(environmentHint(error));
  if (trials.some((t) => t.autoDraft === true)) hints.push(L.evalHint.draft);
  if (usage.has('overuse')) hints.push(L.evalHint.overuse);
  if (usage.has('unused')) hints.push(evalText(L.evalHint.unused, fields));
  if (shared) hints.push(shared + '. ' + evalText(L.evalHint.both, fields));
  // R41: «0 %» solo si de verdad no se cumplió nada; un intento fallido puede cumplir casi todas las expectativas.
  const nothingMet = !(gainOf(d.criteria)?.with > 0);
  if (nothingMet && trials.length && trials.every((t) => t.outcome === 'fail')) hints.push(evalText(L.evalHint.zero, fields));
  if (!hints.length) return null;
  const item = usage.size && lastView.evals.relevant.find((i) => i.kind === d.target.kind && i.id === d.target.id);
  return el('div', 'eval-hints', undefined, [
    el('b', '', L.evalHint.title),
    el('ul', '', undefined, hints.slice(0, 4).map((hint) => el('li', '', hint))),
    item ? improveButton(item) : null
  ]);
}
function runFeedback(d, trials) {
  if (d.status === 'failed') return [hintBox(d, [], '', runError(d))];
  if (d.status !== 'done') return [];
  const groups = trialGroups(trials);
  const main = trials.filter((t) => t.variant === 'with');
  const subject = L.evalSubject[d.target?.kind] || L.evalVerdict.customization;
  return [whyBox(main, groups, subject), hintBox(d, main, sharedCheck(groups, subject), runError(d))];
}
`;
