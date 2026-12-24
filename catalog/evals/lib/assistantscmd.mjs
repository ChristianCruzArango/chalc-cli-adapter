// assistantscmd.mjs — las herramientas disponibles, en el terminal (spec 044, R50–R52). Responsabilidad ÚNICA: la
// orden `assistants` y explicar una elección: por qué se rechaza, qué falta, qué alternativas hay y qué sale hacia
// el proveedor. Razón de cambio: cómo se cuenta eso en el terminal.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { availableAssistants } from './available.mjs';
import { providerInfo, readProvider } from './providerconfig.mjs';
import { sanitizeTerminal } from './sanitize.mjs';
import { splitToolArgs } from './toolargs.mjs';
import { alternatives, chooseTools } from './toolchoice.mjs';

const nameOf = (tools, id) => (Object.hasOwn(tools.names, id) ? tools.names[id] : sanitizeTerminal(id));

const flagsOf = (ids) => ids.map((id) => `--assistant ${id}`).join(', ');

/** Dice para qué asistente vale un resultado (R51). */
export function writeValidFor({ t: { tools }, write }, id) {
  if (Object.hasOwn(tools.names, id)) write(tools.validFor(tools.names[id]));
}

/** `assistants`: cada asistente soportado con equipado e instalado, y el estado del proveedor. No ejecuta ninguno. */
export async function assistantsCommand(ctx, { targetOf }) {
  const { t: { tools, usage }, write, root, env, home } = ctx;
  if (ctx.args.length) { write(usage); return 1; }
  const target = await targetOf(root);
  const list = await availableAssistants(root, { target, env });
  write(tools.listTitle);
  for (const a of list) write(`  ${a.installed ? '✔' : '﹣'} ${tools.row(tools.names[a.id], a)}`);
  const equipped = list.find((a) => a.equipped);
  if (equipped && !equipped.installed) {
    write(tools.missing(tools.names[equipped.id]));
    const ids = list.filter((a) => a.installed).map((a) => a.id);
    write(ids.length ? tools.alternatives(flagsOf(ids)) : tools.noAlternatives);
  }
  const provider = providerInfo(await readProvider({ env, home, root }));
  write(provider.status === 'ok' ? tools.providerReady(provider.label, provider.model, provider.host) : tools.providerStatus[provider.status]);
  write(tools.textOnly);
  return 0;
}

function writeRejection(ctx, choice) {
  const { t: { tools }, write } = ctx;
  const name = choice.assistant === undefined ? '' : nameOf(tools, choice.assistant);
  const messages = {
    conflict: () => tools.conflict,
    'unknown-assistant': () => tools.unknown(sanitizeTerminal(choice.assistant)),
    'assistant-missing': () => tools.missingChosen(name),
    'not-visible': () => (choice.where ? tools.notVisible(name, choice.where) : tools.notSupported(name)),
    'no-provider': () => tools.providerStatus[choice.status]
  };
  // `unknown-item` ya lo explicó quien buscó el elemento; `no-assistant` lo explica cada orden.
  if (Object.hasOwn(messages, choice.error)) write(messages[choice.error]());
}

/**
 * Lee `--assistant` y `--provider` de la orden y decide con qué se hace. Devuelve la elección con `args` sin esas
 * opciones y `request` para buscar alternativas, o `null` si ya se escribió por qué no se puede.
 * `onNoAssistant` escribe el aviso propio de la orden cuando el proyecto no tiene un asistente soportado.
 */
export async function toolsFor(ctx, { target, runs, itemOf, picked, onNoAssistant }) {
  const request = {
    root: ctx.root, env: ctx.env, home: ctx.home, target, injected: ctx.assistant, runs, itemOf,
    assistant: picked.assistant, provider: picked.provider
  };
  const choice = await chooseTools(request);
  if (choice.ok) return { ...choice, request };
  if (choice.error === 'no-assistant') onNoAssistant();
  else writeRejection(ctx, choice);
  return null;
}

/** Los argumentos de la orden sin la elección de herramienta, o `null` tras escribir el uso. */
export function pickedTools(ctx) {
  const picked = splitToolArgs(ctx.args);
  if (!picked) ctx.write(ctx.t.usage);
  return picked;
}

/**
 * Si falta el asistente equipado, lo dice con las alternativas. Devuelve si falta. En el plan (`planOnly`) solo avisa
 * cuando hay algo que elegir; al confirmar lo dice siempre, antes de gastar.
 */
export async function warnMissing(ctx, { missing, request }, { planOnly = false } = {}) {
  if (!missing) return false;
  const { t: { tools }, write } = ctx;
  const ids = await alternatives(request);
  const provider = !request.runs && (await readProvider(request)).status === 'ok';
  if (planOnly && !ids.length && !provider) return true;
  write(tools.missing(nameOf(tools, request.target)));
  if (ids.length) write(tools.alternatives(flagsOf(ids)));
  if (provider) write(tools.useProvider);
  if (!ids.length && !provider) write(tools.noAlternatives);
  return true;
}

/** Qué proveedor se usa, con qué modelo y si el contenido sale del equipo (R52). */
export function writeProviderPlan(ctx, { provider, reviewer }, judgeRuns = 0) {
  if (!provider) return;
  const { t: { tools }, write } = ctx;
  const { label, model, host, local } = provider;
  write(tools.providerPlan(label, sanitizeTerminal(model), sanitizeTerminal(host)));
  if (reviewer) write(tools.textOnly);
  if (judgeRuns) write(tools.providerJudge(label, judgeRuns));
  write(local ? tools.stays(label, sanitizeTerminal(host)) : tools.leaves(label, sanitizeTerminal(host)));
}
