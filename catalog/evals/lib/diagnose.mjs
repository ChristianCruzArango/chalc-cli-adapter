// Spec 044, R32. Diagnóstico determinista por id, sin imputar resultados ausentes o no medibles.
import { caseStats } from './stats.mjs';

const measured = status => status === 'pass' || status === 'fail';

function classify(group) {
  const current = caseStats(group.with);
  const baseline = caseStats(group.without);
  if (current.flaky) return 'inestable';
  if (current.passRate === 0) return baseline.passRate === 1 ? 'empeora' : 'siempre-falla';
  if (current.passRate === 1 && baseline.passRate === 1) return 'no-distingue';
  if (current.passRate === 1 && baseline.passRate === 0) return 'solo-con';
}

function verdictOf(trials) {
  if (!trials.length) return 'env-error';
  if (trials.every(t => t.outcome === 'unsupported')) return 'unmeasurable';
  return trials.some(t => t.variant === 'with' && t.outcome === 'fail') ? 'fail' : 'pass';
}

export function diagnose(run) {
  const trials = (run.trials ?? []).filter(t => t?.outcome === 'unsupported' || measured(t?.outcome));
  const groups = new Map();
  let anyPass = false;
  for (const trial of trials) {
    if (!measured(trial.outcome) || !Array.isArray(trial.results)) continue;
    for (const result of trial.results) {
      if (!measured(result?.status)) continue;
      const { id, text, status } = result;
      if (!groups.has(id)) groups.set(id, { with: [], without: [], text });
      const group = groups.get(id);
      if (trial.variant === 'with') group.with.push(status);
      else if (trial.variant === 'without') group.without.push(status);
      if (status === 'pass') anyPass = true;
    }
  }
  const findings = [];
  for (const [id, group] of groups) {
    const code = classify(group);
    if (!code) continue;
    const finding = { code, id };
    if (typeof group.text === 'string') finding.text = group.text;
    findings.push(finding);
  }
  if (groups.size && !anyPass) findings.push({ code: 'eval-mal-planteada', id: '*' });
  return { verdict: verdictOf(trials), findings };
}
