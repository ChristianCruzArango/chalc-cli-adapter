// Spec 044, R37. Medir expectativas por variante, independientemente del acierto del intento completo.
export function expectationSummary(trials) {
  const counts = { with: { passed: 0, total: 0 }, without: { passed: 0, total: 0 } };
  const failures = new Set();
  for (const trial of Array.isArray(trials) ? trials : []) {
    if (trial?.outcome !== 'pass' && trial?.outcome !== 'fail') continue;
    if (trial.variant !== 'with' && trial.variant !== 'without') continue;
    const side = counts[trial.variant];
    for (const result of Array.isArray(trial.results) ? trial.results : []) {
      if (result?.kind !== 'expectation' || !['pass', 'fail'].includes(result.status)) continue;
      side.total++;
      if (result.status === 'pass') side.passed++;
      else if (trial.variant === 'with') {
        const text = typeof result.text === 'string' ? result.text : result.id;
        if (typeof text === 'string') failures.add(text.length > 120 ? text.slice(0, 119) + '…' : text);
      }
    }
  }
  if (!counts.with.total && !counts.without.total) return null;
  return { ...counts, failures: [...failures] };
}

// Se comparte con el navegador. Solo trabaja con recuentos y etiquetas del idioma seleccionado.
export function expectationHeadline(summary, labels) {
  const rate = side => side.passed / side.total;
  const score = side => side.passed + '/' + side.total + ' (' + Math.round(100 * rate(side)) + labels.percent + ')';
  const parts = [];
  if (summary.with.total) parts.push(labels.with + ' ' + score(summary.with));
  if (summary.without.total) parts.push(labels.without + ' ' + score(summary.without));
  if (parts.length === 2) {
    const delta = Math.round(100 * (rate(summary.with) - rate(summary.without)));
    parts.push(labels.contribution + ' ' + (delta > 0 ? '+' : '') + delta + ' ' + (Math.abs(delta) === 1 ? labels.point : labels.points));
  }
  return labels.met + ': ' + parts.join(' · ');
}
