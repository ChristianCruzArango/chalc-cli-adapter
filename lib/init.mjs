// lib/init.mjs — registro de stacks para `chalc init`: arquitecturas sugeridas, pasos del scaffolder
// OFICIAL de cada lenguaje (ng new / nest new / create-vite / fastify generate / dotnet new) y carpetas por arquitectura.
// Determinista y sin tokens: analiza la propuesta por señales y sugiere; el usuario decide.
// Bilingüe (es/en) según el idioma del sistema: los textos de arquitectura son { es, en }.

import { lang, t } from './i18n.mjs';
import { architectureFlow, renderFolderMap } from './init-folders.mjs';
import { aiLine, MAX_ANSWER_CHARS, MAX_CLARIFICATION_CHARS } from './init-aitext.mjs';
import { slugify } from './slug.mjs';
import { angularCliPkg, nestNewArgs, scaffoldPkg } from './init-cli.mjs';
import { REACT_TEST_FILES, REACT_TEST_PACKAGES, REACT_TEST_SCRIPT } from './init-testkit.mjs';

// Texto en el idioma `code` (por defecto, el de la interfaz): string plano u objeto { es, en }.
export function archText(value, code = lang) {
  if (value && typeof value === 'object') return value[code] || value.es || value.en || '';
  return value || '';
}

// Principios obligatorios en el idioma del contenido (R36: `chalc init --lang`).
export const mandatoryPrinciples = (code = lang) => (code === 'en'
  ? ['minimal implementation', 'Clean Code', 'SOLID', 'modular architecture', 'high cohesion and low coupling', 'testable-by-design code', 'explicit responsibilities per folder, file and symbol']
  : ['implementación mínima', 'Clean Code', 'SOLID', 'arquitectura modular', 'alta cohesión y bajo acoplamiento', 'código testeable desde el diseño', 'responsabilidades explícitas por carpeta, archivo y símbolo']);

export const MANDATORY_DESIGN_PRINCIPLES = mandatoryPrinciples();

// Versión exacta del CLI oficial según el Node instalado: vive en init-cli.mjs (se re-exporta).
export { ANGULAR_CLI_NODE, NEST_CLI_NODE, angularCliPkg, nestCliPkg, pickCliTag, resolveScaffoldTool, scaffoldToolSummary } from './init-cli.mjs';

// Cada stack: scaffold OFICIAL (pasos a ejecutar), verify (install+build) y arquitecturas con sus carpetas.
// step.cwd: 'parent' = el scaffolder crea <name>/ desde el directorio padre; 'project' = corre dentro de <name>/.
export const STACKS = {
  angular: {
    label: 'Angular (TypeScript)',
    scaffold: () => [{ label: 'ng new (Angular CLI)', command: 'npx', args: (name) => ['--yes', angularCliPkg(), 'new', name, '--routing', '--style=css', '--ssr=false', '--skip-git', '--defaults'], cwd: 'parent' }],
    verify: [
      { label: { es: 'instalar dependencias', en: 'install dependencies' }, command: 'npm', args: ['install'] },
      { label: { es: 'compilar', en: 'build' }, command: 'npm', args: ['run', 'build'] }
    ],
    pick: (a) => a.complexity === 'alta' || a.signals.includes('domain') ? 'modular-clean-architecture' : a.signals.includes('enterprise') ? 'enterprise-modular' : 'modular-feature-first',
    architectures: [
      { id: 'modular-feature-first', label: 'Angular Modular Feature-First', fit: { es: 'MVPs, dashboards y productos que necesitan velocidad sin perder orden.', en: 'MVPs, dashboards and products that need speed without losing structure.' }, tradeoff: { es: 'Menos ceremonia inicial; cuida los boundaries para no degradarse al crecer.', en: 'Less upfront ceremony; mind the boundaries so it does not degrade as it grows.' }, folders: ['src/app/core', 'src/app/shared', 'src/app/features'] },
      { id: 'modular-clean-architecture', label: 'Angular Modular Clean Architecture', fit: { es: 'Apps con reglas de negocio claras, vida larga o dominio que debe aislarse de UI/API.', en: 'Apps with clear business rules, long life, or a domain that must be isolated from UI/API.' }, tradeoff: { es: 'Más estructura inicial; compensa cuando hay dominio real y cambios frecuentes.', en: 'More upfront structure; pays off with a real domain and frequent change.' }, folders: ['src/app/core', 'src/app/shared', 'src/app/domain', 'src/app/application', 'src/app/infrastructure', 'src/app/presentation'] },
      { id: 'enterprise-modular', label: 'Angular Enterprise Modular', fit: { es: 'Equipos grandes, módulos lazy, permisos, múltiples dominios y mantenimiento sostenido.', en: 'Large teams, lazy modules, permissions, multiple domains and sustained maintenance.' }, tradeoff: { es: 'Mayor disciplina y más decisiones al inicio; evita deuda en proyectos grandes.', en: 'More discipline and upfront decisions; avoids debt on large projects.' }, folders: ['src/app/core', 'src/app/shared', 'src/app/features', 'src/app/layouts', 'src/app/domains', 'src/app/testing'] }
    ]
  },

  nestjs: {
    label: 'NestJS (TypeScript)',
    scaffold: () => [{ label: 'nest new (NestJS CLI)', command: 'npx', args: (name) => nestNewArgs(name), cwd: 'parent' }],
    verify: [
      { label: { es: 'instalar dependencias', en: 'install dependencies' }, command: 'npm', args: ['install'] },
      { label: { es: 'compilar', en: 'build' }, command: 'npm', args: ['run', 'build'] }
    ],
    pick: (a) => a.signals.includes('enterprise') || a.signals.includes('realtime') ? 'enterprise-microservices' : (a.complexity === 'alta' || a.signals.includes('domain')) ? 'clean-hexagonal' : 'modular-feature',
    architectures: [
      { id: 'modular-feature', label: 'NestJS Modular por Features', fit: { es: 'APIs y servicios que crecen por módulos; rápido y ordenado.', en: 'APIs and services that grow by modules; fast and tidy.' }, tradeoff: { es: 'Menos capas; cuida los boundaries entre módulos.', en: 'Fewer layers; mind boundaries between modules.' }, folders: ['src/common', 'src/config', 'src/modules'] },
      { id: 'clean-hexagonal', label: 'NestJS Clean / Hexagonal', fit: { es: 'Dominio que debe aislarse del framework y la infraestructura.', en: 'A domain that must be isolated from the framework and infrastructure.' }, tradeoff: { es: 'Más capas y mapeo; compensa con reglas de negocio reales.', en: 'More layers and mapping; pays off with real business rules.' }, folders: ['src/common', 'src/config', 'src/modules', 'src/domain', 'src/application', 'src/infrastructure'] },
      { id: 'enterprise-microservices', label: 'NestJS Enterprise / Microservicios', fit: { es: 'Múltiples servicios, colas, health checks, equipos grandes.', en: 'Multiple services, queues, health checks, large teams.' }, tradeoff: { es: 'Más operación e infraestructura desde el inicio.', en: 'More operations and infrastructure from the start.' }, folders: ['src/common', 'src/config', 'src/modules', 'src/health', 'libs'] }
    ]
  },

  // React con Vite (spec 025, R9, R12). Además del scaffolder, el kit de pruebas: create-vite no trae runner.
  // `starterFiles` los escribe el re-moldeo sin pisar nada que ya exista.
  react: {
    label: 'React (TypeScript + Vite)',
    scaffold: () => [
      // Stryker disable next-line StringLiteral: `cwd: ''` cae en 'parent', el valor por defecto de scaffoldSteps
      { label: 'create-vite (React + TypeScript)', command: 'npx', args: (name) => ['--yes', scaffoldPkg('react'), name, '--template', 'react-ts', '--no-interactive', '--no-immediate'], cwd: 'parent' },
      { label: { es: 'kit de pruebas (Vitest + Testing Library)', en: 'test kit (Vitest + Testing Library)' }, command: 'npm', args: ['install', '--save-dev', '--save-exact', ...REACT_TEST_PACKAGES], cwd: 'project' },
      { label: { es: 'script `test`', en: '`test` script' }, command: 'npm', args: ['pkg', 'set', `scripts.test=${REACT_TEST_SCRIPT}`], cwd: 'project' }
    ],
    starterFiles: REACT_TEST_FILES,
    verify: [
      { label: { es: 'instalar dependencias', en: 'install dependencies' }, command: 'npm', args: ['install'] },
      { label: { es: 'compilar', en: 'build' }, command: 'npm', args: ['run', 'build'] }
    ],
    pick: (a) => a.complexity === 'alta' || a.signals.includes('domain') ? 'clean-architecture' : a.signals.includes('enterprise') ? 'enterprise-modular' : 'feature-first',
    architectures: [
      { id: 'feature-first', label: 'React Feature-First', fit: { es: 'SPAs, MVPs y dashboards que crecen por pantallas; rápido y ordenado.', en: 'SPAs, MVPs and dashboards that grow by screens; fast and tidy.' }, tradeoff: { es: 'Menos capas; cuida que un feature no importe a otro.', en: 'Fewer layers; keep features from importing each other.' }, folders: ['src/app', 'src/features', 'src/shared'] },
      { id: 'clean-architecture', label: 'React Clean Architecture', fit: { es: 'Reglas de negocio reales en el cliente que deben aislarse de la UI y de la API.', en: 'Real business rules on the client that must be isolated from the UI and the API.' }, tradeoff: { es: 'Más capas y mapeo; compensa con dominio real y vida larga.', en: 'More layers and mapping; pays off with a real domain and a long life.' }, folders: ['src/app', 'src/shared', 'src/domain', 'src/application', 'src/infrastructure', 'src/presentation'] },
      { id: 'enterprise-modular', label: 'React Enterprise Modular', fit: { es: 'Equipos grandes, muchos features, layouts y permisos; mantenimiento sostenido.', en: 'Large teams, many features, layouts and permissions; sustained maintenance.' }, tradeoff: { es: 'Más disciplina y decisiones al inicio; evita deuda al crecer.', en: 'More discipline and upfront decisions; avoids debt as it grows.' }, folders: ['src/app', 'src/core', 'src/shared', 'src/features', 'src/layouts', 'src/testing'] }
    ]
  },

  // Fastify (spec 025, R10): fastify-cli genera `src/plugins` y `src/routes` (autoload) y su runner de
  // pruebas (node:test + c8). Su script de compilación se llama `build:ts`, no `build`.
  fastify: {
    label: 'Fastify (TypeScript)',
    // Stryker disable next-line StringLiteral: `cwd: ''` cae en 'parent', el valor por defecto de scaffoldSteps
    scaffold: () => [{ label: 'fastify generate (fastify-cli)', command: 'npx', args: (name) => ['--yes', scaffoldPkg('fastify'), 'generate', name, '--lang=ts'], cwd: 'parent' }],
    verify: [
      { label: { es: 'instalar dependencias', en: 'install dependencies' }, command: 'npm', args: ['install'] },
      { label: { es: 'compilar', en: 'build' }, command: 'npm', args: ['run', 'build:ts'] }
    ],
    pick: (a) => a.signals.includes('enterprise') || a.signals.includes('realtime') ? 'enterprise-modular' : (a.complexity === 'alta' || a.signals.includes('domain')) ? 'clean-hexagonal' : 'modular-plugins',
    architectures: [
      { id: 'modular-plugins', label: 'Fastify Modular (plugins)', fit: { es: 'APIs que crecen por módulos encapsulados como plugins; rápido y ordenado.', en: 'APIs that grow by modules encapsulated as plugins; fast and tidy.' }, tradeoff: { es: 'Menos capas; cuida los límites entre módulos.', en: 'Fewer layers; mind the boundaries between modules.' }, folders: ['src/plugins', 'src/routes', 'src/modules', 'src/shared'] },
      { id: 'clean-hexagonal', label: 'Fastify Clean / Hexagonal', fit: { es: 'Dominio que debe aislarse de Fastify y de la infraestructura.', en: 'A domain that must be isolated from Fastify and the infrastructure.' }, tradeoff: { es: 'Más capas y mapeo; compensa con reglas de negocio reales.', en: 'More layers and mapping; pays off with real business rules.' }, folders: ['src/plugins', 'src/routes', 'src/domain', 'src/application', 'src/infrastructure'] },
      { id: 'enterprise-modular', label: 'Fastify Enterprise Modular', fit: { es: 'Varios dominios, colas, health checks y equipos grandes.', en: 'Several domains, queues, health checks and large teams.' }, tradeoff: { es: 'Más operación e infraestructura desde el inicio.', en: 'More operations and infrastructure from the start.' }, folders: ['src/plugins', 'src/routes', 'src/modules', 'src/shared', 'src/config', 'src/health'] }
    ]
  },

  dotnet: {
    label: '.NET / C# (Web API)',
    scaffold: (architectureId) => architectureId === 'clean-architecture'
      ? [
          { label: { es: 'crear solución', en: 'create solution' }, command: 'dotnet', args: (name) => ['new', 'sln', '-n', name], cwd: 'project' },
          { label: 'Domain', command: 'dotnet', args: (name) => ['new', 'classlib', '-n', `${name}.Domain`, '-o', 'src/Domain'], cwd: 'project' },
          { label: 'Application', command: 'dotnet', args: (name) => ['new', 'classlib', '-n', `${name}.Application`, '-o', 'src/Application'], cwd: 'project' },
          { label: 'Infrastructure', command: 'dotnet', args: (name) => ['new', 'classlib', '-n', `${name}.Infrastructure`, '-o', 'src/Infrastructure'], cwd: 'project' },
          { label: 'Api', command: 'dotnet', args: (name) => ['new', 'webapi', '-n', `${name}.Api`, '-o', 'src/Api'], cwd: 'project' },
          { label: { es: 'enlazar proyectos a la solución', en: 'link projects to the solution' }, command: 'dotnet', args: (name) => ['sln', `${name}.sln`, 'add', `src/Domain/${name}.Domain.csproj`, `src/Application/${name}.Application.csproj`, `src/Infrastructure/${name}.Infrastructure.csproj`, `src/Api/${name}.Api.csproj`], cwd: 'project' }
        ]
      : [{ label: 'dotnet new webapi', command: 'dotnet', args: (name) => ['new', 'webapi', '-n', name], cwd: 'parent' }],
    verify: [
      { label: { es: 'restaurar', en: 'restore' }, command: 'dotnet', args: ['restore'] },
      { label: { es: 'compilar', en: 'build' }, command: 'dotnet', args: ['build', '--nologo'] }
    ],
    pick: (a) => a.complexity === 'alta' || a.signals.includes('domain') ? 'clean-architecture' : 'webapi-simple',
    architectures: [
      { id: 'webapi-simple', label: { es: '.NET Web API simple', en: '.NET Web API (simple)' }, fit: { es: 'Servicios pequeños/medianos sin dominio complejo; entrega rápida.', en: 'Small/medium services without a complex domain; fast delivery.' }, tradeoff: { es: 'Pocas capas; refactoriza a clean si el dominio crece.', en: 'Few layers; refactor to clean if the domain grows.' }, folders: ['Controllers', 'Services', 'Models'] },
      { id: 'clean-architecture', label: { es: '.NET Clean Architecture (solución + capas)', en: '.NET Clean Architecture (solution + layers)' }, fit: { es: 'Dominio de negocio real, vida larga, reglas que deben aislarse de framework/DB.', en: 'Real business domain, long life, rules that must be isolated from framework/DB.' }, tradeoff: { es: 'Más proyectos y ceremonia; compensa en sistemas grandes y mantenidos.', en: 'More projects and ceremony; pays off in large, maintained systems.' }, folders: ['src/Domain', 'src/Application', 'src/Infrastructure', 'src/Api'] }
    ]
  },

  // Flutter usa el SDK instalado en la máquina del usuario: `flutter create` toma esa versión (no se fija como en npm).
  flutter: {
    label: 'Flutter (Dart)',
    scaffold: () => [{ label: 'flutter create', command: 'flutter', args: (name) => ['create', name], cwd: 'parent' }],
    verify: [
      { label: { es: 'instalar dependencias', en: 'install dependencies' }, command: 'flutter', args: ['pub', 'get'], cwd: 'project' },
      { label: { es: 'analizar', en: 'analyze' }, command: 'flutter', args: ['analyze'], cwd: 'project' }
    ],
    pick: (a) => a.complexity === 'alta' || a.signals.includes('domain') ? 'clean-architecture' : a.signals.includes('enterprise') ? 'enterprise-modular' : 'feature-first',
    architectures: [
      { id: 'feature-first', label: 'Flutter Feature-First', fit: { es: 'MVPs y apps que crecen por pantallas/funcionalidades; rápido y ordenado.', en: 'MVPs and apps that grow by screens/features; fast and tidy.' }, tradeoff: { es: 'Menos capas; cuida los límites entre features.', en: 'Fewer layers; mind the boundaries between features.' }, folders: ['lib/core', 'lib/shared', 'lib/features'] },
      { id: 'clean-architecture', label: 'Flutter Clean Architecture', fit: { es: 'Reglas de negocio reales, dominio que debe aislarse de UI/datos, vida larga.', en: 'Real business rules, a domain that must be isolated from UI/data, long life.' }, tradeoff: { es: 'Más capas y mapeo; compensa con dominio real y cambios frecuentes.', en: 'More layers and mapping; pays off with a real domain and frequent change.' }, folders: ['lib/core', 'lib/shared', 'lib/presentation', 'lib/domain', 'lib/data'] },
      { id: 'enterprise-modular', label: 'Flutter Enterprise Modular', fit: { es: 'Apps grandes, múltiples dominios, equipos y mantenimiento sostenido.', en: 'Large apps, multiple domains, teams and sustained maintenance.' }, tradeoff: { es: 'Mayor disciplina y decisiones al inicio; evita deuda en proyectos grandes.', en: 'More discipline and upfront decisions; avoids debt on large projects.' }, folders: ['lib/core', 'lib/shared', 'lib/features', 'lib/domain', 'lib/data'] }
    ]
  }
};

export function listStacks() {
  return Object.entries(STACKS).map(([id, s]) => ({ id, label: s.label }));
}

export function getStack(stackId) {
  const id = String(stackId).toLowerCase();
  return Object.hasOwn(STACKS, id) ? STACKS[id] : null;   // `constructor`, `__proto__`… no son stacks
}

const SIGNALS = [
  { id: 'dashboard', re: /dashboard|admin|administr|panel|backoffice|crm|erp/i },
  { id: 'auth', re: /auth|login|usuario|users?|roles?|permisos?|permission|jwt|oauth/i },
  { id: 'forms', re: /formulario|forms?|registro|crear|editar|validaci[oó]n/i },
  { id: 'api', re: /api|endpoint|backend|rest|graphql|servicio externo|microservicio/i },
  { id: 'enterprise', re: /enterprise|empresa|corporativo|equipo|m[oó]dulos?|microfrontend|microservicio|large/i },
  { id: 'domain', re: /regla de negocio|dominio|workflow|proceso|estado|aprobaci[oó]n|business rule|domain/i },
  { id: 'realtime', re: /tiempo real|realtime|websocket|notificaci[oó]n|chat|cola|queue/i }
];

export function slugifyProjectName(value) {
  return slugify(value) || 'chalc-app';
}

// Nombre de paquete Dart válido: minúsculas con guion_bajo y empieza por letra (Flutter rechaza guiones).
export function dartPackageName(value) {
  let s = slugifyProjectName(value).replace(/-/g, '_');
  if (!/^[a-z]/.test(s)) s = `app_${s}`;
  return s || 'flutter_app';
}

// Análisis NEUTRAL respecto al idioma: devuelve typeKey y códigos de complejidad; el display los localiza.
export function analyzeProjectProposal(text) {
  const source = String(text || '').trim();
  const signals = SIGNALS.filter((item) => item.re.test(source)).map((item) => item.id);
  const complexity = signals.includes('enterprise') || signals.includes('domain')
    ? 'alta'
    : signals.filter((id) => ['auth', 'forms', 'api', 'dashboard'].includes(id)).length >= 3 ? 'media' : 'baja';
  const typeKey = signals.includes('dashboard') ? 'dashboard' : signals.includes('api') ? 'api' : 'app';
  return { typeKey, complexity, signals, missing: [...(!signals.includes('auth') ? ['auth'] : []), ...(!signals.includes('api') ? ['data'] : []), ...(!source ? ['description'] : [])] };
}

export function suggestArchitectures(stackId, analysis) {
  const stack = getStack(stackId);
  if (!stack) return [];
  const preferred = stack.pick(analysis || { complexity: 'baja', signals: [] });
  return stack.architectures.map((item) => ({ ...item, recommended: item.id === preferred }));
}

export function resolveArchitecture(stackId, id) {
  const stack = getStack(stackId);
  if (!stack) return null;
  return stack.architectures.find((item) => item.id === id)
    || stack.architectures.find((item) => item.id === stack.pick({ complexity: 'baja', signals: [] }))
    || stack.architectures[0];
}

// contentLang: idioma del contenido que se escribirá en el proyecto ('es' | 'en'); por defecto el de la interfaz.
export function buildArchitectureDecision({ stack, language, proposal = '', architectureId, clarifications = [], contentLang = lang } = {}) {
  const stackId = String(stack || language || 'angular').toLowerCase();
  const analysis = analyzeProjectProposal(proposal);
  const architecture = resolveArchitecture(stackId, architectureId);
  return {
    stack: stackId,
    stackLabel: getStack(stackId)?.label || stackId,
    analysis,
    architecture,
    clarifications: Array.isArray(clarifications) ? clarifications : [],
    contentLang,
    mandatoryPrinciples: mandatoryPrinciples(contentLang)
  };
}

export function scaffoldSteps(stackId, architectureId, projectName) {
  const stack = getStack(stackId);
  if (!stack) throw new Error(t('initUnknownStack', stackId));
  return stack.scaffold(architectureId).map((step) => ({
    label: archText(step.label),
    command: step.command,
    args: typeof step.args === 'function' ? step.args(projectName) : step.args,
    cwd: step.cwd || 'parent'
  }));
}

export function architectureFolders(stackId, architectureId) {
  return resolveArchitecture(stackId, architectureId)?.folders || [];
}

// Skills extra según la arquitectura: clean/hexagonal/enterprise suman interface-design; las simples no.
export function architectureSkills(stackId, architectureId) {
  return /clean|hexagonal|enterprise/.test(String(architectureId || '')) ? ['interface-design'] : [];
}

export function verifySteps(stackId) {
  return (getStack(stackId)?.verify || []).map((s) => ({ label: archText(s.label), command: s.command, args: s.args }));
}

const DOC = {
  es: { title: 'Decisión arquitectónica inicial', stack: 'Stack', principlesH: 'Principios obligatorios (siempre)', readingH: 'Lectura de la propuesta', typeL: 'Tipo detectado', cxL: 'Complejidad estimada', signalsL: 'Señales', noSignals: 'sin señales fuertes', pendingL: 'Pendiente por confirmar', nothing: 'nada crítico', archH: 'Arquitectura seleccionada', fitL: 'Encaja cuando', tradeoffL: 'Tradeoff', foldersL: 'Carpetas base', clarifH: 'Preguntas resueltas con el usuario', govH: 'Regla de gobierno', gov: 'Chalc sugiere y prepara, pero no es autoridad. La arquitectura seleccionada es una decisión del usuario: revisa tradeoffs, ajusta cuando aprendas más del dominio y cambia esta decisión si el contexto real lo exige.', types: { dashboard: 'dashboard administrativo', api: 'aplicación/servicio con API', app: 'aplicación' }, cx: { alta: 'alta', media: 'media', baja: 'baja' } },
  en: { title: 'Initial architecture decision', stack: 'Stack', principlesH: 'Mandatory principles (always)', readingH: 'Proposal reading', typeL: 'Detected type', cxL: 'Estimated complexity', signalsL: 'Signals', noSignals: 'no strong signals', pendingL: 'To confirm', nothing: 'nothing critical', archH: 'Selected architecture', fitL: 'Fits when', tradeoffL: 'Tradeoff', foldersL: 'Base folders', clarifH: 'Questions resolved with the user', govH: 'Governance rule', gov: "Chalc suggests and prepares, but it is not an authority. The selected architecture is the user's decision: review tradeoffs, adjust as you learn more about the domain, and change this decision if the real context demands it.", types: { dashboard: 'admin dashboard', api: 'API-backed app/service', app: 'application' }, cx: { alta: 'high', media: 'medium', baja: 'low' } }
};

export function localizeType(typeKey, code = lang) { return (DOC[code] || DOC.es).types[typeKey] || typeKey; }
export function localizeComplexity(cx, code = lang) { return (DOC[code] || DOC.es).cx[cx] || cx; }

// Cómo se leyó la propuesta: tipo, complejidad, señales y lo que falta por confirmar.
function readingSection(d, analysis, code) {
  return [
    `## ${d.readingH}`,
    '',
    `- ${d.typeL}: ${localizeType(analysis.typeKey, code)}`,
    `- ${d.cxL}: ${localizeComplexity(analysis.complexity, code)}`,
    `- ${d.signalsL}: ${analysis.signals.length ? analysis.signals.join(', ') : d.noSignals}`,
    `- ${d.pendingL}: ${analysis.missing.length ? analysis.missing.join(', ') : d.nothing}`,
    ''
  ];
}

export function renderArchitectureDecisionMarkdown(decision) {
  const code = decision.contentLang || lang;
  const d = DOC[code] || DOC.es;
  const a = decision.architecture;
  const flow = architectureFlow(a.folders, code);
  const mapH = code === 'en' ? 'Folder map (what goes where)' : 'Mapa de carpetas (qué va en cada una)';
  return [
    `# ${d.title}`,
    '',
    `> ${d.stack}: ${decision.stackLabel}`,
    '',
    `## ${d.principlesH}`,
    '',
    ...decision.mandatoryPrinciples.map((item) => `- ${item}`),
    '',
    ...readingSection(d, decision.analysis, code),
    `## ${d.archH}`,
    '',
    `- ${archText(a.label, code)}`,
    `- ${d.fitL}: ${archText(a.fit, code)}`,
    `- ${d.tradeoffL}: ${archText(a.tradeoff, code)}`,
    '',
    `## ${mapH}`,
    '',
    ...renderFolderMap(decision.stack, a.folders, code),
    `## ${flow.depH}`,
    '',
    flow.dep,
    '',
    `## ${flow.addH}`,
    '',
    ...flow.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    ...(decision.clarifications?.length ? [`## ${d.clarifH}`, '', ...decision.clarifications.map((q) => `- ${aiLine(q.q, MAX_CLARIFICATION_CHARS)}\n  → ${aiLine(q.a, MAX_ANSWER_CHARS)}`), ''] : []),
    `## ${d.govH}`,
    '',
    d.gov,
    ''
  ].join('\n');
}
