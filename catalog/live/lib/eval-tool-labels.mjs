// eval-tool-labels.mjs — textos es/en de asistentes y proveedor de IA en el tablero (spec 044, R50–R53).
// Responsabilidad ÚNICA: esas palabras, con las mismas claves en los dos idiomas. Razón de cambio: su redacción.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

export const TOOL_LABELS = {
  es: {
    evalTools: {
      missing: 'Este proyecto usa {assistant} y no está instalado',
      available: 'Al probar o crear evals puedes elegir otro asistente instalado: {names}.',
      noneInstalled: 'No hay ningún asistente soportado instalado: no se pueden correr evals desde aquí.',
      providerReady: 'Proveedor de IA: {label} configurado ({model}). Puedes usarlo para redactar y calificar.',
      providerNone: 'Proveedor de IA sin configurar. Es opcional; se configura solo en el terminal: chalc config-ia',
      providerBad: 'La configuración del proveedor de IA no se puede usar. Revísala en el terminal: chalc config-ia',
      who: 'Quién corre la eval', writer: 'Quién lo redacta', grader: 'Quién redacta y califica',
      sameAssistant: 'El mismo asistente', provider: 'Proveedor de IA: {label}', equipped: 'equipado',
      notInstalled: 'no instalado', notVisible: 'no ve este elemento',
      textOnly: 'El proveedor de IA solo redacta y califica: un API de texto no abre archivos ni usa skills. Correr la eval necesita un asistente instalado.',
      leaves: 'El contenido (elemento, archivos de contexto y respuestas) sale de este equipo hacia {label}: {host} · modelo {model}.',
      stays: 'El contenido se queda en este equipo: {label} responde en {host} · modelo {model}.',
      choose: 'Elige otra opción para continuar.', validFor: 'Vale para {assistant}', gradedBy: 'Calificó {grader}'
    },
    evalToolErrors: {
      'unknown-assistant': 'Ese asistente no está soportado. No se gastó nada.',
      'assistant-missing': '{assistant} no está instalado en este equipo. No se gastó nada.',
      'not-visible': '{assistant} busca estos elementos en {where} y este no está ahí: el resultado sería un 0 % falso. No se gastó nada.',
      'not-supported': '{assistant} no admite este tipo de elemento: el resultado sería un 0 % falso. No se gastó nada.',
      'no-provider': 'No hay un proveedor de IA que se pueda usar. Configúralo en el terminal con: chalc config-ia',
      conflict: 'En este paso se usa el asistente o el proveedor, no los dos.'
    }
  },
  en: {
    evalTools: {
      missing: 'This project uses {assistant} and it is not installed',
      available: 'When you test or create evals you can choose another installed assistant: {names}.',
      noneInstalled: 'No supported assistant is installed: evals cannot run from here.',
      providerReady: 'AI provider: {label} configured ({model}). You can use it to write and grade.',
      providerNone: 'No AI provider configured. It is optional and only set up in the terminal: chalc config-ia',
      providerBad: 'The AI provider configuration cannot be used. Check it in the terminal: chalc config-ia',
      who: 'Who runs the eval', writer: 'Who writes it', grader: 'Who writes and grades',
      sameAssistant: 'The same assistant', provider: 'AI provider: {label}', equipped: 'equipped',
      notInstalled: 'not installed', notVisible: 'cannot see this item',
      textOnly: 'The AI provider only writes and grades: a text API cannot open files or use skills. Running the eval needs an installed assistant.',
      leaves: 'The content (item, context files and responses) leaves this machine for {label}: {host} · model {model}.',
      stays: 'The content stays on this machine: {label} answers at {host} · model {model}.',
      choose: 'Choose another option to continue.', validFor: 'Applies to {assistant}', gradedBy: 'Graded by {grader}'
    },
    evalToolErrors: {
      'unknown-assistant': 'That assistant is not supported. Nothing was spent.',
      'assistant-missing': '{assistant} is not installed on this machine. Nothing was spent.',
      'not-visible': '{assistant} looks for these items in {where} and this one is not there: the result would be a false 0%. Nothing was spent.',
      'not-supported': '{assistant} does not support this kind of item: the result would be a false 0%. Nothing was spent.',
      'no-provider': 'There is no usable AI provider. Set it up in the terminal with: chalc config-ia',
      conflict: 'This step uses either the assistant or the provider, not both.'
    }
  }
};
