// evalsmanual.mjs — acciones `create`, `form` y `edit` del tablero (spec 044, R42). Responsabilidad ÚNICA:
// crear y editar evals escritas a mano, sin IA ni procesos, con las reglas de `manual.mjs`.
// Razón de cambio: el contrato de esas tres acciones con la página.
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { createManualEval, loadManualForm, saveManualEval } from '../../evals/lib/manual.mjs';
import { classifiedItems } from './evalsstate.mjs';

const reply = (status, body) => ({ status, body });
const invalidForm = (errors) => reply(400, { error: 'invalid-form', errors });

// Solo estas acciones admiten el objeto `form` en el cuerpo.
export const FORM_ACTIONS = new Set(['create', 'edit', 'import-accept']);

/** El elemento relevante que nombra `id`, o el motivo por el que no vale. */
export function relevantItem(items, id) {
  if (typeof id !== 'string' || !id.trim()) return { error: 'invalid-id' };
  const exact = items.find((item) => `${item.kind}:${item.id}` === id);
  const matches = exact ? [exact] : items.filter((item) => item.id === id);
  if (matches.length !== 1) return { error: matches.length ? 'ambiguous-item' : 'unknown-item' };
  return matches[0].relevant ? { item: matches[0] } : { error: 'not-relevant' };
}

async function actionCreate({ root }, body) {
  const items = await classifiedItems(root);
  const { item, error } = relevantItem(items, body.id);
  if (error) return reply(400, { error });
  const shared = items.some((other) => other.id === item.id && other.kind !== item.kind);
  const res = await createManualEval({ root, item: { kind: item.kind, id: item.id }, shared, form: body.form });
  if (res.ok) return reply(200, { ok: true, file: res.file });
  return res.errors ? invalidForm(res.errors) : reply(400, { error: 'unsafe' });
}

async function actionForm({ root }, body) {
  const res = await loadManualForm({ root, file: body.file });
  if (!res.ok) return reply(400, { error: res.reason });
  const { ok, ...opened } = res;
  return reply(200, opened);
}

async function actionEdit({ root }, body) {
  const res = await saveManualEval({ root, file: body.file, form: body.form, revision: body.revision });
  if (res.ok) return reply(200, { ok: true, file: res.file });
  if (res.reason === 'invalid-form') return invalidForm(res.errors);
  if (res.reason === 'unsafe-path') return reply(400, { error: 'unsafe' });
  return reply(res.reason === 'stale-preview' ? 409 : 400, { error: res.reason });
}

export const MANUAL_ACTIONS = { create: actionCreate, form: actionForm, edit: actionEdit };
