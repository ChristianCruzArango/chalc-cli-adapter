// providerconfig.mjs — el proveedor de IA que configuró el usuario (spec 044, R52, R53). Responsabilidad ÚNICA:
// leerlo de su carpeta de chalc (`CHALC_HOME` o `~/.chalc`) o del entorno y validarlo. NADA del proyecto puede
// elegirlo, cambiarlo ni activarlo: un repo clonado es del atacante. Razón de cambio: el formato de esa
// configuración o la tabla de proveedores (se contrasta con `lib/ai.mjs` en tests; aquí no se importa `lib/`).
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { envValue } from './childenv.mjs';
import { isRealInsideRoot, readSafeFile } from './fsutil.mjs';

export const PROVIDERS = {
  openrouter: { label: 'OpenRouter', kind: 'openai', baseURL: 'https://openrouter.ai/api/v1', defaultModel: 'anthropic/claude-sonnet-4.6', needsKey: true },
  anthropic: { label: 'Anthropic', kind: 'anthropic', baseURL: 'https://api.anthropic.com/v1', defaultModel: 'claude-sonnet-4-6', needsKey: true },
  openai: { label: 'OpenAI', kind: 'openai', baseURL: 'https://api.openai.com/v1', defaultModel: 'gpt-4o', needsKey: true },
  google: { label: 'Google Gemini', kind: 'openai', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultModel: 'gemini-2.0-flash', needsKey: true },
  ollama: { label: 'Ollama', kind: 'openai', baseURL: 'http://localhost:11434/v1', defaultModel: 'llama3.1', needsKey: false }
};

const MAX_CONFIG_BYTES = 256 * 1024;
const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/i;
const KEY_RE = /^[\x21-\x7e]{1,1024}$/;
const MODEL_RE = /^[\w~@][\w~@.:/+-]{0,199}$/;
const problem = (status) => ({ status });
const string = (value) => (typeof value === 'string' ? value.trim() : '');

function parseURL(text) {
  try { return new URL(text); } catch { return null; }
}

/** https siempre, salvo loopback, y sin credenciales en la URL. */
export function isSafeBaseURL(baseURL) {
  const url = parseURL(baseURL);
  if (!url || url.username || url.password) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.test(url.hostname));
}

const realOf = async (path) => { try { return await realpath(path); } catch { return path; } };

async function insideProject(root, dir) {
  if (!root) return false;
  return isRealInsideRoot(resolve(root), dir) || isRealInsideRoot(await realOf(root), await realOf(dir));
}

// `{ config }` o `{ status }` con el motivo por el que se ignora el archivo.
async function readUserFile({ env, home, root }) {
  const custom = envValue(env, 'CHALC_HOME');
  const dir = custom ? resolve(custom) : join(home ?? homedir(), '.chalc');
  if (await insideProject(root, dir)) return problem('in-project');
  const read = await readSafeFile(dir, join(dir, 'config.json'), MAX_CONFIG_BYTES);
  if (read.status !== 'ok') return problem(read.status === 'missing' ? 'none' : 'unsafe');
  try {
    const config = JSON.parse(read.text);
    return config && typeof config === 'object' && !Array.isArray(config) ? { config } : problem('invalid');
  } catch { return problem('invalid'); }
}

// El entorno manda. Si elige OTRO proveedor, la key, el modelo y la URL del archivo no se usan: son del anterior.
function settingsOf(config, env) {
  const chosen = envValue(env, 'CHALC_PROVIDER').trim();
  const saved = string(config.provider);
  const base = chosen && chosen !== saved ? {} : config;
  return {
    provider: chosen || saved,
    apiKey: envValue(env, 'CHALC_API_KEY').trim() || string(base.apiKey),
    model: envValue(env, 'CHALC_MODEL').trim() || string(base.model),
    baseURL: envValue(env, 'CHALC_BASE_URL').trim() || string(base.baseURL)
  };
}

function validated({ provider: id, apiKey, model: wanted, baseURL: custom }) {
  if (!Object.hasOwn(PROVIDERS, id)) return problem('unknown-provider');
  const { label, kind, baseURL: standard, defaultModel, needsKey } = PROVIDERS[id];
  if (needsKey && !apiKey) return problem('no-key');
  if (apiKey && !KEY_RE.test(apiKey)) return problem('bad-key');
  const baseURL = (custom || standard).replace(/\/+$/, '');
  if (!isSafeBaseURL(baseURL)) return problem('insecure-url');
  const model = wanted || defaultModel;
  if (!MODEL_RE.test(model)) return problem('bad-model');
  const host = new URL(baseURL).hostname;
  const provider = { status: 'ok', id, label, kind, model, baseURL, host, local: LOOPBACK.test(host) };
  // No enumerable: serializar o copiar el proveedor nunca arrastra la key.
  return Object.defineProperty(provider, 'apiKey', { value: apiKey, enumerable: false });
}

/**
 * El proveedor configurado (`status: 'ok'`) o el motivo por el que no lo hay: `none`, `invalid`, `unsafe`,
 * `in-project`, `unknown-provider`, `no-key`, `bad-key`, `insecure-url` o `bad-model`.
 */
export async function readProvider({ env = process.env, home, root } = {}) {
  const file = await readUserFile({ env, home, root });
  const settings = settingsOf(file.config ?? {}, env);
  if (!settings.provider) return problem(file.status ?? 'none');
  const provider = validated(settings);
  // Con el archivo ignorado, lo que falta es lo que había en él: ese es el motivo útil.
  return provider.status === 'no-key' && file.status && file.status !== 'none' ? problem(file.status) : provider;
}

/** Lo que se puede enseñar en el terminal y en el tablero. Nunca la key, ni en parte. */
export function providerInfo({ status, id, label, model, host, local }) {
  return status === 'ok' ? { status, id, label, model, host, local } : { status };
}
