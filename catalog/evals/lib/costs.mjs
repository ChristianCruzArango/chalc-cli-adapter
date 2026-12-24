// Spec 044, R38. Distinguir un importe desconocido de una llamada gratuita.
const known = n => Number.isFinite(n) && n >= 0;
const sum = amounts => amounts.reduce((total, n) => known(n) ? (total ?? 0) + n : total, null);

// Cada intento conserva el agregado de trayectoria para lectores anteriores.
export function trialCosts(trajectory, reviews = []) {
  const assistant = known(trajectory?.costUsd) ? trajectory.costUsd : null;
  const grading = reviews.length ? sum(reviews) : 0;
  const costPartial = assistant === null || reviews.some(n => !known(n));
  if (trajectory) trajectory.costUsd = reviews.length ? sum([assistant, grading]) : assistant;
  return { cost: { assistant, grading }, costPartial };
}

function reviewed(trial) {
  return Array.isArray(trial?.results) && trial.results.some(r =>
    (r?.kind === 'expectation' || r?.kind === 'judge') && r.status !== 'unsupported');
}

export function trialAmount(trial) {
  if (!trial?.cost) return known(trial?.trajectory?.costUsd) ? trial.trajectory.costUsd : null;
  const { assistant, grading } = trial.cost;
  // Sin revisión no hay llamada de importe cero que permita afirmar un coste.
  if (!known(assistant) && grading === 0 && !reviewed(trial)) return null;
  return sum([assistant, grading]);
}

export function partialCost(trial) {
  if (trial?.costPartial === true) return true;
  return trial?.cost ? !known(trial.cost.assistant) || !known(trial.cost.grading) : reviewed(trial);
}

export function runCosts(trials) {
  const amounts = trials.map(trialAmount);
  const costPartial = amounts.includes(null) || trials.some(partialCost);
  return { costUsd: sum(amounts), costPartial };
}
