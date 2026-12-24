// textprovider.mjs — el proveedor con forma de asistente (spec 044, R52). Responsabilidad ÚNICA: dar a los pasos de
// texto (`runIsolatedPrompt`, juez) algo que contesta un prompt, con la key solo en su cierre. No abre archivos ni
// usa skills: no sirve para correr evals. Razón de cambio: lo que los pasos de texto esperan de quien redacta.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { askProvider } from './providerclient.mjs';

export function providerAssistant(provider) {
  return Object.freeze({
    id: provider.id, grader: `${provider.id}:${provider.model}`,
    ask: ({ prompt, timeoutMs, signal }) => askProvider(provider, { prompt, timeoutMs, signal })
  });
}
