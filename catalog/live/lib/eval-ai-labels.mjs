// Spec 044, R27, R29–R35. Textos de revisión y aprobación de las propuestas.
export const AI_LABELS = {
  es: {
    detected: 'Detectadas: {total} tuyas{types} · {generic} genéricas · {withEvals} con eval',
    plural: { skill: 'skills', agent: 'agentes', instructions: 'instrucciones', command: 'comandos', hook: 'hooks', mcp: 'MCP' },
    authorAi: 'Crear evals con IA', improveAi: 'Mejorar con IA', activate: 'Optimizar activación',
    author: 'El asistente leerá el elemento y la estructura del proyecto y propondrá de 6 a 10 casos para revisar.',
    'improve-ai': 'El asistente leerá los fallos y las respuestas de la corrida. Editará solo una copia y explicará el cambio.',
    queries: 'El asistente leerá la skill y propondrá entre 16 y 20 consultas para revisar antes de probar la activación.',
    optimize: 'Probar activación', optimizeHelp: 'Se probará cada consulta en copias del proyecto y se reescribirá la descripción con los fallos de ajuste.',
    budget: 'Hasta {runs} ejecuciones y {rewrites} reescrituras', confirmAi: 'Confirmar y continuar',
    proposal: 'Propuesta', review: 'Revisar casos', acceptAll: 'Aceptar todas', acceptSelected: 'Aceptar selección',
    discard: 'Descartar', accepted: 'Evals guardadas. Se conservaron los archivos existentes.',
    expected: 'Resultado esperado', noCases: 'Selecciona al menos un caso.', critique: 'Crítica del juez',
    diagnosis: 'Diagnóstico', rationale: 'Motivo del cambio', partialDiff: 'Vista parcial. Revisa el diff completo antes de aplicar.',
    batch: 'Consultas', triggerYes: 'Debe activarse', triggerNo: 'Debe quedar inactiva',
    rates: 'Iteración {iteration} · Ajuste {train} · Prueba {test}', working: 'El asistente está trabajando…',
    findings: {
      'no-distingue': 'No distingue. Añade una condición que solo se cumpla con la personalización.',
      'siempre-falla': 'Siempre falla. Revisa si el encargo contiene los datos necesarios.',
      'solo-con': 'Solo pasa con la personalización. Conserva esta comprobación para detectar regresiones.',
      empeora: 'Empeora con la personalización. Busca instrucciones que contradigan el encargo.',
      inestable: 'El resultado varía entre intentos. Aclara el criterio y repite la prueba.',
      'eval-mal-planteada': 'Eval posiblemente mal planteada. Revisa los archivos de ejemplo y el resultado esperado.'
    },
    unavailable: 'El lanzador de evals no está disponible. Revisa el equipamiento del proyecto.',
    invalidItem: 'Revisa el elemento y comprueba que siga marcado como relevante.'
  },
  en: {
    detected: 'Detected: {total} of yours{types} · {generic} generic · {withEvals} with evals',
    plural: { skill: 'skills', agent: 'agents', instructions: 'instructions', command: 'commands', hook: 'hooks', mcp: 'MCP servers' },
    authorAi: 'Create evals with AI', improveAi: 'Improve with AI', activate: 'Optimize activation',
    author: 'The assistant will read the item and the project layout and propose 6–10 cases for review.',
    'improve-ai': 'The assistant will read failures and responses from the run, edit a copy and explain the change.',
    queries: 'The assistant will read the skill and propose 16–20 queries to review before testing activation.',
    optimize: 'Test activation', optimizeHelp: 'Each query will run in project copies. Training errors will guide description rewrites.',
    budget: 'Up to {runs} runs and {rewrites} rewrites', confirmAi: 'Confirm and continue',
    proposal: 'Proposal', review: 'Review cases', acceptAll: 'Accept all', acceptSelected: 'Accept selection',
    discard: 'Discard', accepted: 'Saved evals. Existing files were preserved.',
    expected: 'Expected outcome', noCases: 'Select at least one case.', critique: 'Judge critique',
    diagnosis: 'Diagnosis', rationale: 'Reason for the change', partialDiff: 'Partial preview. Review the full diff before applying.',
    batch: 'Queries', triggerYes: 'Should activate', triggerNo: 'Should stay inactive',
    rates: 'Iteration {iteration} · Training {train} · Test {test}', working: 'The assistant is working…',
    findings: {
      'no-distingue': 'Passes either way. Add a condition only the customization can satisfy.',
      'siempre-falla': 'Always fails. Check that the request includes the necessary data.',
      'solo-con': 'Passes only with the customization. Keep this check to detect regressions.',
      empeora: 'Worse with the customization. Look for instructions that contradict the request.',
      inestable: 'Results vary across trials. Clarify the criterion and repeat the test.',
      'eval-mal-planteada': 'The eval may be poorly designed. Check the sample files and expected outcome.'
    },
    unavailable: 'The eval launcher is unavailable. Check the project setup.',
    invalidItem: 'Check the item and make sure it is still marked as relevant.'
  }
};
