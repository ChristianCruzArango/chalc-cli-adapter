// Spec 044, R41. Resumen y tarjetas de la sección Evals en el cliente del tablero: indicadores, grupos
// por tipo y, en cada tarjeta, un estado con color, UNA acción principal y el menú «⋯» con el resto.
import { cardState, criteriaOf, gainOf, groupByKind, relativeTime, runState, toneOf } from './evalview.mjs';

const VIEW = [groupByKind, criteriaOf, gainOf, toneOf, runState, cardState, relativeTime].map(String).join('\n');

export const EVAL_CARDS = VIEW + String.raw`
function evalsHeader() {
  return el('div', 'eval-head', undefined, [el('p', 'eval-help', L.evals.intro), evalsBtn(L.evals.lint, doLint)]);
}
function tile(label, value, hint) {
  return el('div', 'eval-tile', undefined, [el('div', 'eval-tile-label', label), value, hint ? el('div', 'eval-tile-hint', hint) : null]);
}
const tileValue = (text) => el('div', 'eval-tile-value', text);
// R41: lo detectado, en indicadores: propias con su desglose, genéricas, con evals y última corrida.
function summaryTiles(e) {
  const s = e.summary;
  if (!s) return null;
  let total = 0;
  const kinds = [];
  for (const [kind, count] of Object.entries(s.own)) {
    if (!count) continue;
    total += count;
    kinds.push(count + ' ' + (count === 1 ? L.evalKinds : L.evalPlural)[kind]);
  }
  const latest = e.runs[0];
  const when = () => latest ? relativeTime(latest.startedAt, Date.now(), { ...L.words, d: L.evals.d }) : L.evals.never;
  const ago = tileValue(when());
  evalClocks.set(ago, when);
  if (latest && Number.isFinite(Date.parse(latest.startedAt))) ago.title = new Date(latest.startedAt).toLocaleString(LANG);
  return el('div', 'eval-tiles', undefined, [
    tile(L.evals.tileOwn, tileValue(String(total)), kinds.join(' · ')),
    tile(L.evals.tileGeneric, tileValue(String(s.generic)), L.evals.tileGenericHint),
    tile(L.evals.tileWithEvals, tileValue(String(s.withEvals)), evalText(L.evals.tileOf, { total })),
    tile(L.evals.tileLastRun, ago, latest ? latest.evalLabel || evalName(latest.evalFile) : '')
  ]);
}
function gainText(gain) {
  const values = { with: evalRate(gain.with), without: evalRate(gain.without), delta: Math.abs(gain.delta) };
  if (gain.delta === null) return evalText(L.evalStates.alone, values);
  return evalText(L.evalStates[gain.delta > 0 ? 'gain' : gain.delta < 0 ? 'worse' : 'same'], values);
}
function stateLabel(item, st) {
  const count = asList(item.evalFiles).length;
  if (st.state === 'measured') return gainText(st.gain);
  if (st.state === 'untested') return count === 1 ? L.evalStates.untestedOne : evalText(L.evalStates.untested, { n: count });
  if (st.state === 'starting') return L.evals.runStarted;
  if (st.state === 'working') return L.evals.working;
  return L.evalStates[st.state];
}
// El estado: punto de color y texto; en curso, además, el paso actual y la barra de avance.
function cardStateNodes(item, st) {
  const r = item.lastRun;
  const tone = 't-' + st.tone;
  let label;
  if (st.state !== 'running') label = el('span', '', stateLabel(item, st));
  else if (r.current) label = clocked('', () => evalText(L.evals.inProgress, { step: stepText(r) }));
  else label = el('span', '', [L.evals.testing, r.progress.done, L.words.of, r.progress.total].join(' '));
  const progress = st.state === 'running' ? pct(r.progress.done, r.progress.total) : 0;
  return [
    el('div', 'eval-state ' + tone, undefined, [el('span', 'eval-dot ' + tone), label]),
    st.state === 'running' || st.state === 'starting' ? bar(progress, 't-ink') : null,
    st.state === 'running' ? el('div', 'small mute', [r.evalLabel || evalName(r.evalFile),
      r.candidate && L.evals.candidate + ' #' + r.candidate].filter(Boolean).join(' · ')) : null,
    st.state === 'error' && runProblem(r) !== L.evals.cannotRun ? el('div', 'small mute', runProblem(r)) : null
  ];
}
function primaryAction(item, st, key, files) {
  const r = item.lastRun;
  const file = files.includes(r?.evalFile) ? r.evalFile : files[0];
  const actions = {
    author: [L.evals.authorAi, () => askAI('author', key)],
    review: [L.evals.review, () => reviewCases(key, item.proposals[0].n)],
    run: [L.evals.run, () => askPlanRun(file)],
    improve: [L.evals.improveAi, () => askAI('improve-ai', key, item.sets?.partitioned ? {} : { runId: r.id })],
    view: [L.evals.viewImprovement, () => preview({ kind: 'view', id: key })]
  };
  const chosen = actions[st.action];
  if (!chosen) return null;
  const button = evalsBtn(chosen[0], chosen[1], 'primary');
  if (st.action === 'run') button.title = L.evals.help; // probar gasta tokens y pide confirmación
  return button;
}
function menuItem(button, help) {
  return el('div', 'eval-menu-item', undefined, [button, el('div', 'eval-menu-help', help)]);
}
// Los candidatos sin cambios no se pueden probar ni aplicar: el botón queda inactivo y dice por qué.
function candidateItems(item, key, files) {
  const numbers = asList(item.candidates);
  if (!numbers.length) return [];
  const changes = item.candidateChanges;
  const edited = numbers.filter((n) => !changes || changes[n] > 0);
  const reason = numbers.some((n) => changes?.[n] === 0) ? L.evals.noEdits : L.evals.unreadable;
  const choose = (label, file) => {
    const button = evalsBtn(label, () => askCandidate(key, edited, file));
    if (!edited.length) {
      button.disabled = true;
      button.title = reason;
    }
    return button;
  };
  return [
    edited.length ? null : el('div', 'eval-menu-help', reason),
    ...files.map((file) => menuItem(choose(L.evals.runCandidate, file), evalName(file, item.evalInfo?.[file]) + ' · ' + L.evalHelp.runCandidate)),
    menuItem(choose(L.evals.apply), L.evalHelp.apply)
  ];
}
function cardMenu(item, key, files, st) {
  const h = L.evalHelp;
  const rows = [
    files.length ? menuItem(evalsBtn(L.evals.manualNew, () => openEvalForm(key)), h.manual) : null,
    st.action !== 'author' ? menuItem(evalsBtn(L.evals.authorAi, () => askAI('author', key)), h.author) : null,
    menuItem(evalsBtn(L.evals.draft, () => doDraft(key)), h.draft),
    ['skill', 'agent'].includes(item.kind) ? menuItem(evalsBtn(L.evalSets.importOpen, () => askImport(key)), L.evalSets.importMenu) : null,
    menuItem(improveButton(item), h.improve),
    item.kind === 'skill' ? menuItem(evalsBtn(L.evals.activate, () => askAI('queries', key)), h.activate) : null,
    asList(item.candidates).length && st.action !== 'view' ? menuItem(evalsBtn(L.evals.viewImprovement, () => preview({ kind: 'view', id: key })), h.view) : null,
    ...candidateItems(item, key, files),
    menuItem(evalsBtn(L.evals.exclude, () => doRelevance(key, 'exclude')), h.exclude)
  ];
  const menu = fold('evals:' + key, false, [el('span', '', '⋯')], rows, 'eval-menu');
  // Elegir una acción cierra el menú: el clic sube desde el botón hasta el cuerpo.
  menu.children[1].addEventListener('click', () => { opened.set('evals:' + key, false); menu.open = false; });
  menu.children[0].title = L.evals.menu;
  menu.children[0].setAttribute('aria-label', L.evals.menu);
  return menu;
}
function testRow(file, info, data) {
  return el('li', 'eval-test', undefined, [
    el('div', 'eval-test-name', undefined, [el('span', '', evalName(file, info)),
      info ? el('div', 'eval-description small', evalDescription(info)) : null, ...weakRefs(data)]),
    el('div', 'eval-actions', undefined, [...setControls(file, data), evalsBtn(L.evals.edit, () => openEvalForm(null, file), 'sm'),
      evalsBtn(L.evals.run, () => askPlanRun(file), 'sm')])
  ]);
}
function itemCard(item) {
  const key = itemKey(item);
  const files = asList(item.evalFiles);
  const r = item.lastRun;
  const pending = files.find((file) => evalsUi.pending.has(file));
  if (pending && evalsUi.pending.get(pending) !== r?.id) evalsUi.pending.delete(pending);
  const starting = evalsUi.pending.has(pending);
  const st = cardState(item, starting);
  const list = files.length ? fold('evals:list:' + key, false, [el('span', '', evalText(L.evals.evalsCount, { n: files.length }))],
    [el('ul', 'eval-tests', undefined, files.map((file) => testRow(file, item.evalInfo?.[file], item.sets?.files[file])))], 'eval-list') : null;
  return el('article', 'eval-card', undefined, [
    el('div', 'eval-card-head', undefined, [
      el('div', 'eval-info', undefined, [el('span', 'pill', L.evalKinds[item.kind]), el('b', 'eval-name', item.name || item.id)]),
      cardMenu(item, key, files, st)
    ]),
    el('p', 'eval-desc', item.description || L.evalKindHelp[item.kind]),
    ...cardStateNodes(item, st), starting ? null : validLine(r), setsRow(item),
    starting ? null : copyComparison(r), copies(item), importRow(item, key), ...aiRows(item, key, st.action), list,
    el('div', 'eval-card-foot', undefined, [primaryAction(item, st, key, files),
      st.state === 'running' ? evalsBtn(L.evals.cancel, () => doCancel(r.id)) : null,
      files.length ? null : evalsBtn(L.evals.manual, () => openEvalForm(key))])
  ]);
}
// Un clic fuera cierra los menús «⋯» abiertos.
if (document.addEventListener) document.addEventListener('click', (ev) => {
  for (const menu of document.querySelectorAll('details.eval-menu[open]')) if (!menu.contains(ev.target)) menu.open = false;
});
function cardGroups(items) {
  return groupByKind(items).map((group) => el('div', 'eval-group', undefined, [
    el('div', 'label', L.evalKindTitles[group.kind] + ' · ' + group.items.length),
    el('div', 'eval-grid', undefined, group.items.map(itemCard))
  ]));
}
`;
