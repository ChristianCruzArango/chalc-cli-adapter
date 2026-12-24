// Spec 044, R47. Importar de sesiones reales en el cliente del tablero: pedir la importación, ver su avance y
// decidir cada episodio. El contenido de las sesiones es ajeno: todo se pinta como texto.
export const EVAL_IMPORT = String.raw`
function askImport(id) {
  const assistant = choice([['', L.evalSets.importProject], ['claude', assistantName('claude')], ['codex', assistantName('codex')]], '', '', L.evalSets.importAssistant);
  const since = input('input', '');
  since.type = 'date';
  const start = async () => {
    const r = await evalsPost('import-sessions', { id, ...(assistant.value && { assistant: assistant.value }), ...(since.value && { since: since.value }) });
    closeModal();
    if (!r.ok) return evalsError(r);
    evalsNotify(L.evalSets.importStarted, false);
    await evalsRefresh();
  };
  showModal(evalText(L.evalSets.importTitle, { item: itemLabel(id) }), [
    el('p', '', L.evalSets.importHelp), el('p', 'eval-note', L.evalSets.importPrivacy),
    el('div', 'eval-options', undefined, [field(L.evalSets.importAssistant, '', [assistant]), field(L.evalSets.importSince, '', [since])]),
    el('div', 'eval-modal-actions', undefined, [el('span', 'small mute', L.evalForm.noCost), evalsBtn(L.evals.dismiss, closeModal), evalsBtn(L.evalSets.importStart, start, 'primary')])
  ]);
}
function importRow(item, id) {
  const s = item.imported;
  if (!s) return null;
  if (evalsUi.message === L.evalSets.importStarted) evalsUi.message = '';
  if (s.status === 'running') return el('div', 'eval-notice', evalText(L.evalSets.importRunning, { file: s.file || 1, files: s.files || '…' }));
  if (s.status === 'failed') {
    const reason = Object.hasOwn(L.evalSetErrors, s.reason) ? L.evalSetErrors[s.reason] : L.evals.actionError;
    return el('div', 'eval-notice', evalText(L.evalSets.importFailed, { reason }));
  }
  if (!(s.pending > 0)) return null;
  return el('div', 'eval-notice', undefined, [el('span', '', evalText(L.evalSets.importPending, { n: s.pending })),
    evalsBtn(L.evalSets.importReview, () => reviewImport(id, s.n), 'sm')]);
}
async function reviewImport(id, n) {
  const r = await evalsPost('import-review', { id, n });
  if (!r.ok || !r.data) return evalsError(r);
  const c = { id, n, episodes: asList(r.data.episodes), activation: r.data.activation };
  const left = el('p', 'small');
  const list = el('div', 'eval-episodes');
  const blocks = new Map(c.episodes.map((e, i) => [e.k, episodeBlock(c, e, i === 0, () => { blocks.delete(e.k); paint(); })]));
  const paint = () => {
    left.textContent = blocks.size ? evalText(L.evalSets.reviewHelp, { n: blocks.size }) : L.evalSets.none;
    list.replaceChildren(...[...blocks.values()].filter(Boolean));
  };
  paint();
  const a = c.activation;
  showModal(evalText(L.evalSets.reviewTitle, { item: itemLabel(id) }), [
    left, el('p', 'eval-note', L.evalSets.versioned),
    a && a.used + a.unused > 0 ? el('p', 'small mute', evalText(L.evalSets.activation, a)) : null, list, modalActions()
  ], 'wide');
}
// Los campos de un episodio. La sugerencia rellena veredicto y destino; el usuario los cambia.
function episodeFields(c, e) {
  const f = {
    verdict: choice([['', L.evalSets.choose], ['good', L.evalSets.good], ['bad', L.evalSets.bad]], { pass: 'good', fail: 'bad' }[e.suggested] || '', '', L.evalSets.verdict),
    split: choice([...splitOptions(), ['dev', L.evalSets.splitDev]], e.split, '', L.evalSets.destination),
    name: input('input', L.evalSets.nameBase + '-' + c.n + '-' + e.k, 'mono'),
    prompt: input('textarea', e.prompt), expectations: input('textarea', '', 'eval-expect'), errors: el('div')
  };
  f.prompt.rows = 4;
  f.expectations.rows = 3;
  const single = field(L.evalSets.name, '', [f.name]);
  const editable = field(L.evalSets.prompt, '', [f.prompt]);
  // Calibrar al juez no crea ningún caso: ni nombre ni encargo.
  const sync = () => { single.hidden = editable.hidden = f.split.value === 'dev'; };
  f.split.addEventListener('change', sync);
  sync();
  f.nodes = [editable, field(L.evalSets.output, '', [el('pre', 'eval-diff', e.output)]),
    e.reaction ? field(L.evalSets.reaction, '', [el('blockquote', 'eval-critique', e.reaction)]) : null,
    el('div', 'eval-options', undefined, [field(L.evalSets.verdict, '', [f.verdict]), field(L.evalSets.destination, '', [f.split])]),
    single, field(L.evalSets.expectations, L.evalSets.expectationsHelp + ' ' + L.evalForm.example, [f.expectations]), f.errors];
  return f;
}
async function decideEpisode(c, e, f, verdict, done) {
  const say = (texts) => f.errors.replaceChildren(...texts.map((text) => el('div', 'eval-field-error', text)).filter(Boolean));
  if (!verdict) return say([L.evalSets.chooseVerdict]);
  const body = { id: c.id, n: c.n, k: e.k, verdict };
  if (verdict !== 'discard') {
    const expectations = f.expectations.value.split('\n').map((line) => line.trim()).filter(Boolean);
    const split = f.split.value;
    body.form = split === 'dev' ? { split, expectations: expectations.slice(0, 1) } : { split, name: f.name.value.trim(), prompt: f.prompt.value, expectations };
  }
  const r = await evalsPost('import-accept', body);
  if (r.ok) { done(); return evalsRefresh(); }
  const names = { name: L.evalSets.name, prompt: L.evalSets.prompt, expectations: L.evalSets.expectations };
  const errors = asList(r.data?.errors).map((x) => (names[x.field] ? names[x.field] + ': ' : '') + (formErrors[x.code] || formErrors.invalid));
  say(errors.length ? errors : [aiError(r.data?.error, r.data)]);
}
function episodeBlock(c, e, startOpen, done) {
  const f = episodeFields(c, e);
  const hint = { pass: L.evalSets.suggestedPass, fail: L.evalSets.suggestedFail }[e.suggested] || L.evalSets.suggestedNone;
  const tone = { pass: 'ok', fail: 'warn' }[e.suggested] || 'mute';
  const day = Number.isFinite(Date.parse(e.at)) ? new Date(e.at).toLocaleDateString(LANG) : '—';
  return fold('episode:' + c.id + ':' + c.n + ':' + e.k, startOpen, [
    el('span', 'mono small', '#' + e.k), el('span', 'small mute', day), el('span', 'pill ' + tone, hint), el('span', 'eval-episode-title', e.prompt.slice(0, 140))
  ], [...f.nodes, el('div', 'eval-actions', undefined, [
    evalsBtn(L.evalSets.accept, () => decideEpisode(c, e, f, f.verdict.value, done), 'primary'),
    evalsBtn(L.evalSets.discard, () => decideEpisode(c, e, f, 'discard', done))
  ])], 'eval-episode');
}
`;
