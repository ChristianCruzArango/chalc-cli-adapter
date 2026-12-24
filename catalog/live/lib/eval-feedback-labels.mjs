// Spec 044, R22d, R23c y R27. Textos de diagnóstico del detalle de las corridas.
export const FEEDBACK = {
  es: {
    evalProblem: {
      'agent-used': 'No delegó en el agente {agent}', 'no-agent-used': 'Delegó en el agente {agent} cuando no debía',
      'skill-used': 'La skill {skill} no se activó', 'no-skill-used': 'La skill {skill} se activó cuando no debía',
      'tool-called': 'No usó la herramienta {tool}', 'no-tool-called': 'Usó la herramienta {tool} cuando no debía',
      'file-exists': 'No se encontró el archivo {path}', 'file-contains': 'El archivo {path} no contiene “{text}”',
      'file-matches': 'El archivo {path} no coincide con “{pattern}”', 'file-unchanged': 'El archivo {path} cambió o falta',
      'output-contains': 'La respuesta no contiene “{text}”', 'output-matches': 'La respuesta no coincide con “{pattern}”',
      'max-turns': 'Superó el límite de {max} turnos', 'max-time': 'Superó el límite de {seconds} s',
      exit: 'El comando `{run}` terminó con código {code}', timeoutCommand: 'El comando `{run}` agotó el tiempo',
      outputCommand: 'La salida del comando `{run}` no coincide con lo esperado', command: 'Falló el comando `{run}`'
    },
    evalBase: {
      pass: 'Sin {subject} sí pasó la comprobación', fail: 'Sin {subject} también falló la comprobación',
      delegated: 'Sin {subject} sí delegó', missedAgent: 'Sin {subject} tampoco delegó',
      active: 'Sin {subject} sí se activó', inactive: 'Sin {subject} tampoco se activó',
      responded: 'Sin {subject} también respondió', same: 'Sin {subject} sí respondió igual'
    },
    evalHint: {
      title: 'Qué mejorar',
      login: 'Inicia sesión en el asistente (p. ej. claude /login) y vuelve a probar.',
      install: 'Instala el asistente o usa el modo sesión.',
      environment: 'Revisa el error del entorno y vuelve a probar.',
      draft: 'Este encargo es el borrador automático: escribe uno real y añade archivos de ejemplo en setup.files.',
      overuse: 'La skill se activa donde no debe: acota su descripción.',
      unused: '{assistant} no eligió {item}. Haz su descripción más concreta (cuándo usarlo y para qué) o pide algo que de verdad lo necesite.',
      both: 'Esta comprobación no distingue: pasa con y sin {item}. Cámbiala por una que solo pase gracias a {item}.',
      zero: 'Un 0 % suele indicar una eval mal planteada: lee la respuesta antes de cambiar {item}.'
    }
  },
  en: {
    evalProblem: {
      'agent-used': 'Did not delegate to the {agent} agent', 'no-agent-used': 'Delegated to the {agent} agent when it should not have',
      'skill-used': 'The {skill} skill did not activate', 'no-skill-used': 'The {skill} skill activated when it should not have',
      'tool-called': 'Did not use the {tool} tool', 'no-tool-called': 'Used the {tool} tool when it should not have',
      'file-exists': 'File {path} was not found', 'file-contains': 'File {path} does not contain “{text}”',
      'file-matches': 'File {path} does not match “{pattern}”', 'file-unchanged': 'File {path} changed or is missing',
      'output-contains': 'The response does not contain “{text}”', 'output-matches': 'The response does not match “{pattern}”',
      'max-turns': 'Exceeded the limit of {max} turns', 'max-time': 'Exceeded the time limit of {seconds} s',
      exit: 'The command `{run}` exited with code {code}', timeoutCommand: 'The command `{run}` timed out',
      outputCommand: 'The output of `{run}` did not match expectations', command: 'The command `{run}` failed'
    },
    evalBase: {
      pass: 'Without {subject}, the check passed', fail: 'Without {subject}, the check failed too',
      delegated: 'Without {subject}, it did delegate', missedAgent: 'Without {subject}, it did not delegate either',
      active: 'Without {subject}, it did activate', inactive: 'Without {subject}, it did not activate either',
      responded: 'Without {subject}, it also responded', same: 'Without {subject}, it gave the same response'
    },
    evalHint: {
      title: 'What to improve',
      login: 'Sign in to the assistant (e.g. claude /login) and try again.',
      install: 'Install the assistant or use session mode.',
      environment: 'Check the environment error and try again.',
      draft: 'This is the automatic draft. Write a real request and add example files in setup.files.',
      overuse: 'The skill activates when it should not. Narrow its description.',
      unused: '{assistant} did not choose {item}. Be more specific about when and why to use it, or ask for something that really needs it.',
      both: 'This check passes with and without {item}. Replace it with one that only passes thanks to {item}.',
      zero: 'A 0% pass rate often points to a poorly designed eval. Read the response before changing {item}.'
    }
  }
};
