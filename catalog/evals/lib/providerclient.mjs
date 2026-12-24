// providerclient.mjs — una petición de texto al proveedor de IA (spec 044, R52, R53). Responsabilidad ÚNICA:
// enviar un prompt y devolver el texto y su coste, con plazo, cancelación, tope de tamaño, sin seguir
// redirecciones y con errores reducidos a un código propio. Razón de cambio: cómo se habla con esas API.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

const RETRY_DELAYS = [500, 1500];
const MAX_REPLY_BYTES = 4 * 1024 * 1024;
const MAX_TOKENS = 16_384;
const ANTHROPIC_VERSION = '2023-06-01';
const STATUS_CODES = { 401: 'provider-key', 402: 'provider-credit', 403: 'provider-key', 429: 'provider-limit' };
const retryable = (status) => status === 429 || status >= 500;
const failure = (detail, costUsd = null) => ({ status: 'env-error', detail, costUsd });

function openaiRequest({ id, model, apiKey }, prompt) {
  return {
    path: '/chat/completions',
    headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
    body: {
      model, max_tokens: id === 'google' ? MAX_TOKENS / 2 : MAX_TOKENS, messages: [{ role: 'user', content: prompt }],
      ...(id === 'openrouter' && { usage: { include: true } })
    }
  };
}

function anthropicRequest({ model, apiKey }, prompt) {
  return {
    path: '/messages', headers: { 'x-api-key': apiKey, 'anthropic-version': ANTHROPIC_VERSION },
    body: { model, max_tokens: MAX_TOKENS, messages: [{ role: 'user', content: prompt }] }
  };
}

function openaiReply(data) {
  const choice = data?.choices?.[0];
  return { output: choice?.message?.content, cut: choice?.finish_reason === 'length' };
}

function anthropicReply(data) {
  const blocks = Array.isArray(data?.content) ? data.content : [];
  const output = blocks.map((block) => (typeof block?.text === 'string' ? block.text : '')).join('');
  return { output, cut: data?.stop_reason === 'max_tokens' };
}

const FORMATS = {
  openai: { request: openaiRequest, reply: openaiReply },
  anthropic: { request: anthropicRequest, reply: anthropicReply }
};

// `null` si la respuesta rebasa el tope: se corta la lectura sin guardar el resto.
async function readBounded(res, maxBytes) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of res.body ?? []) {
    bytes += chunk.length;
    if (bytes > maxBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parsedReply(text, format) {
  let data;
  try { data = JSON.parse(text); } catch { return failure('provider-reply'); }
  const cost = data?.usage?.cost;
  // Un coste ausente o ilegible es desconocido (`null`), nunca 0.
  const costUsd = typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null;
  const { output, cut } = format.reply(data);
  if (cut) return failure('provider-truncated', costUsd);
  return typeof output === 'string' && output.trim() ? { output, costUsd } : failure('provider-reply', costUsd);
}

function pause(ms, signal) {
  return new Promise((done) => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); done(); };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
    if (signal.aborted) finish();
  });
}

async function send(provider, prompt, { signal, maxBytes }) {
  const format = FORMATS[provider.kind];
  const { path, headers, body } = format.request(provider, prompt);
  const res = await fetch(provider.baseURL + path, {
    method: 'POST', redirect: 'error', signal, body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }
  });
  if (!res.ok) {
    // El cuerpo de un error puede repetir la petición: se descarta sin leerlo.
    await res.body?.cancel().catch(() => {});
    return { ...failure(STATUS_CODES[res.status] ?? `provider-http-${res.status}`), retry: retryable(res.status) };
  }
  const text = await readBounded(res, maxBytes);
  return text === null ? failure('provider-too-large') : parsedReply(text, format);
}

async function withRetries(provider, prompt, { signal, maxBytes, delays }) {
  for (let attempt = 0; ; attempt += 1) {
    const { retry, ...result } = await send(provider, prompt, { signal, maxBytes });
    if (!retry || attempt >= delays.length) return result;
    await pause(delays[attempt], signal);
    if (signal.aborted) return result;
  }
}

/**
 * Pide un texto al proveedor. `{ output, costUsd }` o `{ status: 'env-error', detail, costUsd }`; `detail` es un
 * código propio, sin la key ni el cuerpo recibido. El plazo cubre la petición con sus reintentos.
 */
export async function askProvider(provider, { prompt, timeoutMs, signal, delays = RETRY_DELAYS, maxBytes = MAX_REPLY_BYTES }) {
  if (signal?.aborted) return failure('cancelled');
  const ac = new AbortController();
  let stopped = null;
  const stop = (reason) => { stopped ??= reason; ac.abort(); };
  const onAbort = () => stop('cancelled');
  const timer = setTimeout(() => stop('judge-timeout'), timeoutMs);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const result = await withRetries(provider, prompt, { signal: ac.signal, maxBytes, delays });
    return stopped ? failure(stopped) : result;
  } catch {
    return failure(stopped ?? 'provider-network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
