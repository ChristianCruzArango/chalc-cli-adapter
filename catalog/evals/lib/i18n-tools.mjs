// i18n-tools.mjs — textos es/en de asistentes y proveedor de IA en el terminal (spec 044, R50–R53).
// Responsabilidad ÚNICA: esos mensajes, con las mismas claves en los dos idiomas. Razón de cambio: su redacción.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

const names = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', copilot: 'GitHub Copilot', antigravity: 'Antigravity' };

export const TOOL_MESSAGES = {
  es: {
    names,
    listTitle: 'Asistentes soportados (se buscan en el PATH, sin ejecutarlos):',
    row: (name, { equipped, installed }) => `${name} — ${installed ? 'instalado' : 'no instalado'}${equipped ? ' · equipado en este proyecto' : ''}`,
    missing: (name) => `Este proyecto usa ${name} y no está instalado en este equipo.`,
    alternatives: (flags) => `Puedes usar otro solo para esta orden: ${flags}. El resultado valdrá para ese asistente.`,
    noAlternatives: 'No hay otro asistente instalado que sirva para esto.',
    useProvider: 'También puedes usar tu proveedor de IA en este paso: --provider.',
    missingChosen: (name) => `${name} no está instalado en este equipo. No se gastó nada. Míralos con: node .chalc/evals.mjs assistants`,
    unknown: (id) => `No hay ningún asistente «${id}». Míralos con: node .chalc/evals.mjs assistants`,
    notVisible: (name, where) => `${name} busca estos elementos en ${where} y este no está ahí: no lo vería y el resultado sería un 0 % falso. No se gastó nada.`,
    notSupported: (name) => `${name} no admite este tipo de elemento: no lo vería y el resultado sería un 0 % falso. No se gastó nada.`,
    conflict: 'En este paso se usa el asistente o el proveedor, no los dos: elige --assistant o --provider.',
    textOnly: 'El proveedor de IA solo redacta y califica textos. Correr evals y medir la activación necesita un asistente instalado, porque un API de texto no abre archivos ni usa skills.',
    providerReady: (label, model, host) => `Proveedor de IA: ${label} configurado (modelo ${model}, ${host}).`,
    providerPlan: (label, model, host) => `Proveedor de IA: ${label} · modelo: ${model} · ${host}`,
    providerJudge: (label, count) => (count === 1 ? `Califica ${label}: 1 llamada.` : `Califica ${label}: ${count} llamadas.`),
    leaves: (label, host) => `El contenido (elemento, archivos de contexto y respuestas) SALE de este equipo hacia ${label} (${host}).`,
    stays: (label, host) => `El contenido se queda en este equipo: ${label} responde en ${host}.`,
    validFor: (name) => `Este resultado vale para ${name}.`,
    providerStatus: {
      none: 'No hay ningún proveedor de IA configurado. Configúralo en el terminal con: chalc config-ia',
      invalid: 'La configuración de chalc no es un JSON válido y se ignoró. Repítela con: chalc config-ia',
      unsafe: 'La configuración de chalc se ignoró: debe ser un archivo normal de hasta 256 KiB, no un enlace ni una carpeta. Repítela con: chalc config-ia',
      'in-project': 'La configuración de chalc se ignoró porque está dentro del proyecto. El proveedor solo se toma de tu usuario: chalc config-ia',
      'unknown-provider': 'El proveedor de IA configurado no está soportado. Elige otro con: chalc config-ia',
      'no-key': 'El proveedor de IA no tiene key. Ponla en el terminal con: chalc config-ia (o en la variable CHALC_API_KEY)',
      'bad-key': 'La key del proveedor de IA tiene caracteres no válidos. Repítela con: chalc config-ia',
      'insecure-url': 'La URL del proveedor de IA debe usar https (http solo se admite en este mismo equipo). Corrígela con: chalc config-ia',
      'bad-model': 'El modelo configurado para el proveedor de IA no es válido. Corrígelo con: chalc config-ia'
    }
  },
  en: {
    names,
    listTitle: 'Supported assistants (looked up on PATH, never executed):',
    row: (name, { equipped, installed }) => `${name} — ${installed ? 'installed' : 'not installed'}${equipped ? ' · equipped in this project' : ''}`,
    missing: (name) => `This project uses ${name} and it is not installed on this machine.`,
    alternatives: (flags) => `You can use another one for this command only: ${flags}. The result will apply to that assistant.`,
    noAlternatives: 'No other installed assistant can do this.',
    useProvider: 'You can also use your AI provider for this step: --provider.',
    missingChosen: (name) => `${name} is not installed on this machine. Nothing was spent. See them with: node .chalc/evals.mjs assistants`,
    unknown: (id) => `There is no assistant "${id}". See them with: node .chalc/evals.mjs assistants`,
    notVisible: (name, where) => `${name} looks for these items in ${where} and this one is not there: it would not see it and the result would be a false 0%. Nothing was spent.`,
    notSupported: (name) => `${name} does not support this kind of item: it would not see it and the result would be a false 0%. Nothing was spent.`,
    conflict: 'This step uses either the assistant or the provider, not both: choose --assistant or --provider.',
    textOnly: 'The AI provider only writes and grades text. Running evals and measuring activation need an installed assistant, because a text API cannot open files or use skills.',
    providerReady: (label, model, host) => `AI provider: ${label} configured (model ${model}, ${host}).`,
    providerPlan: (label, model, host) => `AI provider: ${label} · model: ${model} · ${host}`,
    providerJudge: (label, count) => (count === 1 ? `Graded by ${label}: 1 call.` : `Graded by ${label}: ${count} calls.`),
    leaves: (label, host) => `The content (item, context files and responses) LEAVES this machine for ${label} (${host}).`,
    stays: (label, host) => `The content stays on this machine: ${label} answers at ${host}.`,
    validFor: (name) => `This result applies to ${name}.`,
    providerStatus: {
      none: 'No AI provider is configured. Set it up in the terminal with: chalc config-ia',
      invalid: 'The chalc configuration is not valid JSON and was ignored. Redo it with: chalc config-ia',
      unsafe: 'The chalc configuration was ignored: it must be a regular file of up to 256 KiB, not a link or a folder. Redo it with: chalc config-ia',
      'in-project': 'The chalc configuration was ignored because it is inside the project. The provider only comes from your user: chalc config-ia',
      'unknown-provider': 'The configured AI provider is not supported. Choose another with: chalc config-ia',
      'no-key': 'The AI provider has no key. Set it in the terminal with: chalc config-ia (or in the CHALC_API_KEY variable)',
      'bad-key': 'The AI provider key has invalid characters. Redo it with: chalc config-ia',
      'insecure-url': 'The AI provider URL must use https (http is only allowed on this same machine). Fix it with: chalc config-ia',
      'bad-model': 'The model configured for the AI provider is not valid. Fix it with: chalc config-ia'
    }
  }
};
