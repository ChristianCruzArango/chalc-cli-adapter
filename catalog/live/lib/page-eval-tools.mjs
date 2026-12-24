// Spec 044, R50–R53. Asistentes y proveedor de IA en el cliente del tablero: el aviso de la sección, los selectores
// del diálogo de aprobación y a dónde va el contenido. Aquí no se pide, recibe ni muestra ninguna key.
export const EVAL_TOOLS = String.raw`
function providerLine(provider) {
  if (provider?.status === 'ok') return evalText(L.evalTools.providerReady, provider);
  return provider?.status === 'none' ? L.evalTools.providerNone : L.evalTools.providerBad;
}
// R50: se dice antes de pulsar nada. Sin el dato (un tablero anterior) no se afirma nada.
function toolsNotice(tools) {
  if (!tools) return null;
  const list = asList(tools.assistants);
  const equipped = list.find((a) => a.equipped);
  const names = list.filter((a) => a.installed).map((a) => assistantName(a.id)).join(', ');
  const missing = equipped && !equipped.installed ? el('div', 'warn', undefined, [
    el('b', '', evalText(L.evalTools.missing, { assistant: assistantName(equipped.id) }) + '. '),
    el('span', '', names ? evalText(L.evalTools.available, { names }) : L.evalTools.noneInstalled)]) : null;
  return el('div', 'eval-tools small', undefined, [missing, el('div', 'mute', providerLine(tools.provider))]);
}
function toolMessage(code, data) {
  const key = code === 'not-visible' && !data?.where ? 'not-supported' : code;
  return evalText(L.evalToolErrors[key], { where: data?.where, assistant: assistantName(data?.assistant) });
}
// Quien redacta, para el resumen del plan: el proveedor no es un asistente.
function workerFact(c) {
  const tools = c.tools;
  if (tools?.usesProvider && !tools.runs) return evalText(L.evalTools.provider, tools.provider);
  return L.evals.assistant + ': ' + assistantName(c.plan.assistant);
}
function assistantOption(a) {
  const notes = [a.equipped ? L.evalTools.equipped : '', a.installed ? '' : L.evalTools.notInstalled, a.visible === false ? L.evalTools.notVisible : ''];
  const extra = notes.filter(Boolean).join(', ');
  return [a.id, assistantName(a.id) + (extra ? ' (' + extra + ')' : ''), !a.installed || a.visible === false];
}
function toolSelect(label, options, value, onChange) {
  const node = choice(options, value, 'eval-tool', label);
  options.forEach((option, i) => { if (option[2]) node.children[i].disabled = true; });
  node.addEventListener('change', () => onChange(node.value));
  return el('div', 'eval-field', undefined, [el('span', 'eval-field-label', label), node]);
}
// El equipado es el valor por defecto: elegirlo no añade nada a la orden.
function assistantChoice(tools, id) {
  return asList(tools.assistants).some((a) => a.id === id && a.equipped) ? {} : { assistant: id };
}
function runSelects(c, tools, providerOption) {
  const kept = tools.usesProvider ? { provider: true } : {};
  const who = toolSelect(L.evalTools.who, tools.assistants.map(assistantOption), tools.assistant,
    (id) => changeTools(c, { ...assistantChoice(tools, id), ...kept }));
  const grader = providerOption ? toolSelect(L.evalTools.grader, [['', L.evalTools.sameAssistant], providerOption], tools.usesProvider ? 'provider' : '',
    (value) => changeTools(c, { ...assistantChoice(tools, tools.assistant), ...(value ? { provider: true } : {}) })) : null;
  return [who, grader, el('div', 'eval-field-help', L.evalTools.textOnly)];
}
function toolFields(c) {
  const tools = c.tools;
  if (!tools) return null;
  const { provider } = tools;
  const providerOption = provider?.status === 'ok' ? ['provider', evalText(L.evalTools.provider, provider)] : null;
  const selects = tools.runs ? runSelects(c, tools, providerOption) : [toolSelect(L.evalTools.writer,
    [...tools.assistants.map(assistantOption), ...(providerOption ? [providerOption] : [])], tools.usesProvider ? 'provider' : tools.assistant,
    (value) => changeTools(c, value === 'provider' ? { provider: true } : assistantChoice(tools, value)))];
  const missing = evalText(L.evalTools.missing, { assistant: assistantName(tools.assistant) }) + '. ' + L.evalTools.choose;
  return el('div', 'eval-tools-choice', undefined, [
    ...selects, c.toolError ? el('div', 'eval-field-error', c.toolError) : null,
    tools.missing ? el('div', 'eval-field-warn', missing) : null,
    tools.usesProvider ? el('p', 'eval-note', evalText(provider.local ? L.evalTools.stays : L.evalTools.leaves, provider)) : null
  ]);
}
// Sin el asistente que hace falta no se puede confirmar: evita una orden que acabaría en nada.
function confirmButton(c, label) {
  const button = evalsBtn(label, () => approve(c), 'primary');
  if (c.tools?.missing) button.disabled = true;
  return button;
}
// Cada cambio pide otra vez el plan: cambian las llamadas, el coste y la huella que se aprueba.
async function changeTools(c, picked) {
  if (evalsUi.confirm !== c) return;
  const run = c.kind === 'run';
  const { assistant, provider, ...base } = run ? { file: c.file, candidate: c.candidate } : c.payload;
  const payload = { ...base, ...picked };
  const r = await evalsPost(run ? 'plan' : c.kind, payload);
  if (evalsUi.confirm !== c) return;
  const d = r.data;
  if (run && r.ok && d?.revision) return preview({ ...c, picked, plan: d, tools: d.tools, toolError: '' });
  if (!run && d?.error === 'needs-approval' && d.plan && d.revision) {
    return preview({ ...c, payload, plan: d.plan, revision: d.revision, tree: d.tree, tools: d.tools, toolError: '' });
  }
  preview({ ...c, toolError: aiError(d?.error, d) });
}
// R51: un resultado solo vale para el asistente con el que se corrió.
function validLine(run) {
  if (run?.status !== 'done' || !Object.hasOwn(L.harness, run.assistant)) return null;
  const grader = run.grader && run.grader !== run.assistant ? ' · ' + evalText(L.evalTools.gradedBy, run) : '';
  return el('div', 'eval-valid small mute', evalText(L.evalTools.validFor, { assistant: assistantName(run.assistant) }) + grader);
}
`;
