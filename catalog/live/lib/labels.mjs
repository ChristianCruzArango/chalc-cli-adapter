// labels.mjs — los textos del tablero (spec 020, R7, R13). Responsabilidad ÚNICA: cada palabra que ve el
// usuario, en es y en. Razón de cambio: cómo se dice algo en la página.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.
//
// Paridad exacta de claves entre es y en: el test la exige, y además comprueba que cada `L.grupo.clave` que usa
// el script del navegador exista aquí. Los nombres de las etapas, su resultado y los hallazgos del portón NO
// están aquí: llegan ya escritos con las palabras del portón (`frameOf`, `messageOf`), las de `.chalc/gate.md`.

import { AI_LABELS } from './eval-ai-labels.mjs';
import { DATASET_LABELS } from './eval-dataset-labels.mjs';
import { DESIGN } from './eval-design-labels.mjs';
import { FORM_LABELS } from './eval-form-labels.mjs';
import { TOOL_LABELS } from './eval-tool-labels.mjs';
import { FEEDBACK } from './eval-feedback-labels.mjs';
import { MESSAGES } from '../../evals/lib/i18n.mjs';

const { plural: pluralEs, findings: findingsEs, ...aiEs } = AI_LABELS.es;
const { plural: pluralEn, findings: findingsEn, ...aiEn } = AI_LABELS.en;
const { evals: designEs, ...groupsEs } = DESIGN.es;
const { evals: designEn, ...groupsEn } = DESIGN.en;

const setErrors = ({ importErrors, refsNone, notGeneral, labelFailed }) => ({
  ...importErrors, 'no-reference': refsNone, 'not-general': notGeneral, 'invalid-label': labelFailed
});

export const LABELS = {
  es: {
    title: 'Tablero del proyecto',
    sections: {
      headline: 'Resumen', flow: 'Flujo SDD', charts: 'Tokens y tiempo por tarea', gate: 'Último portón', tasks: 'Tareas',
      notes: 'Notas de los roles', missing: 'Qué falta', specs: 'Specs', evals: 'Evals', activity: 'Actividad en vivo', nav: 'Secciones', team: 'Equipo'
    },
    evalVerdict: {
      pass: 'Cumple', fail: 'No cumple', unsupported: 'No medible con este asistente',
      claude: 'Claude', session: 'Modo sesión', customization: 'la personalización'
    },
    ...FEEDBACK.es, ...groupsEs, evalForm: FORM_LABELS.es, evalSets: DATASET_LABELS.es, evalSetErrors: setErrors(MESSAGES.es.datasets), ...TOOL_LABELS.es,
    evalPlural: pluralEs, evalFindings: findingsEs, evalErrors: MESSAGES.es.proposalErrors,
    evalReport: MESSAGES.es.runSummary,
    evalKinds: MESSAGES.es.kinds,
    evalReasons: MESSAGES.es.reasons,
    evalChanges: MESSAGES.es.candidateStatuses,
    evalLint: MESSAGES.es.lintCodes,
    evalWith: { skill: 'Con la skill', agent: 'Con el agente', command: 'Con el comando', hook: 'Con el hook', mcp: 'Con el MCP', instructions: 'Con las instrucciones' },
    evalWithout: { skill: 'sin ella', agent: 'sin él', command: 'sin él', hook: 'sin él', mcp: 'sin él', instructions: 'sin ellas' },
    evalSubject: { skill: 'la skill', agent: 'el agente', command: 'el comando', hook: 'el hook', mcp: 'el MCP', instructions: 'las instrucciones' },
    evalCheck: {
      'skill-used': 'que se active la skill {skill}', 'no-skill-used': 'que NO se active {skill}',
      'agent-used': 'que delegue en el agente {agent}', 'no-agent-used': 'que NO delegue en el agente {agent}',
      'tool-called': 'que use la herramienta {tool}', 'no-tool-called': 'que NO use la herramienta {tool}',
      response: 'que responda algo', 'output-contains': 'que la respuesta contenga «{text}»', 'output-matches': 'que la respuesta contenga «{pattern}»',
      'file-exists': 'que exista el archivo {path}', 'file-contains': 'que el archivo {path} contenga «{text}»',
      'file-matches': 'que el archivo {path} coincida con «{pattern}»', 'file-unchanged': 'que el archivo {path} no cambie',
      command: 'que el comando «{run}» termine bien', exit: 'que el comando «{run}» termine con código {exit}',
      judge: 'un juez IA califica la respuesta (gasta tokens)', 'max-time': 'como máximo {seconds} s',
      'max-turns': 'como máximo {max} turnos', 'diff-empty': 'que no cambie ningún archivo'
    },
    evalPass: {
      'skill-used': 'se activó la skill', 'agent-used': 'delegó en el agente', 'tool-called': 'usó la herramienta',
      response: 'respondió', 'output-contains': 'la respuesta contiene el texto', 'output-matches': 'la respuesta coincide',
      'file-exists': 'el archivo existe', 'file-contains': 'el archivo contiene el texto', 'file-matches': 'el archivo coincide',
      'file-unchanged': 'el archivo no cambió', 'diff-empty': 'no hubo cambios', command: 'el comando cumplió lo esperado',
      judge: 'el juez aprobó la respuesta', 'max-turns': 'respetó el límite de turnos', 'max-time': 'terminó a tiempo'
    },
    evalFail: {
      'skill-used': 'no se activó la skill', 'agent-used': 'no delegó', 'tool-called': 'no usó la herramienta',
      response: 'no respondió', 'output-contains': 'falta el texto en la respuesta', 'output-matches': 'la respuesta no coincide',
      'file-exists': 'no se encontró el archivo', 'file-contains': 'no se encontró el texto en el archivo', 'file-matches': 'el archivo no coincide',
      'file-unchanged': 'el archivo cambió o falta', 'diff-empty': 'hubo cambios', command: 'el comando no cumplió lo esperado',
      judge: 'el juez rechazó la respuesta', 'max-turns': 'superó el límite de turnos', 'max-time': 'superó el tiempo límite',
      timeout: 'se agotó el tiempo'
    },
    evals: {
      ...aiEs, ...designEs, noGain: MESSAGES.es.noGain, unsafe: MESSAGES.es.candidateUnsafe, unsafeOutside: MESSAGES.es.candidateLinkOutside,
      both: 'con y sin la personalización', starting: 'Arrancando el asistente…', noTrials: 'Sin intentos registrados.',
      executing: 'Ejecutando «{case}» {variant} (intento {attempt})', withShort: 'con', withoutShort: 'sin', baseNote: '(línea base)',
      accumulated: 'Coste acumulado', partial: '(parcial)', duration: 'Duración', showMore: 'Ver más',
      original: 'Original', copy: 'copia', copies: 'Copias en prueba', unchanged: 'sin cambios respecto al original',
      noEdits: 'La copia aún no tiene cambios', unreadable: 'No se pudo comparar la copia', oneChange: '1 archivo cambiado', changes: '{n} archivos cambiados',
      confirmImprove: 'Crear copia', makeCopy: 'Crea una copia (#{n}) de {item} para probar cambios.',
      madeCopy: 'Se creó la copia #{n} de {item} para probar cambios.',
      nextCopy: 'El original no cambia. Edita la copia en {dir} o pídeselo a tu asistente con /chalc-evals improve {id}. Después pulsa “Probar candidato” para compararla con el original y “Aplicar candidato” solo si mejora.',
      help: 'Probar ejecuta el asistente equipado en una copia del proyecto y consume tokens. Te pediremos confirmación antes de empezar.',
      typical: 'Petición típica', trigger: '¿Se activa sola?', more: 'Más', agents: 'Agentes', percent: ' %',
      untested: 'Sin probar todavía', testing: 'Probando…', cannotRun: 'No se pudo ejecutar', accuracy: 'Acierto',
      relevant: 'Personalizaciones relevantes', generic: 'De catálogo o excluidas', runs: 'Corridas',
      noItems: 'No se detectaron personalizaciones en el proyecto.', noRuns: 'Todavía no hay corridas de evals.',
      noEvals: 'sin evals', include: 'Incluir', exclude: 'Excluir de evals',
      draft: 'Crear borrador sin IA', lint: 'Validar evals', run: 'Probar', cancel: 'Cancelar',
      improve: 'Mejorar', apply: 'Aplicar candidato', confirmRun: 'Confirmar y correr', confirmApply: 'Confirmar y aplicar',
      close: 'Cerrar', detail: 'Detalle', running: 'en curso', done: 'terminada', cancelled: 'cancelada', failed: 'no se pudo ejecutar',
      unknown: 'desconocido', planTitle: 'Resumen de la corrida',
      hooksWarning: 'Aviso: los hooks y servidores MCP del proyecto se ejecutan dentro de la copia temporal.',
      diffTitle: 'Diff del candidato', noDiff: 'Sin cambios en el candidato.', lintOk: 'Todas las evals son válidas.',
      lintErrors: 'Errores de validación', runStarted: 'Probando… verás el avance en esta tarjeta', draftDone: 'Borradores actualizados.',
      improved: 'Candidato creado', applied: 'Candidato aplicado', actionError: 'No se pudo completar la acción.',
      cases: 'Casos', trials: 'Intentos', executions: 'Ejecuciones', assistant: 'Asistente', cost: 'Coste estimado',
      judge: 'Juez IA', baseline: 'Línea base', yes: 'sí', no: 'no', output: 'Respuesta', checks: 'Comprobaciones',
      trajectory: 'Trayectoria', candidate: 'Candidato', pickCandidate: 'Elige un candidato',
      model: 'Modelo', runCandidate: 'Probar candidato', before: 'Antes', after: 'Después', delta: 'Diferencia',
      points: 'puntos porcentuales', skills: 'Skills', tools: 'Herramientas', turns: 'Turnos', spent: 'Coste',
      input: 'Tokens de entrada', outputTokens: 'Tokens de salida', with: 'Con personalización', without: 'Sin personalización',
      pass: 'cumple', fail: 'no cumple', unsupported: 'no medible', 'env-error': 'error del entorno',
      stale: 'La vista previa ha cambiado. Revísala de nuevo antes de confirmar.', line: 'línea',
      commands: 'Los comandos de preparación y comprobación del proyecto también se ejecutan. Revisa el archivo antes de confirmar.',
      noAssistant: MESSAGES.es.useSessionMode, limit: MESSAGES.es.candidateLimit, truncated: 'Lista de errores truncada.'
    },
    // El equipo (spec 032): las mismas palabras que `node .chalc/team.mjs status`.
    team: {
      waiting: 'Espera al usuario', lead: 'líder', stalled: 'posible atasco: sin señal', closed: 'cerrada', attempt: 'intento'
    },
    teamStates: { draft: 'borrador', approved: 'aprobada', scheduled: 'programada', in_dev: 'en desarrollo', delivered: 'entregada', rejected: 'rechazada', reviewed_ok: 'revisada', integrated: 'integrada', blocked: 'bloqueada', escalated: 'escalada' },
    kpi: { progress: 'Avance', gate: 'Portón', tokens: 'Tokens', time: 'Tiempo', roles: 'Roles al día', next: 'Siguiente paso' },
    actions: {
      blocked_config: 'Completar .chalc/gate.json', sync_contract: 'Sincronizar el contrato', read_mail: 'Leer los avisos',
      run_gate: 'Correr el portón', fix_gate: 'Arreglar lo que reporta el portón', call_role: 'Llamar a un rol', fix_review: 'Corregir los hallazgos de un rol',
      tick_task: 'Marcar la tarea como hecha', work_task: 'Trabajar en la tarea', done: 'Feature terminada', ask_human: 'Necesita a una persona',
      fix_specs: 'Corregir la spec', approve_spec: 'Espera tu aprobación de la spec', red_task: 'Escribir los tests y registrarlos en rojo', approve_feature: 'Espera tu aprobación del cierre', deliver_spec: 'Entregar la spec'
    },
    phases: {
      constitution: 'Constitución', spec: 'Spec', plan: 'Plan', tasks: 'Tareas', implement: 'Implementación (TDD + mutación)',
      gate: 'Portón', roles: 'Roles', close: 'Cierre'
    },
    phase: { done: 'hecha', current: 'en curso', pending: 'pendiente', failed: 'con problemas' },
    status: { ok: 'OK', findings: 'con hallazgos', stale: 'revisión vieja', none: 'sin revisar' },
    marks: {
      complies: 'cumple', violates: 'no cumple', na: 'no aplica', reviewed: 'revisado', fixed: 'corregido', 'not-fixed': 'no corregido',
      finding: 'hallazgo', note: 'nota'
    },
    harness: { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', cursor: 'Cursor', copilot: 'GitHub Copilot' },
    task: { done: 'Hecha', current: 'En curso', pending: 'Pendiente' },
    agent: {
      working: 'Trabajando', waiting: 'Quieto', none: 'Sin actividad',
      workingHint: 'El agente está trabajando ahora.', waitingHint: 'El agente terminó su turno. La página sigue al día y se moverá sola cuando vuelva a trabajar.',
      noneHint: 'Todavía no hay actividad registrada (hook de actividad en .chalc/gate-hook.md).', inside: 'dentro'
    },
    words: {
      of: 'de', score: 'score', survivors: 'supervivientes', noGate: 'Todavía no hay evidencia del portón.',
      noActivity: 'Sin actividad registrada. Activa el hook de actividad (.chalc/gate-hook.md).', nothingMissing: 'Nada: la feature está completa.',
      pendingTasks: 'Tareas pendientes', pendingRoles: 'Roles que faltan', nextStep: 'Paso siguiente', updated: 'Actualizado', offline: 'Sin conexión con el tablero',
      principal: 'principal', start: 'entró', stop: 'salió', 'turn-end': 'terminó su turno',
      requirements: 'Requisitos', noRequirements: 'Sin requisitos citados', tokens: 'tokens', time: 'tiempo', started: 'Empezó',
      input: 'Entrada', output: 'Salida', cacheRead: 'Caché leída', cacheWrite: 'Caché escrita', total: 'Total',
      outside: 'Fuera de una tarea (spec, plan…)', noUsage: 'Sin tokens registrados: activa el hook de actividad (solo Claude Code).',
      taskActivity: 'Actividad de esta tarea', noTaskActivity: 'Esta tarea todavía no tiene actividad registrada.', noTaskTokens: 'Sin tokens registrados para esta tarea.',
      why: 'Por qué', noDetails: 'Sin hallazgos en esta etapa.', more: 'hallazgos más en .chalc/gate.md', findingOne: 'hallazgo', findingMany: 'hallazgos',
      file: 'Archivo', rule: 'Regla', hint: 'Haz clic en una tarea, una etapa o una nota para ver el detalle.',
      h: 'h', min: 'min', s: 's', ago: 'hace {t}', justNow: 'ahora mismo', noTask: 'sin tarea',
      from: 'Tareas de', requirementsN: 'requisitos', tasksN: 'tareas', requirementOne: 'requisito', taskOne: 'tarea', current: 'vigente', plan: 'plan', noPlan: 'sin plan',
      noSpecs: 'Todavía no hay specs en el proyecto.', noNotes: 'Ningún rol ha dejado notas todavía.', noTasks: 'Todavía no hay tareas.',
      task: 'Tarea', noTaskNow: 'Sin tarea en curso', gateWord: 'portón', by: 'por', and: 'y', next: 'siguiente', noGateYet: 'portón sin correr',
      detail: 'Detalle', pickStage: 'Elige una etapa para ver su porqué.',
      noLiveHarness: 'La actividad en vivo y los tokens salen de los hooks de Claude Code; este proyecto está equipado para {harness}, así que esa parte no se registra. Lo demás —flujo, tareas, portón, roles y sus notas— sí está al día.'
    }
  },
  en: {
    title: 'Project board',
    sections: {
      headline: 'Summary', flow: 'SDD flow', charts: 'Tokens and time per task', gate: 'Last gate', tasks: 'Tasks',
      notes: 'Role notes', missing: 'What is missing', specs: 'Specs', evals: 'Evals', activity: 'Live activity', nav: 'Sections', team: 'Team'
    },
    evalVerdict: {
      pass: 'Pass', fail: 'Fail', unsupported: 'Not measurable with this assistant',
      claude: 'Claude', session: 'Session mode', customization: 'the customization'
    },
    ...FEEDBACK.en, ...groupsEn, evalForm: FORM_LABELS.en, evalSets: DATASET_LABELS.en, evalSetErrors: setErrors(MESSAGES.en.datasets), ...TOOL_LABELS.en,
    evalPlural: pluralEn, evalFindings: findingsEn, evalErrors: MESSAGES.en.proposalErrors,
    evalReport: MESSAGES.en.runSummary,
    evalKinds: MESSAGES.en.kinds,
    evalReasons: MESSAGES.en.reasons,
    evalChanges: MESSAGES.en.candidateStatuses,
    evalLint: MESSAGES.en.lintCodes,
    evalWith: { skill: 'With the skill', agent: 'With the agent', command: 'With the command', hook: 'With the hook', mcp: 'With the MCP server', instructions: 'With the instructions' },
    evalWithout: { skill: 'without it', agent: 'without it', command: 'without it', hook: 'without it', mcp: 'without it', instructions: 'without them' },
    evalSubject: { skill: 'the skill', agent: 'the agent', command: 'the command', hook: 'the hook', mcp: 'the MCP server', instructions: 'the instructions' },
    evalCheck: {
      'skill-used': 'activate the {skill} skill', 'no-skill-used': 'do NOT activate {skill}',
      'agent-used': 'delegate to the {agent} agent', 'no-agent-used': 'do NOT delegate to the {agent} agent',
      'tool-called': 'use the {tool} tool', 'no-tool-called': 'do NOT use the {tool} tool',
      response: 'give a response', 'output-contains': 'the response contains “{text}”', 'output-matches': 'the response contains “{pattern}”',
      'file-exists': 'file {path} exists', 'file-contains': 'file {path} contains “{text}”',
      'file-matches': 'file {path} matches “{pattern}”', 'file-unchanged': 'file {path} stays unchanged',
      command: 'the command “{run}” succeeds', exit: 'the command “{run}” exits with code {exit}',
      judge: 'an AI judge grades the response (uses tokens)', 'max-time': 'at most {seconds} s',
      'max-turns': 'at most {max} turns', 'diff-empty': 'no files change'
    },
    evalPass: {
      'skill-used': 'the skill activated', 'agent-used': 'delegated to the agent', 'tool-called': 'used the tool',
      response: 'responded', 'output-contains': 'the response contains the text', 'output-matches': 'the response matches',
      'file-exists': 'the file exists', 'file-contains': 'the file contains the text', 'file-matches': 'the file matches',
      'file-unchanged': 'the file stayed unchanged', 'diff-empty': 'no files changed', command: 'the command met expectations',
      judge: 'the judge approved the response', 'max-turns': 'stayed within the turn limit', 'max-time': 'finished on time'
    },
    evalFail: {
      'skill-used': 'the skill did not activate', 'agent-used': 'did not delegate', 'tool-called': 'did not use the tool',
      response: 'did not respond', 'output-contains': 'the response lacks the text', 'output-matches': 'the response does not match',
      'file-exists': 'the file was not found', 'file-contains': 'the text was not found in the file', 'file-matches': 'the file does not match',
      'file-unchanged': 'the file changed or is missing', 'diff-empty': 'files changed', command: 'the command did not meet expectations',
      judge: 'the judge rejected the response', 'max-turns': 'exceeded the turn limit', 'max-time': 'exceeded the time limit',
      timeout: 'timed out'
    },
    evals: {
      ...aiEn, ...designEn, noGain: MESSAGES.en.noGain, unsafe: MESSAGES.en.candidateUnsafe, unsafeOutside: MESSAGES.en.candidateLinkOutside,
      both: 'with and without the customization', starting: 'Starting the assistant…', noTrials: 'No attempts recorded.',
      executing: 'Running “{case}” {variant} (attempt {attempt})', withShort: 'with', withoutShort: 'without', baseNote: '(baseline)',
      accumulated: 'Total cost', partial: '(partial)', duration: 'Duration', showMore: 'Show more',
      original: 'Original', copy: 'copy', copies: 'Copies under test', unchanged: 'unchanged from the original',
      noEdits: 'The copy has no changes yet', unreadable: 'Could not compare the copy', oneChange: '1 file changed', changes: '{n} files changed',
      confirmImprove: 'Create copy', makeCopy: 'Create a copy (#{n}) of {item} to test changes.',
      madeCopy: 'Created copy #{n} of {item} to test changes.',
      nextCopy: 'The original stays unchanged. Edit the copy in {dir} or ask your assistant with /chalc-evals improve {id}. Then select “Test candidate” to compare it with the original and “Apply candidate” only if it improves.',
      help: 'Test runs the equipped assistant in a copy of the project and uses tokens. We’ll ask for confirmation before starting.',
      typical: 'Typical request', trigger: 'Does it activate on its own?', more: 'More', agents: 'Agents', percent: '%',
      untested: 'Not tested yet', testing: 'Testing…', cannotRun: 'Could not run', accuracy: 'Pass rate',
      relevant: 'Relevant customizations', generic: 'Catalog or excluded customizations', runs: 'Runs',
      noItems: 'No project customizations detected.', noRuns: 'No eval runs yet.',
      noEvals: 'no evals', include: 'Include', exclude: 'Exclude from evals',
      draft: 'Create draft without AI', lint: 'Validate evals', run: 'Test', cancel: 'Cancel',
      improve: 'Improve', apply: 'Apply candidate', confirmRun: 'Confirm and run', confirmApply: 'Confirm and apply',
      close: 'Close', detail: 'Detail', running: 'running', done: 'done', cancelled: 'cancelled', failed: 'could not run',
      unknown: 'unknown', planTitle: 'Run summary',
      hooksWarning: 'Warning: project hooks and MCP servers execute inside the temporary copy.',
      diffTitle: 'Candidate diff', noDiff: 'No changes in candidate.', lintOk: 'All evals are valid.',
      lintErrors: 'Validation errors', runStarted: 'Testing… you’ll see progress on this card', draftDone: 'Drafts updated.',
      improved: 'Candidate created', applied: 'Candidate applied', actionError: 'Action could not be completed.',
      cases: 'Cases', trials: 'Trials', executions: 'Runs', assistant: 'Assistant', cost: 'Estimated cost',
      judge: 'AI judge', baseline: 'Baseline', yes: 'yes', no: 'no', output: 'Output', checks: 'Checks',
      trajectory: 'Trajectory', candidate: 'Candidate', pickCandidate: 'Choose a candidate',
      model: 'Model', runCandidate: 'Test candidate', before: 'Before', after: 'After', delta: 'Difference',
      points: 'percentage points', skills: 'Skills', tools: 'Tools', turns: 'Turns', spent: 'Cost',
      input: 'Input tokens', outputTokens: 'Output tokens', with: 'With customization', without: 'Without customization',
      pass: 'pass', fail: 'fail', unsupported: 'not measurable', 'env-error': 'environment error',
      stale: 'The preview has changed. Review it again before confirming.', line: 'line',
      commands: 'Project setup and check commands also run. Review the file before confirming.',
      noAssistant: MESSAGES.en.useSessionMode, limit: MESSAGES.en.candidateLimit, truncated: 'Error list truncated.'
    },
    team: {
      waiting: 'Waiting for the user', lead: 'lead', stalled: 'possibly stalled: no signal', closed: 'closed', attempt: 'attempt'
    },
    teamStates: { draft: 'draft', approved: 'approved', scheduled: 'scheduled', in_dev: 'in development', delivered: 'delivered', rejected: 'rejected', reviewed_ok: 'reviewed', integrated: 'integrated', blocked: 'blocked', escalated: 'escalated' },
    kpi: { progress: 'Progress', gate: 'Gate', tokens: 'Tokens', time: 'Time', roles: 'Roles up to date', next: 'Next step' },
    actions: {
      blocked_config: 'Fill in .chalc/gate.json', sync_contract: 'Sync the contract', read_mail: 'Read the notes',
      run_gate: 'Run the gate', fix_gate: 'Fix what the gate reports', call_role: 'Call a role', fix_review: 'Fix a role\'s findings',
      tick_task: 'Tick the task', work_task: 'Work on the task', done: 'Feature complete', ask_human: 'Needs a person',
      fix_specs: 'Fix the spec', approve_spec: 'Waiting for your approval of the spec', red_task: 'Write the tests and register them as failing', approve_feature: 'Waiting for your approval of the close', deliver_spec: 'Deliver the spec'
    },
    phases: {
      constitution: 'Constitution', spec: 'Spec', plan: 'Plan', tasks: 'Tasks', implement: 'Implementation (TDD + mutation)',
      gate: 'Gate', roles: 'Roles', close: 'Close'
    },
    phase: { done: 'done', current: 'in progress', pending: 'pending', failed: 'with problems' },
    status: { ok: 'OK', findings: 'with findings', stale: 'stale review', none: 'not reviewed' },
    marks: {
      complies: 'complies', violates: 'violates', na: 'n/a', reviewed: 'reviewed', fixed: 'fixed', 'not-fixed': 'not fixed',
      finding: 'finding', note: 'note'
    },
    harness: { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', cursor: 'Cursor', copilot: 'GitHub Copilot' },
    task: { done: 'Done', current: 'In progress', pending: 'Pending' },
    agent: {
      working: 'Working', waiting: 'Idle', none: 'No activity',
      workingHint: 'The agent is working right now.', waitingHint: 'The agent ended its turn. The page is up to date and will move by itself when it works again.',
      noneHint: 'No activity recorded yet (activity hook in .chalc/gate-hook.md).', inside: 'inside'
    },
    words: {
      of: 'of', score: 'score', survivors: 'survivors', noGate: 'No gate evidence yet.',
      noActivity: 'No activity recorded. Enable the activity hook (.chalc/gate-hook.md).', nothingMissing: 'Nothing: the feature is complete.',
      pendingTasks: 'Pending tasks', pendingRoles: 'Roles still to pass', nextStep: 'Next step', updated: 'Updated', offline: 'Lost connection to the board',
      principal: 'main', start: 'started', stop: 'finished', 'turn-end': 'ended its turn',
      requirements: 'Requirements', noRequirements: 'No requirements cited', tokens: 'tokens', time: 'time', started: 'Started',
      input: 'Input', output: 'Output', cacheRead: 'Cache read', cacheWrite: 'Cache write', total: 'Total',
      outside: 'Outside a task (spec, plan…)', noUsage: 'No tokens recorded: enable the activity hook (Claude Code only).',
      taskActivity: 'Activity of this task', noTaskActivity: 'This task has no recorded activity yet.', noTaskTokens: 'No tokens recorded for this task.',
      why: 'Why', noDetails: 'No findings in this stage.', more: 'more findings in .chalc/gate.md', findingOne: 'finding', findingMany: 'findings',
      file: 'File', rule: 'Rule', hint: 'Click a task, a stage or a note to see the detail.',
      h: 'h', min: 'min', s: 's', ago: '{t} ago', justNow: 'just now', noTask: 'no task',
      from: 'Tasks from', requirementsN: 'requirements', tasksN: 'tasks', requirementOne: 'requirement', taskOne: 'task', current: 'current', plan: 'plan', noPlan: 'no plan',
      noSpecs: 'No specs in the project yet.', noNotes: 'No role has left notes yet.', noTasks: 'No tasks yet.',
      task: 'Task', noTaskNow: 'No task in progress', gateWord: 'gate', by: 'on', and: 'and', next: 'next', noGateYet: 'gate not run yet',
      detail: 'Detail', pickStage: 'Pick a stage to see why.',
      noLiveHarness: 'Live activity and tokens come from Claude Code hooks; this project is equipped for {harness}, so that part is not recorded. Everything else —flow, tasks, gate, roles and their notes— is up to date.'
    }
  }
};
