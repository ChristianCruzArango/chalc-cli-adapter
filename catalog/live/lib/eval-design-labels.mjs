// Spec 044, R41 y R27. Textos del resumen, las tarjetas, la ventana de aprobación, la tabla de corridas y el detalle.
export const DESIGN = {
  es: {
    evals: {
      intro: 'Comprueba con casos reales si tus skills, agentes e instrucciones mejoran las respuestas del asistente.',
      tileOwn: 'tuyas', tileGeneric: 'genéricas', tileGenericHint: 'de catálogo o excluidas', tileWithEvals: 'con evals',
      tileOf: 'de {total} tuyas', tileLastRun: 'Última corrida', never: 'todavía ninguna', d: 'd',
      manual: 'Crear a mano', manualNew: 'Nueva eval a mano', viewImprovement: 'Ver mejora', edit: 'Editar',
      menu: 'Más acciones', dismiss: 'Cancelar', closeWindow: 'Cerrar ventana', evalsCount: 'Evals ({n})',
      colDate: 'Fecha', colEval: 'Eval', colItem: 'Elemento', colState: 'Estado', colResult: 'Resultado',
      colCost: 'Coste', colCandidate: 'Candidato', colActions: 'Acciones',
      metric: 'con {with} · sin {without} · {delta}', metricAlone: 'con {with}',
      step: '{variant}, intento {n} de {total} · {clock}', inProgress: 'En curso: {step}',
      steps: 'Qué va a pasar', costUnknownHint: 'Aún no hay corridas de este tipo para estimarlo.',
      costHint: 'Según corridas anteriores.', allowed: 'Órdenes permitidas',
      titleAuthor: 'Crear evals con IA para {item}', 'titleImprove-ai': 'Mejorar {item} con IA',
      titleQueries: 'Proponer consultas de activación para {item}', titleOptimize: 'Optimizar la activación de {item}',
      titleRun: 'Probar «{eval}» de {item}', titleRunCandidate: 'Probar el candidato #{n} de {item}',
      titleImprove: 'Crear una copia de {item}', titleApply: 'Aplicar el candidato #{n} a {item}',
      titleReview: 'Propuesta #{n} para {item}', titleView: 'Mejora propuesta para {item}',
      metSentence: 'Con {subject} se cumplen {passed} de {total} {unit}.', unitExpectations: 'expectativas',
      unitChecks: 'comprobaciones', fromChecks: 'Esta eval no tiene expectativas: se mide con sus comprobaciones automáticas.',
      noMeasure: 'Esta corrida no guardó resultados medibles.', thExpectation: 'Qué debía cumplirse',
      thWith: 'Con', thWithout: 'Sin', thTag: 'Diagnóstico', evidence: 'Evidencia', mixed: 'varía entre intentos',
      notMeasured: 'sin medir', answers: 'Respuestas del asistente', answer: 'Ver respuesta {variant}',
      improveAiHelp: 'El asistente leerá los fallos de esta corrida, editará solo una copia y explicará el cambio. Verás el coste estimado antes de confirmar.',
      contextLabel: 'Archivos de contexto (opcional)', contextAdd: 'Añadir', contextUsed: 'Contexto usado',
      contextHelp: 'Hasta 10 rutas del proyecto que el asistente debe leer para escribir casos realistas. Si no indicas ninguna, él elige cuáles leer con una llamada más.',
      contextInvalid: 'No se puede usar esa ruta: no existe, está ignorada por git o puede contener secretos.',
      calls: 'Llamadas al asistente', callsTwo: '2 (elegir contexto y redactar)', callsOne: '1 (redactar)'
    },
    evalKindTitles: { skill: 'Skills', agent: 'Agentes', instructions: 'Instrucciones', mcp: 'MCP', command: 'Comandos', hook: 'Hooks' },
    evalKindHelp: {
      skill: 'Skill del proyecto, sin descripción.', agent: 'Agente del proyecto, sin descripción.',
      instructions: 'Instrucciones que el asistente lee en cada sesión.', mcp: 'Servidor MCP configurado en el proyecto.',
      command: 'Comando del proyecto, sin descripción.', hook: 'Hook que se ejecuta junto al asistente.'
    },
    evalWithoutFull: { skill: 'Sin la skill', agent: 'Sin el agente', command: 'Sin el comando', hook: 'Sin el hook', mcp: 'Sin el MCP', instructions: 'Sin las instrucciones' },
    evalStates: {
      none: 'Sin evals', untestedOne: '1 eval, sin probar', untested: '{n} evals, sin probar', error: 'No se pudo ejecutar',
      cancelled: 'Cancelada', unmeasured: 'Sin resultado medible', pass: 'Cumple', fail: 'No cumple', gain: 'Aporta +{delta} pts (con {with} · sin {without})',
      same: 'No aporta (con {with} · sin {without})', worse: 'Empeora {delta} pts (con {with} · sin {without})',
      alone: 'Cumple {with} (sin comparar)'
    },
    evalRunStates: { running: 'En curso', pass: 'Cumple', fail: 'No cumple', 'env-error': 'Error de entorno', cancelled: 'Cancelada', unmeasured: 'No medible' },
    evalContrib: {
      gain: '{subject} aporta +{delta} pts', same: '{subject} no aporta: el resultado es el mismo con y sin',
      worse: '{subject} empeora el resultado: {delta} pts'
    },
    evalTags: { gain: 'Aporta', same: 'No distingue', never: 'Siempre falla', worse: 'Empeora', flaky: 'Inestable', unmet: 'No se cumple' },
    evalGroups: {
      same: '{count} de {total} se cumplen también sin {subject}: el caso es demasiado fácil. Sugerencia: añade un caso donde sin {subject} falle.',
      sameOne: '1 de {total} se cumple también sin {subject}: no distingue. Sugerencia: cámbiala por una condición que solo se cumpla gracias a {subject}.',
      never: '{count} de {total} fallan con y sin {subject}. Sugerencia: revisa que el encargo traiga los datos necesarios y que {subject} cubra esas reglas.',
      neverOne: '1 de {total} falla con y sin {subject}. Sugerencia: revisa que el encargo traiga los datos necesarios y que {subject} cubra esa regla.',
      unmet: '{count} de {total} no se cumplen. Sugerencia: lee la respuesta y compara sin {subject} para saber si la regla falta o el caso pide demasiado.',
      unmetOne: '1 de {total} no se cumple. Sugerencia: lee la respuesta y compara sin {subject} para saber si la regla falta o el caso pide demasiado.',
      worse: '{count} de {total} solo fallan con {subject}. Sugerencia: busca instrucciones que contradigan el encargo.',
      worseOne: '1 de {total} solo falla con {subject}. Sugerencia: busca instrucciones que contradigan el encargo.',
      flaky: '{count} de {total} cambian de un intento a otro. Sugerencia: aclara el criterio y repite la prueba.',
      flakyOne: '1 de {total} cambia de un intento a otro. Sugerencia: aclara el criterio y repite la prueba.',
      gain: '{count} de {total} solo se cumplen gracias a {subject}. Consérvalas para detectar regresiones.',
      gainOne: '1 de {total} solo se cumple gracias a {subject}. Consérvala para detectar regresiones.'
    },
    evalRowText: {
      'skill-used': 'Usa la skill {skill}', 'no-skill-used': 'No usa la skill {skill}',
      'agent-used': 'Delega en el agente {agent}', 'no-agent-used': 'No delega en el agente {agent}',
      'tool-called': 'Usa la herramienta {tool}', 'no-tool-called': 'No usa la herramienta {tool}',
      response: 'Responde algo', 'output-contains': 'La respuesta contiene «{text}»', 'output-matches': 'La respuesta coincide con «{pattern}»',
      'file-exists': 'Existe el archivo {path}', 'file-contains': 'El archivo {path} contiene «{text}»',
      'file-matches': 'El archivo {path} coincide con «{pattern}»', 'file-unchanged': 'El archivo {path} no cambia',
      'diff-empty': 'No cambia ningún archivo', command: 'El comando «{run}» termina bien', judge: 'El juez IA aprueba la respuesta',
      'max-turns': 'Termina en {max} turnos o menos', 'max-time': 'Termina en {seconds} s o menos', other: 'Comprobación automática'
    },
    evalSteps: {
      author: ['El asistente lee el elemento y los archivos de contexto.', 'Propone de 6 a 10 casos. No cambia nada en tu proyecto.', 'Tú revisas la propuesta y guardas los casos que quieras.'],
      'improve-ai': ['El asistente lee los fallos y las respuestas de la corrida.', 'Edita solo una copia del elemento y explica el cambio.', 'Tú pruebas la copia y decides si se aplica.'],
      queries: ['El asistente lee la skill.', 'Propone entre 16 y 20 consultas: unas deben activarla y otras no.', 'Tú las revisas antes de probar la activación.'],
      optimize: ['Cada consulta se prueba en copias del proyecto.', 'La descripción se reescribe con los fallos y se vuelve a medir.', 'Si mejora, queda como candidato para que lo revises.'],
      run: ['Se copia el proyecto a una carpeta temporal.', 'El asistente resuelve el encargo {runs} veces en total.', 'Se comprueba cada respuesta y verás el resultado aquí.'],
      improve: ['Se crea una copia del elemento. El original no cambia.', 'Editas la copia a mano o con tu asistente.', 'Pruebas la copia y la aplicas solo si mejora.'],
      apply: ['Se sustituye el original por la copia.', 'Solo cambian los archivos del diff de abajo.']
    },
    evalHelp: {
      manual: 'Escribe tú el encargo y lo que debe cumplirse. Sin IA y sin coste.',
      author: 'El asistente lee el elemento y propone de 6 a 10 casos. Gasta tokens.',
      draft: 'Crea dos evals de plantilla para completar a mano. Sin coste.',
      improve: 'Crea una copia del elemento para editarla y probarla sin tocar el original.',
      activate: 'Comprueba con consultas de ejemplo si la skill se activa cuando debe y ajusta su descripción.',
      runCandidate: 'Corre la eval con la copia y la compara con el original.',
      apply: 'Sustituye el original por la copia después de mostrarte el diff.',
      view: 'Muestra qué cambió en la copia y por qué, antes de aplicar nada.',
      exclude: 'Deja de mostrar este elemento aquí. Puedes volver a incluirlo más abajo.'
    }
  },
  en: {
    evals: {
      intro: 'Check with real cases whether your skills, agents and instructions improve the assistant’s answers.',
      tileOwn: 'yours', tileGeneric: 'generic', tileGenericHint: 'from the catalog or excluded', tileWithEvals: 'with evals',
      tileOf: 'of {total} yours', tileLastRun: 'Last run', never: 'none yet', d: 'd',
      manual: 'Create by hand', manualNew: 'New eval by hand', viewImprovement: 'View improvement', edit: 'Edit',
      menu: 'More actions', dismiss: 'Cancel', closeWindow: 'Close window', evalsCount: 'Evals ({n})',
      colDate: 'Date', colEval: 'Eval', colItem: 'Item', colState: 'Status', colResult: 'Result',
      colCost: 'Cost', colCandidate: 'Candidate', colActions: 'Actions',
      metric: 'with {with} · without {without} · {delta}', metricAlone: 'with {with}',
      step: '{variant}, trial {n} of {total} · {clock}', inProgress: 'Running: {step}',
      steps: 'What will happen', costUnknownHint: 'There are no runs of this kind yet to estimate it.',
      costHint: 'Based on earlier runs.', allowed: 'Allowed commands',
      titleAuthor: 'Create evals with AI for {item}', 'titleImprove-ai': 'Improve {item} with AI',
      titleQueries: 'Propose activation queries for {item}', titleOptimize: 'Optimize activation of {item}',
      titleRun: 'Test “{eval}” for {item}', titleRunCandidate: 'Test candidate #{n} of {item}',
      titleImprove: 'Create a copy of {item}', titleApply: 'Apply candidate #{n} to {item}',
      titleReview: 'Proposal #{n} for {item}', titleView: 'Proposed improvement for {item}',
      metSentence: 'With {subject}, {passed} of {total} {unit} are met.', unitExpectations: 'expectations',
      unitChecks: 'checks', fromChecks: 'This eval has no expectations: it is measured with its automatic checks.',
      noMeasure: 'This run stored no measurable results.', thExpectation: 'What had to be met',
      thWith: 'With', thWithout: 'Without', thTag: 'Diagnosis', evidence: 'Evidence', mixed: 'varies across trials',
      notMeasured: 'not measured', answers: 'Assistant responses', answer: 'View response {variant}',
      improveAiHelp: 'The assistant will read the failures of this run, edit only a copy and explain the change. You will see the estimated cost before confirming.',
      contextLabel: 'Context files (optional)', contextAdd: 'Add', contextUsed: 'Context used',
      contextHelp: 'Up to 10 project paths the assistant should read to write realistic cases. If you give none, it picks which to read with one more call.',
      contextInvalid: 'That path cannot be used: it does not exist, is ignored by git or may contain secrets.',
      calls: 'Assistant calls', callsTwo: '2 (pick context and write)', callsOne: '1 (write)'
    },
    evalKindTitles: { skill: 'Skills', agent: 'Agents', instructions: 'Instructions', mcp: 'MCP servers', command: 'Commands', hook: 'Hooks' },
    evalKindHelp: {
      skill: 'Project skill, no description.', agent: 'Project agent, no description.',
      instructions: 'Instructions the assistant reads in every session.', mcp: 'MCP server configured in the project.',
      command: 'Project command, no description.', hook: 'Hook that runs alongside the assistant.'
    },
    evalWithoutFull: { skill: 'Without the skill', agent: 'Without the agent', command: 'Without the command', hook: 'Without the hook', mcp: 'Without the MCP server', instructions: 'Without the instructions' },
    evalStates: {
      none: 'No evals', untestedOne: '1 eval, not tested', untested: '{n} evals, not tested', error: 'Could not run',
      cancelled: 'Cancelled', unmeasured: 'No measurable result', pass: 'Pass', fail: 'Fail', gain: 'Adds +{delta} pts (with {with} · without {without})',
      same: 'Adds nothing (with {with} · without {without})', worse: 'Worse by {delta} pts (with {with} · without {without})',
      alone: 'Meets {with} (not compared)'
    },
    evalRunStates: { running: 'Running', pass: 'Pass', fail: 'Fail', 'env-error': 'Environment error', cancelled: 'Cancelled', unmeasured: 'Not measurable' },
    evalContrib: {
      gain: '{subject} adds +{delta} pts', same: '{subject} adds nothing: the result is the same with and without it',
      worse: '{subject} makes the result worse: {delta} pts'
    },
    evalTags: { gain: 'Adds value', same: 'No difference', never: 'Always fails', worse: 'Worse', flaky: 'Unstable', unmet: 'Not met' },
    evalGroups: {
      same: '{count} of {total} are also met without {subject}: the case is too easy. Suggestion: add a case that fails without {subject}.',
      sameOne: '1 of {total} is also met without {subject}: it makes no difference. Suggestion: replace it with a condition only {subject} can satisfy.',
      never: '{count} of {total} fail with and without {subject}. Suggestion: check that the request includes the necessary data and that {subject} covers those rules.',
      neverOne: '1 of {total} fails with and without {subject}. Suggestion: check that the request includes the necessary data and that {subject} covers that rule.',
      unmet: '{count} of {total} are not met. Suggestion: read the answer and compare without {subject} to learn whether the rule is missing or the case asks too much.',
      unmetOne: '1 of {total} is not met. Suggestion: read the answer and compare without {subject} to learn whether the rule is missing or the case asks too much.',
      worse: '{count} of {total} fail only with {subject}. Suggestion: look for instructions that contradict the request.',
      worseOne: '1 of {total} fails only with {subject}. Suggestion: look for instructions that contradict the request.',
      flaky: '{count} of {total} change from one trial to the next. Suggestion: clarify the criterion and repeat the test.',
      flakyOne: '1 of {total} changes from one trial to the next. Suggestion: clarify the criterion and repeat the test.',
      gain: '{count} of {total} are met only thanks to {subject}. Keep them to detect regressions.',
      gainOne: '1 of {total} is met only thanks to {subject}. Keep it to detect regressions.'
    },
    evalRowText: {
      'skill-used': 'Uses the {skill} skill', 'no-skill-used': 'Does not use the {skill} skill',
      'agent-used': 'Delegates to the {agent} agent', 'no-agent-used': 'Does not delegate to the {agent} agent',
      'tool-called': 'Uses the {tool} tool', 'no-tool-called': 'Does not use the {tool} tool',
      response: 'Gives a response', 'output-contains': 'The response contains “{text}”', 'output-matches': 'The response matches “{pattern}”',
      'file-exists': 'File {path} exists', 'file-contains': 'File {path} contains “{text}”',
      'file-matches': 'File {path} matches “{pattern}”', 'file-unchanged': 'File {path} does not change',
      'diff-empty': 'No file changes', command: 'The command “{run}” succeeds', judge: 'The AI judge approves the response',
      'max-turns': 'Finishes in {max} turns or fewer', 'max-time': 'Finishes in {seconds} s or less', other: 'Automatic check'
    },
    evalSteps: {
      author: ['The assistant reads the item and the context files.', 'It proposes 6–10 cases. Nothing changes in your project.', 'You review the proposal and save the cases you want.'],
      'improve-ai': ['The assistant reads the failures and responses of the run.', 'It edits only a copy of the item and explains the change.', 'You test the copy and decide whether to apply it.'],
      queries: ['The assistant reads the skill.', 'It proposes 16–20 queries: some should activate it and some should not.', 'You review them before testing activation.'],
      optimize: ['Each query runs in copies of the project.', 'The description is rewritten from the failures and measured again.', 'If it improves, it becomes a candidate for you to review.'],
      run: ['The project is copied to a temporary folder.', 'The assistant works on the request {runs} times in total.', 'Each response is checked and you will see the result here.'],
      improve: ['A copy of the item is created. The original stays unchanged.', 'You edit the copy by hand or with your assistant.', 'You test the copy and apply it only if it improves.'],
      apply: ['The original is replaced by the copy.', 'Only the files in the diff below change.']
    },
    evalHelp: {
      manual: 'Write the request and what must be met yourself. No AI and no cost.',
      author: 'The assistant reads the item and proposes 6–10 cases. Uses tokens.',
      draft: 'Creates two template evals to complete by hand. No cost.',
      improve: 'Creates a copy of the item to edit and test without touching the original.',
      activate: 'Checks with sample queries whether the skill activates when it should and adjusts its description.',
      runCandidate: 'Runs the eval with the copy and compares it with the original.',
      apply: 'Replaces the original with the copy after showing you the diff.',
      view: 'Shows what changed in the copy and why, before applying anything.',
      exclude: 'Stops showing this item here. You can include it again further down.'
    }
  }
};
