# ⚙️ Chalc

> **Español** · [English](README.md)

Chalc es una CLI local para **crear proyectos nuevos** (`chalc init`) y **equipar proyectos existentes** con la configuración de asistentes de desarrollo: skills, servidores MCP, reglas y métodos de trabajo.

El flujo de equipado (`chalc`) no llama a modelos de IA: lee señales del proyecto (`package.json`, archivos raíz, globs), aplica reglas del catálogo y escribe los archivos que necesita el target elegido (Claude Code, Codex CLI, Antigravity, Cursor o GitHub Copilot).

La IA es **opcional**. Estos comandos usan el proveedor que configures.
- **`chalc init`** — la IA *sugiere* una arquitectura calibrada a tu propuesta (aliada, no oráculo; tú decides).
- **`chalc spec-ia`** — transforma una historia de usuario o documento en archivos SDD (`spec.md`, `plan.md`, `tasks.md`).
- **`chalc qa --agent`** — verifica cada requisito `R#` contra la app viva.

Chalc usa **CCR** (compresión reversible) para ahorrar tokens y muestra el consumo de sus llamadas al proveedor (OpenRouter, Anthropic, OpenAI, Gemini u Ollama). Las evals del proyecto usan el asistente que elegiste al equiparlo, con sus propias credenciales, u otro instalado que elijas; tu proveedor puede redactar y calificar. Solo se lanza al aprobar una corrida y el coste puede ser desconocido.

## Idea en una frase

> Chalc no analiza el código con IA: detecta señales simples del proyecto y aplica reglas explícitas del catálogo.

## Por qué existe

La idea nació de una necesidad práctica: hoy muchas configuraciones de asistentes se resuelven dentro de un CLI o una sesión con tokens, y cada proyecto termina dependiendo de lo que se configure o recuerde en ese momento.

Chalc busca separar esas dos cosas. La IA puede ayudar cuando hace falta, pero las herramientas, reglas, skills, MCP y métodos de trabajo deberían poder viajar con los proyectos de forma explícita y repetible. En vez de configurar todo a mano una y otra vez, Chalc permite mantener un catálogo propio y aplicar esa “herencia” a cada proyecto según su stack.

Así, un proyecto Angular puede recibir sus skills de Angular, un NestJS sus reglas de backend, todos pueden heredar reglas globales como mutation testing, y cada asistente recibe la configuración en su propio formato. La intención no es reemplazar al asistente, sino preparar bien el terreno para que trabaje con el contexto correcto.

## Comandos (referencia rápida)

| Comando | Qué hace | ¿IA? |
|---|---|---|
| `chalc lang [es\|en]` | Fija el idioma de Chalc una sola vez (se guarda en `~/.chalc/config.json`) | no |
| `chalc init` | Crea un proyecto nuevo desde cero con arquitectura elegida por el usuario y lo equipa | opt-in (sugiere arq.; `--no-ai` la desactiva) |
| `chalc` | Detecta el stack y equipa skills/MCP/método (interactivo) | no |
| `chalc inspect` | Explica qué detecta y por qué, sin escribir | no |
| `chalc verify [ruta]` | Verifica un proyecto: completitud (carpetas/README, architecture.md, specs/) + **fronteras de arquitectura** (capas) | no |
| `node .chalc/gate.mjs` | **Portón de calidad** de un repo equipado: tests + mutación + comprobaciones estáticas; evidencia en `.chalc/gate.md`. No es un comando de chalc — corre en el repo, con o sin chalc | no |
| `node .chalc/memory.mjs` | **Memoria del proyecto**: busca lo aprendido (`search`, `get`, `concepts`) y lo captura al cerrar cada tarea (`capture`). No es un comando de chalc — corre en el repo | no |
| `node .chalc/live.mjs` | Inicia el **tablero en vivo** en `127.0.0.1` e imprime su URL. Consulta las tareas, el portón, los roles, los tokens y el tiempo por tarea, y gestiona las evals del proyecto. | solo en corridas de evals aprobadas |
| `node .chalc/team.mjs` | **Estado de equipo** de un repo equipado: registra lo que hace cada rol y muestra en qué va cada spec (`status`, `report --feature`, `block --spec`). No es un comando de chalc — corre en el repo | no |
| `node .chalc/design.mjs` | **Contrato de diseño** de un repo equipado: mide una interfaz en el navegador del sistema (`measure <url…>`), evalúa medidas contra el contrato (`check`) y deja la galería de capturas. No es un comando de chalc — corre en el repo | no |
| `node .chalc/probe.mjs` | **Sondas de API, CLI e interfaz** de una spec (`run --spec <carpeta>`): peticiones, comandos y flujos en el navegador contra lo que está levantado, con lo que se espera. No es un comando de chalc — corre en el repo | no |
| `node .chalc/evals.mjs` | **Evals activos**: casos con trampa que se preparan y se puntúan sin juez (`list`, `prepare`, `score`, `compare`). No es un comando de chalc — corre en el repo | no |
| `/chalc-evals` o `node .chalc/evals.mjs inventory` | Crea y revisa evals, diagnostica fallos y prueba mejoras en `chalc-live`. | solo en pasos de IA aprobados |
| `node .chalc/next.mjs` | **Advisor de flujo** de un repo equipado: dice cuál es la ÚNICA acción siguiente del ciclo de tarea, leyendo el estado real del repo. Solo lectura. No es un comando de chalc — corre en el repo, con o sin chalc | no |
| `chalc doctor` | Valida el catálogo (rules, skills, MCP, métodos, targets) | no |
| `chalc configure` | Administra el catálogo (rules/skills/MCP) por menú | no |
| `chalc install <fuente>` | Instala un skill al catálogo y lo cablea a una regla | no |
| `chalc spec` | Crea `specs/NNN-feature` desde las plantillas; con una fuente (`--azure`, `--jira`, `--url`, `--doc`) copia la HU tal cual en `hu.md` | no |
| `chalc config-ia` | Configura la IA por paquetes: base (proveedor + key), `cli` (equipo líder/desarrollador/revisor), `debate` (los dos que discuten tu idea), `spec`, `qa`, `repair` | sí (setup) |
| `chalc ai-doctor` | Muestra proveedor, perfil y modelos resueltos por tarea | no |
| `chalc eval-ia` | Ejecuta evals locales de prompts/parsers sin llamar al proveedor | no |
| `chalc spec-ia` | HU (Azure DevOps/Jira/Drive/Word/pegar) → spec/plan/tasks | sí |
| `chalc feature` | Orquestador full-stack: UNA HU → contrato de API + spec del back + spec del front + spec del móvil opcional (mismo `NNN` en todos los repos). Con `--worktree`: varias HUs en paralelo, un workspace aislado por HU | sí |
| `chalc dashboard [carpeta]` | Dashboard local solo-lectura de los workspaces del modo worktree: progreso de tareas + estado git por lado, auto-refresco | no |
| `chalc debate "<idea>"` | Dos modelos distintos discuten tu idea con posturas opuestas (el acuerdo hay que justificarlo) y dejan un informe descargable en `.chalc/debate/` | sí |
| `chalc-cli` | Shell interactiva del agente sobre tu proyecto equipado (tools con aprobación, skills y MCP) | sí |
| `chalc qa <ruta>` | Lista specs y valida el preflight QA (Docker + documentación) | no |
| `chalc qa <ruta> --spec 004-login --plan` | Genera el plan QA trazable a los requisitos de una spec | no |
| `chalc qa <ruta> --spec 004-login --env qa:up --plan` | Registra en el plan el entorno de arranque elegido (sin ejecutarlo aún) | no |
| `chalc qa <ruta> --spec 004-login --env serve --url http://localhost:3000 --up` | Levanta el entorno, espera a que la URL responda y luego lo baja | no |
| `chalc qa <ruta> --spec 004-login --env serve --url http://localhost:3000 --agent` | Levanta la app, corre el agente QA (verifica cada R# contra la app viva), escribe `qa/results.md` y baja | sí |
| `chalc qa <ruta> ... --agent --repair-plan` | Además genera `qa/repair-plan.md` desde FAIL/BLOCKED | sí |
| `chalc deliver <ruta> --spec 004-login --env serve --allow-exec` | Flujo QA → repair-plan → verify → rerun; si hay FAIL/BLOCKED se detiene para reparar y continuar con `--rerun` | sí |
| `chalc qa <ruta> ... --agent --surface web\|api` | Fuerza la superficie (navegador vs HTTP) si la autodetección no acierta | sí |
| `chalc tokens <ruta> [--json]` | Muestra el gasto de IA acumulado del proyecto (tokens + USD estimado) por comando, tarea/rol y modelo | no |
| `chalc update [id…] [--check]` | Sincroniza las skills instaladas con su fuente (git/skills.sh/local) y regenera `skills-lock.json`; `--check` solo reporta | no |

Todos los comandos tienen su equivalente `npm run <comando>` (ej. `npm run spec-ia` o `npm run debate`) por si no
haces `npm link`. El único renombrado es `chalc install`, que es `npm run install-skill` (npm reserva `install`
como script de ciclo de vida). Recuerda el `--` antes de los argumentos: `npm run debate -- "tu idea"`.
Todo el CLI es **bilingüe (es/en)**. Por defecto sigue el idioma del sistema operativo, pero puedes
fijarlo una sola vez con **`chalc lang es`** o **`chalc lang en`** (queda guardado y se aplica a todos
tus proyectos, sin tener que tocar variables de entorno cada vez).

## Cómo se usa (la idea: descargar, un comando, interactivo)

**Una sola vez** — dentro de la carpeta `chalc/`, instala el comando global:
```bash
npm link        # crea el comando `chalc` en todo tu sistema
chalc lang es   # (opcional) fija el idioma del CLI; queda guardado para siempre
```

**Crear un proyecto nuevo desde cero:**
```bash
chalc init angular
```

**Equipar un proyecto existente:**
```bash
cd mi-proyecto
chalc             # detecta el lenguaje/stack y te pregunta qué montar (interactivo)
```

Eso es todo. `chalc` te guía: elige asistente (Claude…), confirma el stack, activa métodos (SDD…) y aplica.

### Sin instalar nada (desde la carpeta chalc)
```bash
npm start                          # equipa la carpeta actual
npm start -- /ruta/al/proyecto     # equipa otro proyecto
npm run inspect -- /ruta/al/proyecto
npm run doctor
npm run configure
npm run init-project -- angular mi-app --description "dashboard administrativo con roles y permisos"
npm run spec
```

### Banderas (para automatizar / sin preguntas)
```bash
chalc inspect               # explica qué detecta y por qué, sin escribir
chalc init angular          # crea un proyecto Angular desde cero
chalc doctor                # valida reglas, catálogo, MCP, métodos y targets
chalc ai-doctor             # valida la configuración IA local sin gastar tokens
chalc eval-ia               # evals locales de contratos IA/prompt sin red
chalc configure             # crea rules y conecta skills/MCP de forma guiada
chalc spec                  # crea una plantilla vacía specs/NNN-feature
chalc --yes                 # usa los valores por defecto, sin preguntar
chalc --method sdd          # activa el método SDD sin preguntar
chalc --dry-run             # muestra el plan sin escribir nada
chalc --target claude       # elige el asistente destino
chalc init react --mutation # instala la herramienta de mutación al crear (--no-mutation la omite)
chalc init react --git      # crea el repo git y activa los hooks (--no-git no lo hace)
chalc init react --no-audit # omite el resumen de avisos de seguridad de las dependencias
chalc install <fuente> --allow-exec  # permite Git/npx si confías en la fuente
chalc install <fuente> --force       # reemplaza un skill existente sin preguntar
```

### Crear desde cero (`chalc init`)

`chalc init` es el flujo para quitar el dolor de empezar proyectos. Chalc lee una propuesta
por texto o archivo (`--doc` soporta Word/PDF/Excel/Markdown/TXT vía `docread`), sugiere arquitecturas,
explica tradeoffs y deja que el usuario seleccione. La regla es: **Chalc sugiere, el usuario decide**.
La IA nunca es autoridad: si propone algo fuera del catálogo, Chalc lo descarta y cae a una recomendación
determinística.

Implementación mínima, Clean Code, SOLID y arquitectura modular son **principios obligatorios** en todos los proyectos.
Lo que el usuario elige es la arquitectura concreta. Soporta **Angular, NestJS, React, Fastify, .NET y Flutter**,
orquestando el scaffolder **oficial** de cada uno (`ng new`, `nest new`, `create-vite`, `fastify generate`,
`dotnet new`, `flutter create`). Si el scaffolder no deja
`.gitignore` (`nest new` y `dotnet new` no lo hacen con `--skip-git`), Chalc escribe uno por stack —sin
secretos, sin dependencias ni salidas de mutación— para que el primer commit no se lleve `node_modules`:

```bash
chalc init                         # interactivo: elige stack, describe la idea, elige arquitectura
chalc init angular
chalc init angular mi-admin --description "dashboard administrativo con usuarios, roles, permisos y API"
chalc init angular mi-admin --doc propuesta.docx --architecture modular-clean-architecture --target claude
chalc init nestjs mi-api --description "API de tickets con autenticación y colas"
chalc init react mi-web --description "panel de pedidos con filtros y gráficas"
chalc init fastify mi-api --architecture clean-hexagonal --verify
chalc init dotnet mi-svc --architecture clean-architecture --verify   # --verify compila al final
```

#### Paso a paso (flujo interactivo)
1. **Stack** — eliges Angular / NestJS / React / Fastify / .NET / Flutter.
2. **Nombre y carpeta** — dónde se crea el proyecto (`--dir` para fijarla sin preguntar).
3. **Propuesta** — describes la idea por texto o adjuntas un documento (`--doc` lee Word/Excel/PDF/Markdown/TXT;
   solo el `.doc` antiguo y los PDF escaneados necesitan herramientas del sistema — ver la nota en `spec-ia`).
4. **La IA sugiere la arquitectura** (calibrada a tu propuesta) y, si tiene dudas que cambian la decisión,
   **te las pregunta**. Tú eliges la arquitectura final de la lista. Con `--no-ai` usas solo el análisis determinista.
   Lo que dice la IA se muestra como texto plano en una línea (sin secuencias de control de terminal; máximo 2 preguntas de 300 caracteres).
   Un `--architecture` que no es del stack termina con un error que lista las válidas, antes de crear nada.
5. **Resumen y confirmación** — Chalc te muestra qué va a hacer (incluida la versión del CLI elegida) antes de crear.
6. Crea el proyecto con el scaffolder oficial, lo re-moldea a la arquitectura y lo **equipa**.

Arquitecturas disponibles (la IA recomienda la más liviana que encaje; tú decides):

| Stack | Scaffolder oficial | Arquitecturas |
|---|---|---|
| **Angular** | `ng new` | `modular-feature-first` (MVPs/dashboards) · `modular-clean-architecture` (dominio/larga vida) · `enterprise-modular` (equipos grandes) |
| **NestJS** | `nest new` | `modular-feature` · `clean-hexagonal` · `enterprise-microservices` |
| **React** | `create-vite` (plantilla `react-ts`) | `feature-first` · `clean-architecture` · `enterprise-modular` |
| **Fastify** | `fastify generate --lang=ts` (fastify-cli) | `modular-plugins` · `clean-hexagonal` · `enterprise-modular` |
| **.NET** | `dotnet new` | `webapi-simple` · `clean-architecture` (solución + capas Domain/Application/Infrastructure/Api) |
| **Flutter** | `flutter create` | `feature-first` · `clean-architecture` (capas `presentation/domain/data`) · `enterprise-modular` |

#### Qué hace especial a `chalc init`
- **Se acomoda a tu máquina:** usa la versión de la herramienta que **ya tienes instalada**. En Angular/NestJS/React/Fastify
  elige una versión **exacta** del CLI **compatible con tu Node** (ej.: Node 22.20 → `@angular/cli@20`, no el 22 que aborta);
  en **Flutter** y **.NET** usa directamente el **SDK instalado** (`flutter create` / `dotnet new`), y muestra
  esa versión en el resumen. No te obliga a actualizar nada.
- **Cada carpeta nace documentada:** en vez de un `.gitkeep` vacío, cada carpeta trae un `README.md` que
  explica —según la arquitectura— qué va ahí, buenas prácticas y qué skills aplicar. Así tu IA tiene contexto local.
- **`docs/architecture.md` detallado:** mapa de carpetas, reglas de dependencia y cómo agregar un feature.
- **El asistente lo lee primero:** `CLAUDE.md` (y equivalentes) abre con un bloque de **Principios obligatorios
  (siempre)** y una referencia a `docs/architecture.md` para que la IA respete la arquitectura antes de crear archivos.
- **Verificación automática al final** (sin tokens): comprueba que esté todo (carpetas con README, `docs/architecture.md`, `specs/`, manifiesto, archivo del asistente) y las **fronteras de arquitectura**, y cierra con un **✓ Proyecto creado correctamente**. Lo mismo se corre luego con `chalc verify` en cualquier proyecto.
- **`--verify`** corre el build/análisis (`npm run build` —`npm run build:ts` en Fastify— / `dotnet build` / `flutter analyze`) para confirmar que el proyecto compila al nacer.
- **React nace con pruebas:** `create-vite` no trae runner, así que `chalc init react` añade Vitest + Testing Library
  (versiones exactas), el script `test`, `vitest.config.ts` (extiende la config de Vite) y un primer test que pasa.
  Fastify ya trae el suyo (`node:test` + `c8`). Los `README.md` que deja el scaffolder (los de `src/plugins` y
  `src/routes` en Fastify) se respetan: chalc solo reescribe los que generó él.
- **La mutación nace lista:** al crear te ofrece instalar la herramienta de mutation testing del stack (sin
  terminal, con `--mutation`) y deja su configuración con el runner detectado y el reporte donde el portón lo
  lee. Si la instalación falla, avisa con el comando y sigue: el proyecto se crea igual.
- **Repo git con los hooks activos:** al crear te ofrece correr `git init` y activar los hooks de chalc (sin
  terminal, con `--git`; `--no-git` lo omite). No hace commits ni configura el usuario, no crea un repo dentro de
  otro y, si git falla o no lo decides, te dice el comando para hacerlo después.
- **Auditoría de lo instalado:** con `package.json`, corre `npm audit --json` (o el de pnpm) y resume en una línea
  los avisos por severidad; con yarn o bun te da el comando. Es informativa: sin red avisa y sigue, y nunca
  cambia el código de salida. `--no-audit` la omite.
- **Bilingüe (es/en)** según `chalc lang` o el idioma del sistema.

Al crear, Chalc genera el proyecto base del scaffolder oficial, las carpetas de la arquitectura con su
`README.md`, `docs/architecture.md`, `specs/` (método SDD), las skills globales (`minimal-implementation`,
`clean-code`, `solid-principles`, `modular-architecture`, `mutation-testing`, `secure-coding` y las de seguridad OWASP
`security-and-hardening`, `security-review`, `code-security`, `security-threat-model`, la de diseño `hallmark` y `modern-web-guidance` de Google Chrome), las skills del stack, los MCP y el target
IA elegido (`CLAUDE.md` para Claude Code; `AGENTS.md` para Codex, Antigravity, Cursor y Copilot).

#### Extensible a cualquier framework

`chalc init` no está casado con Angular/NestJS/React/Fastify/.NET/Flutter: cada stack es **una entrada declarativa** en
el registro de stacks (`lib/init.mjs`). Sumar Vue, Django, Spring, Go, Rails… es definir su scaffolder
oficial, sus arquitecturas y sus carpetas — **el motor no se toca**.

El flujo es el mismo para todos los stacks:

```
chalc init <stack>
     │
     ├─ 1) scaffolder OFICIAL  (usa la versión instalada en tu máquina)  ──►  proyecto base
     │        ng new · nest new · dotnet new · flutter create · …
     │
     ├─ 2) reshape a la arquitectura elegida  ──►  carpetas + README por carpeta + docs/architecture.md
     │
     └─ 3) equip (rules/<stack>.json + regla global)  ──►  skills + MCP + método SDD (specs/) + archivo del asistente
```

Para dejar equipado el nuevo stack: crea sus skills en `catalog/skills/`, (opcional) su MCP en
`catalog/mcp/`, y cabléalos en `rules/<stack>.json`. Cada carpeta de la arquitectura se documenta sola
vía `lib/init-folders.mjs` (si usas un rol de carpeta nuevo, agrega ahí su guía). Versionado de la
herramienta: si es un CLI de npm, añade su tabla Node→versión en `lib/init-cli.mjs` como en Angular/NestJS/React/Fastify; si es un SDK local
(como Flutter/.NET), simplemente usa el instalado.

### Entender antes de aplicar
```bash
chalc inspect /ruta/al/proyecto
```

`inspect` es interactivo por defecto y no escribe archivos: te pregunta qué detalle quieres ver,
lista las reglas que aplican, las señales que las activaron (`package.json`, archivos raíz o globs
como `*.csproj`) y el plan base que `chalc --yes` montaría. En entornos no interactivos imprime el
diagnóstico completo. Usa el mismo criterio que el equipamiento: una regla que otra ya incluye (p. ej. `react` dentro
de `react-native`) aparece como *incluida en …* y no se anuncia como aplicada.

### Agente QA: probar la app de verdad (`chalc qa --agent`)
Con `--agent`, chalc **levanta tu app, la prueba como una persona y reporta** cada requisito `R#`:

1. **Levanta el entorno** sin forzar puerto y **lee la URL que el dev server anuncia** (`ng serve` → `:4201`,
   Vite → `:5173`…), respetando la config de la app (forzar puerto rompe Module Federation). `--url` la fija.
2. **Detecta la superficie** (web vs API) por stack; `--surface web|api` la fuerza.
3. **Si la app exige autenticación, consigue la sesión por ti** (no falla en silencio) — ver "Login QA" abajo.
4. **Explora y verifica con un agente IA** (provider-agnóstico): el veredicto se ancla en hechos observados
   (status HTTP, texto/elemento visible), nunca en suposiciones — un requisito sin evidencia queda `BLOCKED`,
   nunca un `PASS` inventado. El presupuesto de pasos escala con los `R#` (`--max-steps` lo ajusta).
5. **Escribe `qa/results.md`** (veredicto + evidencia por `R#`) y un **spec Playwright ejecutable**
   (`qa/e2e/<spec>.agent.spec.mjs`, un test por `R#`); si tienes `@playwright/test`, lo **corre con `npx playwright test`**.
6. **Baja el entorno** al terminar (siempre).

```bash
chalc qa . --spec 004-login --env start --agent           # interactivo: pregunta superficie/auth si hace falta
chalc qa . --spec 004-login --env start --agent --url http://localhost:3000 --surface web --max-steps 24 --allow-exec
chalc qa . --spec 004-login --env start --agent --repair-plan --allow-exec
chalc qa . --spec 004-login --repair-plan                 # genera repair-plan desde qa/results.md existente
```

### Login QA: chalc consigue el token por ti (no pegues JWTs)
Para probar endpoints protegidos el agente necesita una sesión. Pegar un JWT crudo es incómodo (expira, es enorme),
así que chalc puede **hacer el login por ti**: declara una vez el contrato de login de tu app y chalc te pregunta
*con qué usuario* y acuña el token.

Orden de resolución de la sesión para `--agent`:
1. **Token directo** (CI o token externo): `--auth-token <jwt>` o `CHALC_QA_TOKEN` — se usa tal cual, gana sobre todo.
2. **Login por credenciales**: si el proyecto declara un contrato `qa.login`, chalc pide las credenciales
   (interactivo) — o las lee de `--auth-<campo>` / `CHALC_QA_<CAMPO>` (no interactivo) — levanta la app,
   llama al endpoint de login, extrae el token y lo inyecta. En interactivo muestra y confirma el destino antes
   de pedir secretos; en no interactivo exige `--allow-login`. Por defecto el endpoint debe ser del mismo origen
   de la app o loopback (`--allow-external-login` es una excepción explícita, solo HTTPS). Las credenciales nunca se imprimen ni se guardan.
3. **Clásico**: detecta guards/MSAL/interceptor Bearer y te pregunta cómo inyectar la sesión (storage o header).

Declara el contrato en `.chalc.json` (`qa.login`) — o por spec en `specs/<id>/qa/inputs.json` (`login`, con precedencia):

```jsonc
// .chalc.json — ejemplo para un endpoint de login de dev que acuña el token desde un userType
"qa": { "login": {
  "url": "http://localhost:5002/api/auth/generate-token",
  "method": "POST",
  "query":     { "userType": "${userType}" },   // ${campo} se rellena con las credenciales recolectadas
  "tokenPath": "datos.token",                    // ruta con puntos al token en la respuesta JSON
  "fields":    [{ "name": "userType", "label": "Tipo de usuario", "default": "admin" }]
} }
// login clásico en su lugar: "body": { "email": "${email}", "password": "${password}" }, "tokenPath": "token",
//                           "fields": [{ "name": "email" }, { "name": "password", "secret": true }]
```

```bash
chalc qa . --spec 012 --env dotnet --agent --allow-exec            # interactivo: pregunta "Tipo de usuario [admin]"
CHALC_QA_USERTYPE=admin chalc qa . --spec 012 --agent --allow-exec --allow-login  # no interactivo (CI)
```

Un login fallido (credenciales malas, endpoint caído, `tokenPath` ausente) aborta el agente con un error claro y
baja el entorno igual — nunca corre el agente sin autenticar.

### Flujo deliver: QA → repair → verify → rerun
`chalc deliver` encadena el cierre de una entrega sin inventar reparaciones:

1. Corre `qa --agent --repair-plan`.
2. Si hay `FAIL`/`BLOCKED`, deja `qa/repair-plan.md` y se detiene para que apliques la reparación.
3. Continúa con `chalc deliver ... --rerun`: primero ejecuta `verify`; si pasa, reejecuta QA.

```bash
chalc deliver . --spec 004-login --env start --allow-exec
chalc deliver . --spec 004-login --env start --rerun --allow-exec
```

### Histórico de gasto de IA: `chalc tokens`
Cada llamada de IA (de `spec-ia`, `feature`, `qa`, `deliver`, `init` y la shell `chalc-cli`) queda registrada en el
`.chalc/tokens.jsonl` del proyecto — fecha, comando, tarea/rol, proveedor, modelo y tokens. `chalc tokens` agrega
ese histórico para que veas a dónde se va el dinero y midas el ahorro:

```bash
chalc tokens .           # total + desglose por comando, tarea/rol y modelo, con USD estimado
chalc tokens . --json    # el mismo agregado como JSON limpio (para scripts/CI)
```

- Los importes en USD son **estimaciones** con una tabla local de precios (por 1M de tokens); los modelos sin
  precio conocido se señalan como tales — nunca se inventan. Los proveedores locales (Ollama) cuentan como $0.
- Puedes fijar o pisar precios en `~/.chalc/config.json`:
  `"prices": { "<modelo>": { "input": USD_por_1M, "output": USD_por_1M } }`.
- El registro es best-effort y append-only: jamás rompe un comando, y el gasto se persiste incluso cuando un
  comando falla después de pagar tokens.

### Manejo de tokens en el agente QA (CCR, integrado)
El agente (`qa --agent`) trae **CCR (Compresión Reversible)** propia, inspirada en Headroom pero **sin
dependencias y provider-agnóstica** (funciona igual con Anthropic, OpenRouter, OpenAI, Gemini u Ollama):

- Las salidas voluminosas (respuestas HTTP, DOM, logs) se reemplazan en el prompt por una referencia
  compacta `[CCR ref=... chars=N preview="..."]`.
- El original queda en una caché local con TTL; si el modelo necesita el contenido completo, pide
  `{"type":"recall","ref":"..."}` y se le devuelve entero durante el siguiente turno; luego vuelve a diferirse.
  **Reversible mientras la referencia viva dentro de su TTL.**
- **El plan y los requisitos R# nunca se comprimen** (fidelidad). Solo se difieren las observaciones.
- Está activo por defecto; desactívalo con `--no-ccr`. El reporte `qa/results.md` muestra cuánto difirió.

Opcionalmente puedes **además** apuntar a un proxy externo (Headroom u otro OpenAI-compatible) vía
`CHALC_BASE_URL`, sin tocar código:
```bash
headroom proxy --port 8787
CHALC_BASE_URL=http://localhost:8787/v1 CHALC_PROVIDER=openai CHALC_API_KEY=$TU_KEY \
  chalc qa . --spec 004-login --env serve --url http://localhost:3000 --agent
```

### Revisar la salud del Chalc
```bash
chalc doctor
```

`doctor` es interactivo por defecto y valida que el catálogo esté consistente: reglas JSON,
referencias a skills/MCP, frontmatter básico de skills, ids seguros, `implies`, definición de
MCP, métodos y targets cargables. En modo no interactivo (`chalc doctor --yes`) sale con código
`1` si encuentra errores, útil para CI.

### Preparar una plantilla de spec
```bash
chalc spec
chalc spec --azure https://dev.azure.com/org/proyecto/_workitems/edit/42
chalc spec --doc historia.docx --name pagos
```

La ruta oficial es `specs/` en plural. `chalc spec` **no redacta la especificación** ni usa ningún
modelo: crea la carpeta y copia las plantillas. Cada feature vive en `specs/NNN-nombre/` con `hu.md`,
`spec.md`, `plan.md` y `tasks.md` (más archivos extra en modo `full`).

Con una fuente (`--azure`, `--jira`, `--url` o `--doc`) trae además la historia de usuario y la deja
**tal cual llegó** en `hu.md`, con su línea `Fuente:`; sin `--name`, la carpeta toma el título de la HU.
Las credenciales salen de tu entorno (`CHALC_PAT` para Azure DevOps, `CHALC_TOKEN` para Jira) y no se
imprimen ni se guardan. Si la fuente falla, no queda ninguna carpeta a medias. La spec la redacta
después una persona o un asistente: ver «Coherencia de la spec», más abajo.

## Cómo funciona

```
proyecto  ──►  detecta señales        ──►  aplica reglas      ──►  target proyecta
               (package.json, archivos)     (rules/*.json)          los archivos del asistente
```

1. **Detecta** el stack por señales reales ancladas a la raíz del proyecto (`package.json`, `angular.json`, `nest-cli.json`, globs raíz, etc.). En monorepos, ejecuta `chalc` dentro del paquete/app que quieras equipar.
2. **Resuelve** del `catalog/` las skills + MCP que la regla indica.
3. **Proyecta** con el `target` elegido a los archivos correctos.

## Estructura

```
chalc/
├── bin/chalc.mjs            el motor / CLI (Node puro, sin dependencias)
├── lib/                     módulos del motor
│   ├── cli/args.mjs         parser de banderas/argumentos testeable
│   ├── i18n.mjs             textos bilingües (es/en) + `chalc lang` (idioma persistente)
│   ├── ids.mjs              validación de ids seguros (kebab-case)
│   ├── detect.mjs           detección de stack/reglas desde señales raíz del proyecto
│   ├── net.mjs              fetch con timeout/límites y validación de URLs externas
│   ├── install.mjs          instalar/vendorizar skills (Git/skills.sh/local)
│   ├── targetkit.mjs        utilidades compartidas por los targets (principios, arquitectura, bloques)
│   ├── manifest.mjs         lee `.chalc.json`: idioma, métodos, arquitectura y skills que re-equipar respeta
│   ├── docread.mjs          extrae texto de Word/PDF/Excel/…
│   ├── ole2.mjs             contenedor OLE2/CFB (Office binario antiguo)
│   ├── xls.mjs              Excel .xls (BIFF8) → filas, RC4 incluido
│   ├── sources.mjs          trae la HU de Azure DevOps / Jira / Drive
│   ├── ── creación de proyectos (`chalc init`) ──
│   ├── init.mjs             registro de stacks: arquitecturas, scaffolder oficial, versión de CLI por Node
│   ├── init-folders.mjs     guías por carpeta (README.md) + mapa de carpetas para architecture.md
│   ├── init-scaffold.mjs    re-moldea el proyecto a la arquitectura + escribe docs/architecture.md
│   ├── init-gitignore.mjs   `.gitignore` por stack cuando el scaffolder no deja uno
│   ├── verify.mjs           verificación de completitud del proyecto (carpetas, docs, specs, manifiesto)
│   ├── verify-boundaries.mjs re-export del linter de fronteras del portón — `chalc verify`
│   ├── gatedetect.mjs      detecta la config del portón desde las señales reales del repo
│   ├── gateemit.mjs        emite el portón en `.chalc/` al equipar
│   ├── gatehandoff.mjs     el ciclo de cierre de tarea que va en cada hand-off
│   ├── initai.mjs           capa IA opcional que sugiere arquitectura (CCR + recall, clarifications)
│   ├── ── generación de specs (`chalc spec-ia`) ──
│   ├── ai.mjs               cliente multi-proveedor de IA (fetch) + config ~/.chalc (perfiles por tarea)
│   ├── tokenmeter.mjs       mide los tokens consumidos por la IA y los muestra al usuario
│   ├── ccr.mjs              compresión reversible (CCR) para ahorrar tokens, provider-agnóstica
│   ├── specgen.mjs          orquesta la generación del spec
│   ├── specvalidate.mjs     valida la salida (R#, trazabilidad, estructura mínima)
│   ├── aitrace.mjs          traza reproducible por spec (hashes, sin contenido crudo)
│   ├── aieval.mjs           evals locales de prompts/parsers sin llamar al proveedor
│   ├── ── agente QA (`chalc qa --agent`) ──
│   ├── qa.mjs               plan QA, entornos, reportes (results.md / repair-plan.md)
│   ├── qaagent.mjs          agente que verifica cada R# contra la app viva (provider-agnóstico)
│   └── prompts/             system prompts (estándar XML de HALLC)
│       ├── spec-gen.prompt.xml       generación de specs (harness de fidelidad)
│       ├── init-architect.prompt.xml sugerencia de arquitectura (aliada, no oráculo)
│       └── qa-agent.prompt.xml       verificación QA anclada en hechos
├── cli/                     shell interactiva y orquestador del equipo de agentes
│   ├── index.mjs            REPL, comandos slash, cola viva y coordinación líder/dev/revisor
│   ├── session.mjs          sesión, modelos por rol, contexto y ciclo de vida observable
│   ├── agents/
│   │   └── registry.mjs     registro de ejecuciones: estado, tarea, herramienta, tiempo y errores
│   ├── ui/
│   │   ├── screen.mjs       TUI con entrada fija, historial y escritura mientras trabaja
│   │   ├── render.mjs       presentación ANSI compartida
│   │   └── agents.mjs       panel/gráfico adaptativo del comando `/agents`
│   ├── engine/              loop plan→acción→observación, planner, reviewer y presupuesto
│   ├── tools/               filesystem y shell confinados, con aprobación
│   ├── mcp/                 clientes MCP stdio/HTTP y adaptación a tools
│   └── skills/loader.mjs    skills equipadas → contexto relevante del agente
├── catalog/
│   ├── skills/              las skills reales (autocontenidas, portátiles)
│   ├── mcp/                 definiciones de servidores MCP
│   ├── profiles/            perfiles de modelos por tarea (chalc-default.json: spec/qa/repair)
│   ├── methods/sdd/         el método SDD (constitución, plantillas es/en, reglas, gráfico)
│   ├── agents/              los roles de revisión: contrato + prompt (es/en) por carpeta; `_shared/` es el texto que reciben todos
│   ├── hooks/               los hooks opcionales (anotador, aviso de fin de turno, guardas), documentados — solo la guarda se instala, y solo con --guard
│   ├── gate/                el portón de calidad: código real que se copia a `.chalc/` al equipar
│   ├── next/                el advisor de flujo: decide la ÚNICA acción siguiente del ciclo de tarea
│   ├── live/                el tablero en vivo: página local con el estado y la actividad de cada agente
│   ├── team/                el estado de equipo: registro de eventos, status.json e informe por feature
│   ├── design/              el contrato de diseño: evaluador, sonda de navegador, medición y galería
│   ├── probe/               las sondas de API, CLI e interfaz de una spec
│   ├── evals/               los evals activos: casos con trampa y sus comprobaciones
│   ├── tools/               qué sabe chalc de cada stack: tests, mutación, reporte e instalación
│   └── mail/                el buzón entre lados de un workspace
├── rules/                   criterio: qué señal = qué stack = qué se instala (incl. global.json)
├── targets/
│   ├── claude.mjs           traductor a Claude Code
│   ├── codex.mjs            traductor a Codex CLI
│   ├── copilot.mjs          traductor a GitHub Copilot
│   ├── cursor.mjs           traductor a Cursor
│   └── antigravity.mjs      traductor a Antigravity
└── test/                    suite con `node --test` (parser, init, IA, QA, seguridad, doctor)
```

## Qué genera (target Claude)

| Concepto | Archivo en el proyecto |
|---|---|
| Skills | `.claude/skills/<id>/` (copia real) |
| MCP | `.mcp.json` (fusionado, no pisa lo existente) |
| Reglas/stack | `CLAUDE.md` (bloque gestionado entre `<!-- chalc:start -->` y `<!-- chalc:end -->`) |
| Manifiesto | `.chalc.json` (qué se instaló y cuándo, en qué idioma, con qué método y arquitectura: re-equipar sin flags lo respeta, y `--yes`, `spec-ia` y `feature` conservan además las skills ya equipadas que las reglas no aportan; para quitar una, edita el manifiesto o equipa en modo interactivo) |

## Extender Chalc

- **Nuevo stack / lenguaje** → crea `rules/<id>.json` con su `detect` (`anyDependency`/`anyFile`/`anyGlob` o las variantes `all*`), `skills`, `mcp`. Un stack específico puede `"implies": ["javascript", …]` para suprimir lenguajes genéricos en el display.
- **Nueva skill** → copia la carpeta a `catalog/skills/<id>/` y referénciala en una regla (o usa `chalc install` / `chalc configure`).
- **Skill universal** → agrégalo a `rules/global.json` (`always:true`) para que lo reciba todo proyecto (así está `mutation-testing`).
- **Nuevo MCP** → crea `catalog/mcp/<id>.json`.
- **Nuevo asistente** → crea `targets/<nombre>.mjs` con un `apply()` que escriba los archivos de esa herramienta. El catálogo y las reglas se reutilizan tal cual.
- **Nuevo método** → carpeta en `catalog/methods/<id>/` con `method.json` (label/description/explain/modes, todo `{es,en}`), reglas y scaffold por modo.
- **Nuevo idioma del CLI** → agrega la clave (`pt`, …) en `lib/i18n.mjs` y los archivos `*.pt.*` / `scaffold-*-pt` del método.

## Multilenguaje

Chalc detecta el **lenguaje/stack** por señales reales y se adapta:

| Grupo | Reglas incluidas | Estado |
|---|---|---|
| Web/TypeScript | JavaScript, TypeScript, Angular, NestJS, React, Next.js, Fastify, Vitest | Angular/NestJS/React/Fastify/Vitest con skills; Angular y Next.js con MCP; JS/TS detecta |
| Mobile | Flutter, Dart, React Native, Swift, Kotlin | Flutter con skills + MCP (`dart`); React Native con skills; Dart/Swift/Kotlin detecta |
| Backend/General | .NET, Go, Java, PHP, Ruby, Python, Rust, Elixir | detecta |
| Sistemas/IaC | C, C++, Shell, Terraform, Zig | detecta |
| Otros ecosistemas | Clojure, Erlang, Haskell, Julia, Lua, Perl, R, Scala | detecta |

### Skills y MCP del stack web

Elegidas por su fuente (el equipo del framework o su mantenedor principal) y por su uso en [skills.sh](https://skills.sh);
vendorizadas en `catalog/skills/` y fijadas en `skills-lock.json` (`chalc update` las mantiene al día).

| Se detecta | Skills | MCP | Fuente |
|---|---|---|---|
| Angular (`@angular/core`) | `angular-developer` + diseño | `angular-cli` | equipo de Angular |
| NestJS (`@nestjs/core`, `nest-cli.json`) | `nestjs`, `nestjs-feature`, `nestjs-auth`, `nestjs-data`, `nestjs-testing`, `nestjs-production` | `postgres` (opcional) | equipo de NestJS ([nestjs/agent-skills](https://github.com/nestjs/agent-skills)) |
| React web (`react-dom`) | `vercel-react-best-practices`, `vercel-composition-patterns` + diseño | — | Vercel |
| Next.js (`next`, `next.config.*`) | las de React | `next-devtools` (`next-devtools-mcp`, versión fijada) | Vercel |
| React Native / Expo | `vercel-react-native-skills` (sin las skills web, aunque haya `react-dom`) | — | Vercel |
| Fastify (`fastify`) | `fastify-best-practices`, `node` | `postgres` (opcional) | Matteo Collina (mantenedor de Fastify) |
| Vitest (`vitest`, `vitest.config.*`) | `vitest` | — | Anthony Fu (equipo de Vite/Vitest) |

React, NestJS y Fastify no tienen MCP oficial; los de la comunidad no se incluyen. Las skills de NestJS están escritas
para NestJS 12: `chalc init nestjs` usa `@nestjs/cli@12` cuando tu Node lo permite (`^22.22.3 || ^24.15.0 || >=26`,
lo que piden sus schematics) y pasa `--observe`, así `@nestjs/observe` queda igual con o sin terminal;
con un Node más viejo cae a `@nestjs/cli@11` o `@10`.

Agregar un lenguaje = crear `rules/<lang>.json` con su `detect`. Soporta:
- `anyDependency`, `anyFile`, `anyGlob`: basta con una señal.
- `allDependency`, `allFile`, `allGlob`: todas esas señales deben estar presentes.

## Configurar catálogo (rules, skills y MCP)

**Dónde se guarda lo que añades.** Con chalc instalado como paquete (`npm i -g`), las reglas, skills y
MCP que creas o instalas van a `~/.chalc/` (o a `CHALC_HOME`) y se **superponen** al catálogo del
paquete: con el mismo id, gana lo tuyo. Así no se escribe dentro del paquete (EACCES en instalaciones
globales) ni se pierde en el siguiente `npm update`. Si ejecutas chalc desde un checkout de git del
propio chalc, sigue escribiendo en `catalog/` y `rules/`, que es como se vendoriza una skill nueva.

La forma recomendada de mantener Chalc es interactiva:

```bash
npm run configure
# o, si hiciste npm link:
chalc configure
```

`configure` abre un menú para administrar el catálogo sin editar JSON a mano:

| Opción | Qué hace | Dónde escribe |
|---|---|---|
| Crear una rule nueva | Crea una regla de detección por archivos, globs o dependencias | `rules/<id>.json` |
| Instalar skill y agregarlo a una rule | Descarga/copia el skill al catálogo y luego pregunta a qué rule conectarlo | `catalog/skills/<id>/` + `rules/<id>.json` |
| Agregar skill existente a una rule | Busca un skill ya instalado y lo agrega a `skills` de la rule elegida | `rules/<id>.json` |
| Registrar MCP nuevo | Crea la definición del servidor MCP | `catalog/mcp/<id>.json` |
| Agregar MCP existente a una rule | Busca un MCP y lo agrega a `mcp` u `optionalMcp` de la rule elegida | `rules/<id>.json` |

El selector de rules incluye búsqueda por `id`, nombre o lenguaje. Por ejemplo puedes escribir
`angular`, `TypeScript`, `nest`, `python`, etc., y luego elegir la rule con flechas.

### Flujo típico: agregar una skill

```bash
npm run configure
```

1. Elige **Instalar skill y agregarlo a una rule**.
2. Pega la fuente: URL de GitHub, nombre de `skills.sh`, ruta local o el comando completo `npx skills add ...`.
3. Chalc copia/vendoriza el skill a `catalog/skills/<id>/`. Ese es el destino permanente.
4. Chalc pregunta si quieres conectarlo a una rule.
5. Buscas la rule destino y Chalc actualiza `rules/<id>.json`.

Si el skill ya existe, Chalc pregunta antes de reemplazarlo. En modo directo/no interactivo puedes usar:

```bash
chalc install <fuente> --stack angular
chalc install <fuente> --stack angular --allow-exec
chalc install <fuente> --stack angular --force
```

Las fuentes Git/GitHub y `skills.sh` requieren ejecutar herramientas externas (`git clone` o
`npx --yes skills add`). En modo interactivo Chalc pide confirmación antes de ejecutarlas. En modo
no interactivo debes pasar `--allow-exec` explícitamente si confías en la fuente. Las rutas locales
no necesitan ese permiso.

También puedes pegar comandos completos del nuevo CLI de skills:

```bash
chalc install "npx skills add https://github.com/angular/skills --skill angular-developer" --allow-exec
```

### Mantener las skills instaladas al día: `chalc update`
Cada skill instalada guarda un manifiesto (`catalog/skills/<id>/.chalc-skill.json`) con su fuente y un
hash del contenido. `chalc update` re-descarga cada fuente, compara hashes y reemplaza solo lo que de
verdad cambió — y regenera `skills-lock.json` como espejo fiel del catálogo:

```bash
chalc update --check                 # solo reporta: al día / desactualizada / error (no escribe nada)
chalc update                         # aplica actualizaciones (pregunta antes de git/npx; --allow-exec evita la pregunta)
chalc update angular-developer      # actualiza solo la(s) skill(s) indicadas
```

- Una fuente caída no aborta el resto: se reporta por skill y la corrida continúa.
- Las builtin del catálogo (sin fuente) se omiten y se cuentan como no-actualizables.
- Tras actualizar, re-corre `chalc apply` en tus proyectos para propagar el contenido nuevo.
- Antes de reemplazar una skill, `update` muestra sus archivos añadidos, quitados y modificados y pregunta
  **por skill**; sin terminal solo aplica con `--yes`, si no la skill queda omitida.
- Una fuente git se puede fijar a un commit con `<url>@<sha>`: chalc saca exactamente ese commit.
- Una skill de terceros cuyo frontmatter declara `allowed-tools` o `hooks` se avisa al instalar, al
  actualizar y en cada `apply`. Las credenciales dentro de la URL de una fuente se rechazan: usa un credential helper de git.

### Flujo típico: agregar un MCP

```bash
npm run configure
```

1. Elige **Registrar MCP nuevo**.
2. Define `id`, descripción, comando y argumentos.
3. Si requiere secretos, agrega la variable/env correspondiente.
4. Chalc escribe `catalog/mcp/<id>.json`.
5. Puedes conectarlo inmediatamente a una rule como obligatorio (`mcp`) u opcional (`optionalMcp`).

Ejemplo conceptual de MCP:

```json
{
  "id": "postgres",
  "description": "Servidor MCP de PostgreSQL",
  "requiresSecret": true,
  "server": {
    "command": "node",
    "args": ["${PROJECT}/.chalc/mcp/postgres/dist/index.js"],
    "env": {
      "DB_ENV_FILE": "${PROJECT}/.env.local"
    }
  }
}
```

Un MCP remoto usa `server.url` (solo https) en lugar de `command`; el doctor rechaza que un MCP tenga ambos:

```json
{
  "id": "typesafe-docs",
  "kind": "http",
  "description": "Documentación viva de TypeSafe vía MCP remoto",
  "requiresSecret": false,
  "server": { "type": "http", "url": "https://docs.typesafe.ai/mcp" }
}
```

Después de configurar, revisa la salud del catálogo:

```bash
npm run doctor -- --yes
```

## Instalar skills nuevos (lo que mantiene vivo el sistema)

Los skills de skills.sh (o de cualquier marketplace) caen en `~/.claude/skills`, **nunca** en el catálogo de Chalc.
Por eso Chalc los instala en un temporal, lo **copia al catálogo** (dereferenciando symlinks) y lo
**cablea a una regla** preguntándote a qué stack pertenece. Así las reglas se llenan con el uso.

```bash
chalc install <fuente> [--stack <id>] [--allow-exec]
```

`<fuente>` puede ser:
- **URL de Git/GitHub** — `https://github.com/owner/repo`, `.../tree/<rama>/<subcarpeta>`, o `*.git`.
- **skills.sh** — un nombre/URL; Chalc usa `npx skills add` por dentro y vendoriza el resultado.
- **Ruta local / carpeta** — copia directa al catálogo.

Por seguridad, Git/GitHub y `skills.sh` no se ejecutan automáticamente en modo no interactivo:
usa `--allow-exec` cuando la fuente sea confiable. En interactivo, Chalc pregunta antes de ejecutar.

Tras instalar, Chalc pregunta **a qué stack pertenece** (Angular, Nest, … o *Global* = todos los proyectos)
y escribe el skill en `rules/<stack>.json`. Desde ese momento, todo proyecto de ese stack lo recibe.
Si el skill ya existe, Chalc pregunta antes de reemplazarlo; en modo no interactivo debes usar `--force`.
Cada skill vendorized incluye `.chalc-skill.json` con fuente, fecha y hash del contenido.

> También puedes instalar **dentro del flujo interactivo** (`chalc`): te ofrece *"¿Instalar un skill nuevo?"*,
> lo cablea a una regla y lo equipa de una vez en el proyecto actual.

## Métodos de trabajo

Además de skills/MCP por stack, Chalc puede montar **métodos** (formas de trabajar), independientes del lenguaje.

### Spec-Driven Development (SDD)

La **especificación es la fuente de verdad**, no el código. Basado en GitHub Spec Kit + AWS Kiro.
Cinco fases en orden: **Constitución → Specify → Plan → Tasks → Implement**.

- **EARS**: los requisitos se escriben testeables — `WHEN <evento> THE SYSTEM SHALL <comportamiento>` — con id (`R1`, `R2`…).
- **Test-First (innegociable)**: ningún código antes de un test que **falle** (Red), aprobado. Luego el mínimo código (Green), refactor.
- **Mutation testing**: tras Green/refactor, los tests deben **matar mutantes** (score ≥ 80%). El **portón de calidad** de abajo es quien lo comprueba.
- **Trazabilidad**: cada tarea y cada test apunta a un requisito (`R#`).

Al elegirlo en el modo interactivo, Chalc **muestra un gráfico breve** explicando SDD antes de integrarlo, y pregunta el **tamaño del proyecto**:

| Modo | Para | Monta en `specs/` |
|---|---|---|
| `lite` | proyectos pequeños | `constitution.md` + `_template/{spec,plan,tasks}.md` |
| `full` | proyectos grandes | lo anterior + `research.md`, `data-model.md`, `contracts/`, `quickstart.md` |

El método se inyecta en el archivo del asistente (`CLAUDE.md`, etc.) como reglas, y deja `specs/` en el proyecto.
Sin interactivo: `chalc --method sdd:lite` o `chalc --method sdd:full` (o `--mode lite|full`).
La constitución, plantillas y reglas están en **es y en** (siguen el idioma del sistema).

### Coherencia de la spec: ni tests ni código sin HU, sin revisión y sin tu aprobación

Una spec que no dice lo mismo que la historia de usuario produce código correcto de la feature
equivocada. Por eso, antes de dejar pasar a tests o código, el **portón** y el **advisor** exigen tres
cosas de la carpeta activa (`.chalc/active-spec` o, si no existe, la `specs/NNN-*` de número más alto):

| Paso | Quién | Qué se comprueba |
|---|---|---|
| Coherencia mecánica | el portón (etapa `coherence`), sin IA | están `hu.md`, `spec.md`, `plan.md` y `tasks.md` de ESA carpeta (nunca los de una anterior); la HU tiene texto y `Fuente:`; cada fragmento `HU-n` aparece literal en la HU; cada requisito `R#` está en forma EARS y cita un `HU-n` que existe; cada `HU-n` lo cita algún requisito; el plan y las tareas solo citan requisitos reales; toda tarea cita un `R#` y todo requisito lo cubre una tarea; no queda ningún `[NEEDS CLARIFICATION]`; y, hasta que la apruebas, el plan contra el código real: cada ruta de «Código que se toca» existe en el repo, ninguna de «Código nuevo» existe todavía y ninguna sale del repo |
| Revisión | el rol `analista`, que no es quien la escribió | nada inventado, nada omitido, nada torcido respecto de la HU; el plan encaja con los archivos que lista en «Código que se toca»; su entrada en `.chalc/review.md` va atada a la **huella** de HU+spec+plan+tareas |
| Aprobación | **tú**, en tu terminal | `node .chalc/gate.mjs --approve-spec` pide teclear el nombre de la carpeta y sella esa huella en `.chalc/seals/<carpeta>.spec.json` |

```bash
node .chalc/gate.mjs --approve-spec
```

Mientras falte algo, el advisor responde `fix_specs` (con archivo y línea de cada problema),
`call_role analista` o `approve_spec`, y el portón no corre ni un test. Editar después la HU, la spec,
el plan o las tareas cambia la huella e invalida la revisión y la aprobación; marcar casillas de
`tasks.md` no.

La spec la redacta el rol **`especificador`**, que lee primero las reglas propias del proyecto
(`CLAUDE.md`, `AGENTS.md`), la constitución y las plantillas, y deja lo ambiguo como pregunta en vez
de inventarlo. Todo el recorrido se lanza con el comando **`/chalc-spec`** (en Codex, `$chalc-spec`),
que chalc deja en cada asistente: trae la HU con `chalc spec`, encarga la redacción y **para** al
llegar a tu aprobación.

**El plan se escribe contra el código real.** `plan.md` lleva una sección obligatoria «Código real» con
dos listas, una ruta por viñeta entre acentos graves:

```markdown
### Código que se toca
- `src/payments/coupon.service.ts`

### Código nuevo
- `src/payments/coupon-limit.ts`
```

Una ruta que no existe, una «nueva» que ya existe o una que sale del repo vuelve como `fix_specs` con
su archivo y línea. Una lista que de verdad queda vacía se escribe `- ninguno`. Para acotar la lectura
en un repo grande, el `especificador` parte de la memoria del proyecto y de una búsqueda por nombre
antes de abrir archivos; la HU sigue siendo la única fuente de requisitos, así que el código que la
contradice queda como `[NEEDS CLARIFICATION]`. Una spec que ya aprobaste no se vuelve a comprobar: la
implementación crea lo que era «nuevo».

**Límite honesto:** la aprobación se niega sin una terminal interactiva y, con la guarda activa, el
asistente la tiene denegada; pero quien tiene una shell puede simular una terminal o escribir el sello
a mano. Sube el listón y deja rastro en el diff; no es inviolable.

### Rojo sellado: los tests van antes, y no se aflojan después

«Escribe el test primero» era una frase. Ahora es un hecho con fecha. En cada tarea, el advisor responde
`red_task` hasta que sus tests estén escritos y **registrados en rojo**:

```bash
node .chalc/gate.mjs --red
node .chalc/gate.mjs --red --skip "solo cambia la documentación"
```

| Qué se comprueba | Cómo |
|---|---|
| Los tests existen y fallan antes del código | `--red` exige archivos de test cambiados, ningún archivo de producción cambiado y que el comando de tests falle; lo deja en `.chalc/tdd.jsonl` con la huella de cada test |
| Nadie afloja un test para que pase | la etapa `tdd` del portón falla si un test sellado cambió o desapareció; para cambiarlo de verdad, se le hace fallar otra vez y se vuelve a registrar |
| No hay código sin rojo | con código de producción cambiado y sin rojo de esa tarea (o con una exención `--skip`), el portón no aprueba |
| Los tests prueban algo | se reportan los tests saltados (`skip`), enfocados (`only`), con una aserción trivial (`expect(true).toBe(true)`) o sin ninguna aserción |
| Cada requisito de la tarea tiene test | la trazabilidad va en los dos sentidos: un test cita un requisito real, y ningún requisito de la tarea queda sin un test que lo cite |

Añadir tests después del rojo está permitido. Cada tarea lleva sus tests **y** su código: no hay una tarea
«de tests» y otra «de código».

**Límite honesto:** esto prueba que hubo un test que fallaba antes del código y que no se tocó después; no
que sea el test correcto, que lo juzga quien revisa (y la mutación, que mide si los tests detectan fallos).

### Portón de calidad: cerrar una tarea se verifica, no se promete

Equipar un repo también le deja un **portón de calidad**: `.chalc/gate.mjs`, código real sin
dependencias que corre con Node a secas, esté o no chalc instalado ahí.

Por qué existe: "corre mutation testing y llega a 80%" era una frase de las reglas que nadie
comprobaba. Un asistente podía reportar un score sin ejecutar nada. Ahora el score sale de **parsear
el archivo de reporte de la propia herramienta** — nunca de su stdout, nunca de un resumen escrito.

```
node .chalc/gate.mjs           # cierra una tarea: tests + compilación + mutación + comprobaciones estáticas
node .chalc/gate.mjs --fast    # omite la mutación (minutos), sí compila — NO cierra tarea
```

| Etapa | Qué comprueba | De dónde sale |
|---|---|---|
| tests | la suite del propio repo | `test.command` |
| compilación | que el código compila (`npm run build`, `tsc --noEmit`, `dotnet build`, `cargo check`…); si no compila, la mutación no corre | `build.command` |
| mutación | score ≥ umbral y mutantes supervivientes | el reporte nativo (Stryker, Stryker.NET, mutmut, PIT) |
| código | una cosa por archivo, largo de archivo/función, parámetros, anidamiento, `catch` vacío, salida de depuración, `any` | archivos cambiados |
| seguridad | secretos en el código, TLS desactivado, `http://`, SQL concatenado, `eval`, HTML sin escapar, MD5/SHA1 | líneas que escribió la tarea |
| fronteras | imports que cruzan capas o features | el mismo linter de `chalc verify` |
| trazabilidad | cada test cambiado cita un `R#` real | `specs/NNN-*/spec.md` |
| contrato | cada ruta del contrato existe en el código | `contracts/api.md` |

**Lo que no se puede comprobar se bloquea, nunca se aprueba.** Herramienta ausente, reporte que no
está o reporte más viejo que el código que cambiaste salen con código distinto de cero e imprimen el
comando de instalación exacto. Cada corrida escribe `.chalc/gate.md` con la fecha, la rama, cada
comando con su código de salida y su duración reales, el score, los supervivientes y los hallazgos —
evidencia que puedes leer tú mismo.

Un reporte sin mutantes también bloquea, salvo un caso: si la herramienta corrió, no generó **ni un
mutante** en la tarea y **ninguna línea cambiada es código** (solo imports, decoradores —también los de
varias líneas— o cierres), la mutación sale «no aplica: los cambios no tienen código mutable». Con una sola
línea de lógica, o sin saber qué archivos tocó la tarea, sigue bloqueando.

La compilación existe porque un runner de tests puede tolerar lo que el compilador no: en una prueba de punta a punta,
código que `tsc` rechazaba pasó tests, mutación y revisión. Un repo sin nada que compilar la ve como «no aplica»;
sin la herramienta instalada, bloquea con el comando para instalarla.

La configuración vive en **`.chalc/gate.json`** (umbrales, comandos, rutas de reporte). Re-equipar
regenera el código del portón y **conserva lo que hayas editado ahí**.

En un proyecto JS/TS los comandos salen con **tu gestor de paquetes**: el del campo `packageManager` de
`package.json` o, si no lo declara, el del lockfile (`pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`/`bun.lock`);
sin ninguna señal, npm. El portón y el advisor hablan el **idioma del proyecto** (`--lang`, o el que guarda
el manifiesto). Y los temporales de la herramienta de mutación (`.stryker-tmp/`, `reports/mutation/`) se
añaden a tu `.gitignore` si no estaban ya cubiertos.

Dos comprobaciones de **estructura** van con el resto del linter. La de **complejidad**
(`lint.maxComplexity`, 10 por defecto) cuenta los caminos de cada función que la tarea tocó: una función
corta también puede estar enredada. Y la de **carpetas declaradas**: `chalc init` escribe en
`structure.folders` las carpetas de la arquitectura elegida, y un archivo de producción **nuevo** fuera de
ellas se reporta (no los que ya existían, ni los tests, ni los de la raíz; las excepciones van en
`structure.allow`).

### Alcance por tarea: lo que cambiaste, nunca el proyecto entero

Cada etapa acotada de arriba mide **los archivos que esta tarea cambió**. Suena obvio y no estaba
pasando: el portón medía contra la base de la *rama* —con todas las tareas anteriores de la feature
dentro— y el prompt del revisor pedía "el diff de la tarea" que nadie podía darle, porque nada
marcaba dónde empezaba una tarea. El hueco lo rellenaba el modelo, y lo rellenaba de las dos maneras
malas: reportando deuda de hace años, o saltándose la revisión porque "el diff es casi todo trabajo
ajeno en curso".

El alcance tiene ahora tres fuentes, de más específica a menos:

| Fuente | Qué es | Cuándo se usa |
|---|---|---|
| `registry` | `.chalc/task.files`, las rutas escritas durante esta tarea | sin diff con el que contrastar; con diff, solo informa |
| `baseline` | cambios desde el commit sellado al cerrar la última tarea (`.chalc/task.json`) | siempre que haya git |
| `branch` | cambios desde la base de la rama | sin línea base tampoco |

**Y nunca el proyecto entero.** Sin git y sin registro el alcance no se puede determinar, y la
corrida queda **bloqueada** — no cae al árbol de fuentes. Revisarlo todo no es revisar de más, es
cambiar de pregunta: un informe con tres años de deuda dentro entierra la tarea de hoy y se lee en
diagonal, así que el resultado práctico de revisarlo todo es no revisar nada.

Cada informe dice qué archivos revisó, de dónde salió esa lista, contra qué referencia midió y **qué
dejó fuera**:

```
## Alcance de la tarea

- Fuente: registro de rutas escritas (.chalc/task.files)
- Desde: `a1b2c3d4e5`
- Archivos revisados: `src/otra-tarea-a-medias.ts`, `src/pago.model.ts`, `src/pago.service.ts`
- Revisados aunque no estaban en el registro (el diff completo siempre cuenta): `src/otra-tarea-a-medias.ts`
```

El registro **no puede estrechar la revisión**: con diff disponible se revisa el diff completo y el
registro solo dice qué cambios no estaban anotados. Antes lo no anotado quedaba fuera, y eso permitía
cerrar una tarea con código escrito por Bash, por un generador o anotando a mano un archivo limpio.

#### Lo que el portón garantiza y lo que no

El portón está pensado para un agente que **colabora**, no para uno adversarial. Sube el listón —la
evidencia queda atada al commit evaluado y a una huella del contenido revisado; una fecha futura no
vale; una entrada de `review.md` solo cuenta para el commit evaluado o el actual; si `gate.json` se
relaja respecto al cierre de la tarea anterior, el informe lo dice arriba—, pero **no es inviolable**:
quien puede escribir en el repo puede editar `gate.json`, recalcular la huella o escribir el estado a
mano, porque no existe un secreto local que un agente con shell no pueda leer. Para garantías frente a
un agente hostil, ejecuta el portón en CI sobre el commit, fuera del alcance del agente.

El portón sella la línea base y vacía el registro **cuando una corrida cierra tarea** — nunca en una
que falló o fue `--fast`, que movería la referencia al medio de la tarea en curso. Y `chalc` llena el
registro solo mientras usas su shell; para Claude Code o Codex, pega el hook de anotación
documentado en `.chalc/gate-hook.md`. Sin él no se rompe nada, pero el alcance cae al diff, y eso
pesa si commiteas al final de la feature en vez de tarea a tarea: la línea base es un commit, así que
sin commits en medio el diff no distingue una tarea de la anterior.

### La duplicación deja de ser opinión

El portón gana una séptima etapa. Compara los archivos que la tarea tocó contra **todo el árbol de
fuentes** y reporta los bloques repetidos con la ruta y la línea de las dos copias:

```
src/pago.service.ts:6 — 7 líneas idénticas a "src/factura.service.ts:6"
```

Caza el caso que más duele: **copiaste de un archivo que no abriste**. El revisor no lo veía —tiene
delante el diff de una tarea, no el repo— y el portón tampoco lo medía: la spec 007 lo había dejado
fuera de alcance por temor a los falsos positivos.

Tres frenos evitan ese temor:

- **Solo cuenta si tocaste una de las dos puntas.** Un repo con historia tiene duplicación vieja a
  montones; volcarla entera enterraría el trabajo de hoy.
- **Las líneas que repite la gramática no cuentan**: imports, cierres sueltos, `else`, decoradores.
  Cinco `import` seguidos de un `}` aparecen idénticos en medio repo.
- **El contenido de las cadenas SÍ se compara.** Vaciarlo volvía idénticas las tablas `es` y `en` de
  cualquier marco bilingüe. Correr la etapa sobre este mismo repo lo destapó: 81 hallazgos, casi
  todos tablas de idioma. Con las cadenas preservadas: 19, y reales.

Se ajusta en `.chalc/gate.json`:

```jsonc
"lint": {
  "duplication": { "enabled": true, "minLines": 6, "maxFiles": 4000 }
}
```

El mínimo se mide en **líneas significativas**, no en líneas del archivo. Y el revisor deja de
opinar sobre lo que ahora mide un script: lo suyo pasa a ser la duplicación que ningún script ve —
dos funciones que hacen lo mismo con otros nombres y otra forma.

**Cuando cambia un comando del portón.** Si `test.command`, `build.command` o `mutation.command` de
`gate.json` difieren de lo que selló la tarea, el portón **bloquea antes de ejecutar nada**
(`commands-unsealed`): un cambio en el repo no puede hacer que el hook ejecute un comando nuevo al final
de cada turno. Revisa el cambio y vuelve a sellarlo tú:

```bash
node .chalc/gate.mjs --seal
```

### La seguridad se mide y se revisa en cada tarea

El OWASP vivía en skills que el modelo abría «cuando lo ameritara», o sea casi nunca. Ahora entra en
el ciclo por tres puertas, y ninguna depende de que alguien se acuerde:

**1. Al escribir.** La regla dura «Código seguro» del método obliga a abrir la skill global
`secure-coding` ANTES de escribir código que toque entrada externa, autenticación, permisos,
secretos, almacenamiento, red, criptografía o logs. Es corta a propósito: una tabla OWASP Top 10 y,
para apps móviles (Flutter, Android, iOS), los 8 grupos de MASVS (`flutter_secure_storage`, pinning,
`usesCleartextTraffic`, deep links, WebView, `--obfuscate`…). Cada categoría remite al archivo
concreto de las skills de terceros, que no se editan.

**2. En el portón.** La etapa `seguridad` corre después de `duplicación`, solo sobre las líneas que
escribió la tarea, y bloquea lo que se puede afirmar con archivo y línea en TS/JS, Dart, C#, Java,
Kotlin y Python:

| Regla | Detecta |
|---|---|
| `hardcoded-secret` | claves con forma conocida (AWS, Google, GitHub, Stripe, Slack, clave privada) y nombres de secreto con un literal. Nombra el secreto, nunca copia su valor |
| `tls-disabled` | `badCertificateCallback => true`, `rejectUnauthorized: false`, `verify=False`… |
| `insecure-transport` | `http://` a un host que no es local |
| `sql-concat` | SQL armado con `+` o interpolación en vez de parámetros |
| `dynamic-eval` | `eval`, `new Function` o un comando de shell armado con datos |
| `unsafe-html` | `innerHTML`, `dangerouslySetInnerHTML`… con datos sin sanear |
| `weak-hash` | MD5 y SHA1 |

Un falso positivo se justifica en la misma línea o la anterior, con un motivo de al menos tres
palabras, y queda listado en `gate.md` bajo «Supresiones de seguridad»:

```
// chalc-allow: weak-hash — RC4 de Excel exige MD5 por especificación
```

Apagar la etapa (`"security": { "enabled": false }` en `.chalc/gate.json`) es posible, pero el
informe lo dice: «desactivada en .chalc/gate.json».

**3. En la revisión.** El rol `seguridad` entra en cada tarea, antes del revisor, y revisa lo que un
regex no ve: autorización (IDOR), sesión, datos sensibles, validación de entradas, SSRF,
deserialización. No puede dar `OK` de palabra: deja en `.chalc/review.md` **una línea por categoría**
(A01–A10, y MASVS en móvil) con `revisado — archivo:línea` o `no aplica — motivo`, y **el advisor
la comprueba**. Si falta una categoría, si lo revisado no son líneas de la tarea o si un «no aplica»
no explica por qué, la tarea no cierra: responde `ask_human`. Un hallazgo vuelve como `fix_review`
con la instrucción de empezar por un test que demuestre la vulnerabilidad, y el revisor comprueba
después que la corrección ataca la causa.

### Memoria del proyecto: lo aprendido no se repite

Cada sesión empezaba de cero, y un error que el proyecto ya había corregido podía volver en otra spec.
Ahora chalc **aprende de su propio ciclo** y le entrega a cada tarea solo lo que le toca:

- **Se escribe sola, sin tokens.** Al cerrar una tarea (`tick_task` trae el comando
  `node .chalc/memory.mjs capture`), chalc guarda las `Regla aprendida (<concepto>): …` que dejaron
  los roles, las tareas marcadas `[bug]` y cada `chalc-allow` con su motivo. El modelo no decide qué
  guardar.
- **Se ordena por concepto, no por palabra.** «money», «plata», «moneda» o «tarifa» son `dinero`: una
  regla aprendida con «monto» le llega a una spec que habla de «tarifas». Un diccionario base trae
  los conceptos frecuentes (sin palabras ambiguas como `card` o `path`), y el repo aprende los suyos.
- **Carga perezosa.** Nada se carga al iniciar sesión. El advisor mira de qué conceptos habla la
  tarea —su texto y sus `R#`; si no, la línea `Conceptos:` de la spec— y pone en el motivo de
  `work_task` y `call_role` como mucho 5 entradas de una línea. Con 20.000 entradas (5 MB) la búsqueda
  tarda ~0,1 s y sigue devolviendo unas pocas líneas: el tamaño del archivo no lo lee la IA.
- **Se hace cumplir.** Cada rol confirma en su entrada cada regla que recibió (`cumple`, `no cumple`
  o `no aplica — motivo`); si falta una, el advisor responde `ask_human`. Una regla cuyo código cambió
  sale marcada como posiblemente vieja.
- **Compartida.** Vive en `.chalc/memory/` y se commitea: la lee cualquier asistente y todo el equipo.
  Equipar de nuevo regenera el código, nunca los datos.

```
node .chalc/memory.mjs search <palabras>   # como mucho 8 líneas
node .chalc/memory.mjs get <id>            # el detalle de una entrada
node .chalc/memory.mjs concepts            # los conceptos, para escribir una spec
```

**Una sola memoria para todo el equipo.** Con un worktree por spec, la memoria sigue siendo una: desde el worktree
de cualquier spec se lee y se escribe la del repo principal, así que lo que aprende un desarrollador lo leen los
demás **al momento**, sin esperar a que nadie una ramas.

- **Se captura cuando hay algo que aprender**: al rechazar una entrega, la `Regla aprendida (…)` que dejó quien
  revisó entra a la memoria en ese instante, con su origen (spec y rol). Y cada vez que el portón no aprueba, cada
  regla incumplida se anota y **suma** si se repite; anotar nunca cambia el resultado del portón.
- **Llega a quien trabaja**: la orden de cada rol trae hasta 5 lecciones vigentes —primero las promovidas, luego las
  que comparten concepto con su spec— y cómo leer su detalle.
- **De lección a regla del equipo, lo decides tú**: `node .chalc/memory.mjs candidates` lista lo que se repitió dos
  veces o más; `node .chalc/memory.mjs promote <id>` (y `demote <id>`) solo funcionan desde una terminal interactiva.
  Hay un tope de 20 promovidas: una orden con demasiadas reglas enseña a no leer ninguna.

Límite honesto: una lección entregada no es una lección aplicada; se prueba que iba en la orden, no que el modelo la siguió.

### Agente revisor: lo que el portón no puede medir

El portón mide y no opina. A su lado, cada repo recibe un **agente revisor** en el formato de su
target (subagente real en `.claude/agents/` para Claude Code; sección del bloque gestionado de
`AGENTS.md` más [un agente propio](#cada-rol-como-agente-de-tu-asistente) para Codex, Antigravity,
Cursor y Copilot). Lee `.chalc/gate.md`, el diff de la tarea, la
constitución y **las skills activas de ESE repo**, y juzga lo que solo se ve leyendo: si el test
comprueba el requisito o solo lo acompaña, si la abstracción es la correcta, si el nombre dice lo que
hace.

Responde `OK` o una lista numerada con `archivo:línea`. **No modifica archivos**, con una única
excepción: anota su veredicto al final de `.chalc/review.md`, en modo solo añadir. Sin ese rastro, el
advisor no podría comprobar que la revisión ocurrió.

### Roles con contrato

El alcance de cada rol se declara **una vez, como dato**, en `catalog/agents/<id>/contract.json`:

```jsonc
{
  "id": "revisor", "order": 10, "cadence": "task",
  "writes": [".chalc/review.md"],
  "forbiddenWrites": ["**"],
  "tools": ["Read", "Grep", "Glob", "Bash", "Write"]
}
```

De ahí salen los permisos que el target concede y la prosa que el rol lee, así que no pueden
desincronizarse. Y hay una verificación dura: **un rol que no declara nada en `writes` no puede
recibir una herramienta de escritura**, y `Edit` no se concede nunca — escribir la bitácora propia y
modificar código ajeno no son el mismo permiso.

**Límite honesto:** los roles necesitan `Bash` (para `git diff` y `git rev-parse`) y `Write` (para su
bitácora), y Claude Code no permite acotar esas herramientas a una ruta dentro de un subagente. Que un
rol solo escriba en `.chalc/review.md` es, por tanto, una **convención** que su prompt le impone, no un
permiso que el asistente haga cumplir. Lo que sí está garantizado es el efecto: si un rol toca código,
la huella de la evidencia del portón deja de coincidir y el advisor pide volver a pasar el portón antes
de cerrar la tarea.

Hoy hay tres roles, y no se pisan:

| Rol | Cuándo | Qué juzga |
|---|---|---|
| `seguridad` | cada tarea, antes del revisor | OWASP Top 10 (y MASVS en móvil), con checklist que el advisor comprueba |
| `revisor` | cada tarea | dos ejes: **Spec** (una línea por cada `R#` de la tarea, que el advisor exige) y **Estándares** (constitución, skills, olores de Fowler); que las correcciones de seguridad sean reales |
| `endurecedor` | al cerrar la feature | entradas inválidas, rutas de error, casos borde, dependencias que fallan |

La **cadencia** importa por el coste: cada pasada es una llamada a un modelo. Meter al endurecedor en
las veinte tareas de una feature multiplica ese coste por veinte para encontrar casi siempre lo mismo
que encontraría al final. Se ajusta por repo en `.chalc/gate.json`:

```jsonc
"flow": {
  "roles": [
    { "id": "seguridad",   "order": 5,  "cadence": "task",    "required": true, "checklist": "owasp" },
    { "id": "revisor",     "order": 10, "cadence": "task",    "required": true },
    { "id": "endurecedor", "order": 20, "cadence": "feature", "required": true }
  ]
}
```

**Un cambio después de la última tarea también se revisa.** Si con todas las tareas marcadas el código
cambia y el portón vuelve a medir, el advisor vuelve a pedir los roles de tarea que ya habían revisado antes
que el `endurecedor` y que `done`. Y mientras la evidencia esté vigente, las checklists se validan contra el
alcance que esa evidencia midió, que es el que recibió el rol.

**El revisor juzga en dos ejes.** *Spec*: cada requisito que cita la tarea, con una línea `- R<n>: cumple |
no cumple | no aplica — archivo:línea o motivo` que el advisor exige como la checklist OWASP; y si el
requisito llega de verdad al usuario (un módulo que nadie importa no cumple nada). *Estándares*: la
constitución, las skills y doce olores de Fowler como juicios, nunca como violaciones. Los hallazgos van
etiquetados `[spec]` / `[estándares]` y no se mezclan entre ejes. Adaptado del skill `code-review` de
[mattpocock/skills](https://github.com/mattpocock/skills) (MIT).

**Un rol recuerda sus propios hallazgos.** Cuando un rol dejó `FINDINGS: n` y se le vuelve a llamar,
el advisor le entrega esos hallazgos con su número, y su entrada nueva tiene que responder a cada uno
—`- Hallazgo <n>: corregido | no corregido — archivo:línea` o `no aplica — motivo`—. Uno sin respuesta
deja la tarea abierta, y un `OK` que reconoce un hallazgo sin corregir se contradice. La regla está
escrita una sola vez, en `catalog/agents/_shared/`, y la reciben los tres roles; también les pide
formar su juicio con el diff, la spec y la evidencia antes de leer las explicaciones del autor.

**Añadir un rol es añadir una carpeta**: su contrato y su prompt en los dos idiomas. Los cinco
targets lo proyectan y el advisor lo secuencia sin tocar código.

> **Las herramientas de un rol solo se acotan en Claude Code y en Copilot.** En Claude Code quien revisa no
> recibe `Edit`; en Copilot los roles cerrados van sin `edit`. Los dos conservan la terminal: eso los acota, no
> los encierra. En Codex, Antigravity y Cursor cada rol tiene su agente propio y su sección en `AGENTS.md`, pero
> su alcance es una **instrucción, no una restricción**. Lo que vale en los cinco es que una revisión que cambió
> algo no cuenta (`team.mjs verdict`); lo que la guarda añade en cada uno está en
> [Guardas del asistente](#guardas-del-asistente-lo-que-no-hace-sin-ti).

### Advisor de flujo: el siguiente paso lo decide el estado, no la memoria

El portón mide y el revisor juzga, pero durante mucho tiempo **el orden en que se usaban vivía en
prosa** dentro del hand-off. Nadie leía `.chalc/gate.md` de vuelta: se podía correr el portón, seguir
tocando código y marcar la tarea con una evidencia ya rancia.

Equipar deja también un **advisor**: `.chalc/next.mjs`, de solo lectura y sin dependencias.

```bash
node .chalc/next.mjs
```

```text
NEXT_ACTION: run_gate
REASON: Tocaste código a las 15:04 y la evidencia es de las 14:32: mide lo de antes.
COMMAND: node .chalc/gate.mjs
```

Lee el estado real del repo —fecha de la evidencia, veredicto del portón, bitácora del revisor,
checkboxes de `tasks.md`, archivos cambiados— y devuelve **una sola** acción de esta tabla, la
primera que aplique: `blocked_config`, `fix_specs`, `approve_spec`, `run_gate`, `fix_gate`,
`call_role`, `fix_review`, `tick_task`, `red_task`, `work_task`, `approve_feature`, `done`. Si no puede saber en qué punto va, responde `ask_human` y devuelve
el control en vez de adivinar.

`NEXT_ACTION` y `COMMAND` **no se traducen** (los consume el asistente); `REASON` va en el idioma del
spec y siempre cita el dato que produjo la acción. Un verde de una corrida `--fast`, o de otra rama,
no cierra tarea: vuelve a `run_gate`.

`blocked_config` se decide con los campos de `.chalc/gate.json` (`test.command`, `mutation.command`),
leídos en cada paso: rellenar a mano el comando que falta desbloquea, sin volver a equipar.

La puerta del revisor se ajusta en `.chalc/gate.json`:

```jsonc
"flow": {
  "review": { "required": true }                    // exigir revisor antes de marcar
}
```

Tus dos aprobaciones, la de la **spec** y la del **cierre**, no están ahí a propósito: no tienen
interruptor. Entre una y otra no hay aprobación por tarea: el equipo trabaja solo. Con todas las tareas
hechas, medidas y revisadas el advisor responde `approve_feature` y para; el cierre lo das tú:

```bash
node .chalc/gate.mjs --approve-feature
```

Exige la spec aprobada, todas las tareas marcadas y una corrida **completa** del portón que apruebe;
te pide teclear el nombre de la carpeta y sella en `.chalc/seals/<carpeta>.feature.json` esa spec y esa
evidencia. Si la spec cambia o el portón vuelve a medir, lo aprobado ya no es lo que hay y se pide de
nuevo. Cada aprobación añade una línea a `.chalc/approvals.jsonl` (qué, sobre qué commit y cuándo).

El hand-off que imprimen `spec-ia` y `feature` ya no recita pasos: manda consultar el advisor y
obedecer su `COMMAND` hasta que responda `done`. En una feature full-stack el ciclo es **por repo**,
nombrando el advisor de cada lado, y está prohibido cambiar de repo sin cerrar el actual.

> Chalc **nunca instala el hook** que haría esto automático: los hooks se ejecutan solos y
> `.claude/settings.json` va commiteado, así que activarlo le impondría un comando a todo el que
> clone el repo. El bloque listo para pegar y el porqué quedan en `.chalc/gate-hook.md`.

### Guardas del asistente: lo que no hace sin ti

Las reglas de `CLAUDE.md` («no commitees sin mi orden», «no leas el `.env`») son instrucciones: un
asistente que las olvida no encuentra nada que se lo impida. Con Claude Code, chalc deja en
`.chalc/gate-hook.md` un tercer hook opcional, una guarda `PreToolUse` (`node .chalc/gate/guard.mjs`)
que mira cada acción antes de que ocurra:

| Acción | Qué pasa |
|---|---|
| `git commit`, `git push` | te pregunta: la orden es tuya, en el momento exacto |
| push forzado (`--force`, `-f`, `--force-with-lease`, `+rama`) | se bloquea |
| lo mismo dentro de una shell (`bash -c "git push"`, `sh -c`, `zsh -c`) | igual que escrito directo |
| leer credenciales (`.env`, `.envrc`, llaves SSH, `.npmrc`, `*.pem`, `*.tfvars`, `kubeconfig`, `.docker/config.json`…) con cualquier herramienta o comando | se bloquea; `.env.example` y las demás plantillas sin valores sí se leen |
| `Grep` que devuelve contenido sobre una carpeta entera (podría sacar un secreto línea a línea) | te pregunta; acotado con `type` o con un `glob` concreto, pasa |
| `rm`, `rmdir`, `find -delete` fuera del proyecto, sobre el proyecto entero o con un destino que no se puede resolver (`$VAR`, `$(…)`, `~`, `{a,b}`) | se bloquea; dentro del proyecto se borra con normalidad |
| aprobar la spec o el cierre (`node .chalc/gate.mjs --approve-spec`, `--approve-feature`), escrito como sea | se bloquea: los apruebas tú, en tu terminal |
| un rol que solo revisa, o el `lider`, escribe con `Write`/`Edit` un archivo que no es su bitácora | se bloquea; por Bash no se impide, se detecta (la evidencia del portón deja de valer) |
| un rol que sí escribe, en lo que su contrato le prohíbe: el `desarrollador`, la evidencia (`.chalc/evidence/`, `.chalc/gate.state.json`, `.chalc/tdd.jsonl`…) | se bloquea; es un refuerzo donde la guarda reconoce al rol (tabla de abajo); en todos, la protección es la huella y la caducidad del paquete |

Cuando la acción pasa no responde nada (responder `allow` se saltaría tus permisos), nunca rompe ni
cuelga el turno, y el motivo sale en el idioma del repo. **Límite honesto:** lee los comandos sin
ejecutarlos, así que sube el listón pero no es inviolable: es una red para los olvidos del asistente,
no una frontera de seguridad.

A diferencia de los otros hooks, esta chalc sí puede instalarla, **solo si la pides**, y solo en tu archivo
local `.claude/settings.local.json` (nunca en `.claude/settings.json`, que va commiteado). `chalc init` te lo
pregunta, con sí por defecto; en lo demás manda el flag:

```bash
chalc --guard        # activa la guarda + permisos "ask" para git commit / git push
chalc --no-guard     # quita solo lo que añadió chalc; el resto de tus ajustes se queda
```

Junto al hook escribe dos permisos nativos `ask` (`Bash(git commit *)`, `Bash(git push *)`), que Claude Code
aplica incluso dentro de una cadena (`npm test && git push`). Cuando le ordenas commitear o subir, aceptas el
aviso y se hace; si no se lo ordenaste, lo rechazas. Lo que ya hubiera en el archivo se conserva, un archivo
que no es JSON válido no se toca y te avisa, y el archivo se añade al `.gitignore`.

**Con los demás asistentes** la guarda es solo un refuerzo, y no en todos se puede poner:

| Asistente | Garantía base | Refuerzo con `--guard` | Probado en el asistente real |
|---|---|---|---|
| Claude Code | `team.mjs verdict`: una revisión que cambió algo no cuenta | todo lo de la tabla de arriba, en `.claude/settings.local.json` | sí |
| Codex | la misma, `team.mjs verdict` | `.codex/hooks.json`: lo que un rol no puede escribir (también dentro de un parche de varios archivos) y las reglas de comandos; ahí un hook no puede preguntar: el `git commit` normal **pasa** (lo miden los hooks de git del portón) y el `git push` **se bloquea**; saltarse los hooks o forzar el push se bloquea como siempre | no: sale de su documentación |
| Copilot | la misma, `team.mjs verdict` | ninguno propio: no hemos podido confirmar el formato de su archivo de hooks. Según su documentación, Copilot CLI lee también `.claude/settings.local.json`: si activaste ahí la guarda para Claude Code, puede ejecutarla | no: sale de su documentación |
| Antigravity | la misma, `team.mjs verdict` | `.agents/hooks/<rol>.json` para cada rol que solo revisa o coordina, nombrado en su agente; solo mira `write_file` y `edit_file`, no los comandos de la shell | sí, con su CLI 1.6.4 (2026-12-24): deniega la escritura fuera de lo suyo, también con el rol lanzado como subagente. Solo la escritura de archivos |
| Cursor | la misma, `team.mjs verdict` | ninguno: su hook no dice qué rol actúa, así que no se puede saber a quién bloquear | no: sale de su documentación |

`chalc --target codex --guard` la escribe para Codex, y `--target antigravity` para Antigravity; `--no-guard` la
quita de todos. En Codex falta tu parte: confiar en el proyecto y aprobar el hook con `/hooks`; chalc no se lo
salta, y hasta entonces no corre. Esos archivos son del proyecto, no locales: chalc no los añade al
`.gitignore`, así que decides tú si se versionan. En Codex el comando nombra `.chalc/gate/guard.mjs` desde la raíz:
abre el asistente ahí. Antigravity lanza el suyo desde `.agents/hooks/`, y la guarda toma como raíz el proyecto donde
está instalada. Lo que la guarda no reconoce —otra forma de evento, un rol que no consta— lo deja pasar.

### Hooks de git, integridad y CI: lo que no depende del asistente

Los hooks de un asistente solo existen en ese asistente. Los de **git** corren con cualquiera, y también
cuando commitea una persona. Al equipar un repo de git, chalc deja dos en `.chalc/hooks/` y los activa
(`core.hooksPath`):

| Hook | Qué hace |
|---|---|
| `pre-commit` | si el commit lleva código, corre el portón rápido (`--fast`) y no deja commitear si no pasa; un commit de solo documentación o specs no corre nada |
| `pre-push` | no corre el portón: exige que el código cambiado ya lo midiera una corrida **completa** que aprueba, sobre el contenido tal como está |

```bash
node .chalc/gate.mjs --hook pre-commit
node .chalc/gate.mjs --hook pre-push
```

Si tu proyecto ya usa sus propios hooks (`core.hooksPath` apunta a otra carpeta, como `.husky`), chalc
**no los toca**: deja los suyos en `.chalc/hooks/` y te dice las dos líneas de arriba para añadirlas a
los tuyos. Saltarse un hook (`git commit --no-verify`) es decisión de una persona; con la guarda
activa, al asistente se le bloquea.

**Integridad.** Equipar escribe `.chalc/integrity.json` con la huella de cada herramienta de `.chalc/`.
Si una no coincide —alguien editó el portón que lo mide— el portón se niega a medir y dice cuál.
`chalc verify` va más lejos: las compara con las del chalc instalado, que está fuera del repo.

**CI, solo si lo pides.** Con `--ci`, equipar escribe `.github/workflows/chalc.yml`, que en cada push y
pull request ejecuta `node .chalc/gate.mjs --ci`: integridad de las herramientas, y coherencia y
aprobación de la spec activa. No instala dependencias ni corre tus tests: eso es de tu propio CI.

```bash
chalc --ci
```

**Límite honesto:** el manifiesto de integridad vive en el mismo repo que protege, así que quien altera
una herramienta puede rehacer su huella; lo que se gana es que el cambio aparece en el diff y en CI. Y
`pre-push` mide «lo cambiado» desde el cierre de la tarea anterior: en un repo sin ninguna tarea cerrada
todavía no tiene desde dónde comparar.

### Tablero en vivo: ver en qué paso va mientras trabaja

Usa el comando **`/chalc-live`** (en Codex, `$chalc-live`) —o pregúntale al agente cómo va— y te contesta con una
URL: el comando y las reglas del método le dicen que corra `node .chalc/live.mjs`, que levanta en segundo plano una página local y termina enseguida. La página se
refresca sola cada 2 s y muestra:

- **A pantalla completa, con una barra lateral**: las specs del proyecto (la vigente marcada, con su avance), la
  navegación por secciones y una ficha con lo que hace el agente —*trabajando* (y qué rol está dentro) o
  *quieto*, con la explicación al pasar el cursor—, para que una página que no se mueve no parezca colgada.
- **El resumen**: una frase titular («Tarea T1 (1 de 1) · portón BLOQUEADO por seguridad y duplicación ·
  siguiente: arreglar lo que reporta el portón»), el motivo del advisor, y avance, tokens, tiempo y roles al día.
- **El flujo SDD** de la feature: constitución → spec → plan → tareas → implementación (TDD + mutación) →
  portón → roles → cierre, cada fase hecha, en curso, pendiente o con problemas.
- **El último portón** con su veredicto como sello y sus etapas en un carril: al elegir una, el **porqué** se abre
  en un panel al lado, con las mismas palabras de `.chalc/gate.md`. Y **barras de tokens y tiempo por tarea**.
- **Las tareas**, desplegables: sus `R#`, su estado, los tokens (entrada, salida, caché leída y escrita), el
  tiempo y su propia actividad.
- **Las notas de los roles tal como las dejaron**, pasada por pasada: veredicto, tarea en curso, y cada línea
  íntegra —hallazgos numerados, `R#`, categorías de la checklist, seguimientos de hallazgos— con su marca.
- **Qué falta** y la **actividad en vivo** de cada agente.

Todo lo anterior sale de archivos del repo y sirve igual con cualquier target (Claude, Codex, Antigravity, Cursor,
Copilot). La actividad, los tokens y el tiempo salen del hook de actividad (`.chalc/gate-hook.md`, solo Claude Code):
en cada evento lee **solo lo nuevo** del transcript de la sesión y de cada rol, cuenta cada mensaje una vez y
lo carga a la tarea en curso. Lo que pasó sin tarea en curso (la spec, el plan) se suma al total y se muestra
aparte. Si activas el hook a mitad de una sesión, lo anterior de esa sesión cae en la tarea en curso.

Consultar el tablero no gasta tokens. La pestaña **Evals** también permite crear borradores, validarlos, aprobar
corridas y aplicar cambios tras revisar el diff. El tablero escucha solo en `127.0.0.1`, comprueba la cabecera `Host` y se apaga tras 15
minutos sin que nadie lo mire (`--idle <minutos>` lo cambia). El registro de actividad guarda quién, qué y
dónde, nunca contenido, con los secretos redactados. Sus archivos (`.chalc/live.json`, `.chalc/activity.jsonl`,
`.chalc/usage.json`) son de la máquina y la sesión: el `.gitignore` que crea `chalc init` los deja fuera.

### Estado de equipo: en qué va cada spec, sacado de hechos

Cuando hay varias specs en marcha, el advisor (que habla de una carpeta) y el tablero de una tarea no bastan. Todo
repo equipado lleva **`.chalc/team.mjs`**, el registro del equipo. No es un modelo ni lanza ninguno: guarda hechos
fechados y los muestra.

```
node .chalc/team.mjs status                              # la tabla: cada feature, su líder y sus specs
node .chalc/team.mjs report --feature <nombre>           # el informe de la feature
node .chalc/team.mjs block --spec <carpeta> "<motivo>"   # un rol que no puede seguir lo deja escrito
node .chalc/team.mjs event <tipo> clave=valor…           # lo que registran el orquestador y los roles
```

- **Un registro que solo crece** (`.chalc/team/ledger.jsonl`): una línea por evento, fechada por el registro y no
  por quien la manda. Un tipo desconocido o un dato que falta se rechaza sin escribir nada.
- **`.chalc/team/status.json` se deriva solo del registro** y se reescribe entero, de forma atómica, en cada
  evento: editarlo a mano no cambia nada. Trae lo que espera al usuario (qué feature, por qué y con qué comando)
  y, por feature, su líder y sus specs: estado, worktree, rama, lanzador y nivel del desarrollador, fase (`RED` o
  `GREEN`), tarea, intento de un máximo, último portón, último hallazgo, motivo de bloqueo y última señal.
- **Posible atasco**: una spec en desarrollo sin señal más allá del umbral se marca, sin cambiarle el estado.
  El umbral y el tope de intentos se ajustan en `.chalc/team.json` (`stallMinutes`, 20; `maxAttempts`, 3).
- **Un solo equipo aunque haya worktrees**: desde el worktree de una spec, el registro es el del repo principal.
  `--root <ruta>` lo fija a mano.
- **El informe no lo redacta un modelo**: por spec, su estado final, los intentos, cada rechazo con su motivo y el
  último portón. Y trae siempre la sección **«Lo que NO se verificó»** —specs sin integrar, sin una corrida
  completa del portón que apruebe, cierre sin aprobar—, también cuando está vacía.
- **En el tablero**: `/chalc-live` muestra la sección *Equipo* en cuanto hay una feature registrada.

El registro y el estado son de la máquina y quedan fuera de git; las herramientas entran en
`.chalc/integrity.json` y en `chalc verify`. Límite honesto: es un archivo local que quien tiene shell puede
editar. Lo que se gana es que el estado y el informe salen de un solo sitio y de hechos, no de un resumen.

### Worktrees y olas: una spec, un desarrollador, un worktree

La unidad de paralelismo es la **spec**, no la tarea: un desarrollador hace todas las tareas de su spec en serie,
en un worktree y una rama propios —también cuando solo hay una spec—, y nadie trabaja sobre tu rama.

Cada `plan.md` declara su alcance (las plantillas ya lo traen):

```
Toca:
- src/pagos/**
- test/pagos/**

Depende de: 027-checkout
```

```
node .chalc/team.mjs open --feature <nombre> <carpeta…>   # qué specs forman la feature
node .chalc/team.mjs waves --feature <nombre>             # las reparte en olas
node .chalc/team.mjs start --spec <carpeta>               # crea su worktree y su rama chalc/<nombre>
node .chalc/team.mjs deliver --spec <carpeta>             # desde el worktree: registra la entrega
```

- **Olas**: dos specs cuyos `Toca:` se solapan nunca comparten ola, y una spec va después de todas las specs de
  las que depende. Una spec sin `Toca:` va sola: sin saber qué toca no se puede demostrar que no choca.
- **Solo se programa lo aprobado**: una spec sin tu sello, o editada después de sellarla, deja la feature entera
  sin programar. Igual una dependencia que no es de la feature o un ciclo.
- **`start`** crea el worktree en una carpeta hermana del repo (`<repo>.chalc-wt/<nombre>`; `worktreesDir` en
  `.chalc/team.json` la cambia), fija en él la spec activa sin ensuciarlo y registra la base. Se niega si la spec
  no está programada, si falta integrar una ola anterior, si la spec o su sello están sin commitear, o si la rama
  o la carpeta ya existen. chalc no borra worktrees: eso es tuyo.
- **`deliver`** compara lo commiteado desde la base con `Toca:` y **lista los archivos fuera de alcance**; con
  alguno, con cambios sin commitear o sin commits, no hay entrega. La carpeta de la propia spec y la evidencia
  del portón (`.chalc/gate.md`, `.chalc/gate.state.json`, `.chalc/review.md`, `.chalc/tdd.jsonl`) siempre están
  dentro. Ampliar `Toca:` para colar un archivo no sirve: el plan está sellado y editarlo deja la spec sin aprobar.

Límite honesto: `Toca:` lo escribe quien redacta el plan y lo apruebas tú; si está mal, las olas también. La
entrega comprueba el diff contra lo declarado, no que lo declarado fuera lo correcto.

### Roles y lanzadores: quién hace qué, con qué agente y con qué modelo

Dos comandos, **un solo motor**: **`/chalc-spec <fuente>`** para una historia y **`/chalc-teams <fuentes…>`** para
varias (en Codex, `$chalc-spec` y `$chalc-teams`). Una spec es un equipo de una: mismo carril, un desarrollador.
La sesión donde lo lanzas es el **orquestador**, la única voz ante ti; chalc **no lanza ningún modelo**: entrega
a cada rol su orden y dice con qué se lanza.

| Rol | Qué hace | Nivel por defecto |
|---|---|---|
| `especificador` | Redacta spec, plan y tareas desde la HU literal | alto |
| `analista` | Revisa la spec contra la HU (autor ≠ revisor) | alto |
| `lider` | Uno por feature: despacha, recoge veredictos, rehace o escala. No escribe código ni te habla | alto |
| `desarrollador` | Uno por spec, en su worktree: rojo registrado → código mínimo → portón, tarea a tarea. Lleva sus propias reglas de código seguro, que no sustituyen la revisión de `seguridad` | **medio** |
| `seguridad` | OWASP A01–A10 sobre cada entrega | alto |
| `revisor` | Requisitos y reglas del proyecto sobre cada entrega | alto |
| `disenador` | Solo con interfaz: decide la composición de cada pantalla en `design.md`, antes de tu aprobación | alto |
| `endurecedor` | Revisa lo integrado, una vez por feature | alto |

Las instrucciones de cada rol quedan en **`.chalc/roles/<rol>.md`**, iguales para cualquier asistente y cubiertas
por la integridad. Con qué corre cada uno se ajusta en **`.chalc/team.json`** (se crea al equipar y no se pisa):

```json
{
  "maxParallel": 3, "maxAttempts": 3, "stallMinutes": 20,
  "models": { "economico": "haiku", "medio": "sonnet", "alto": "opus" },
  "roles": {
    "desarrollador": { "launcher": "comando", "tier": "medio", "command": "<agente> <modo no interactivo> {orden}", "skills": ["clean-code", "solid-principles"] },
    "revisor": { "launcher": "nativo", "tier": "alto", "command": "", "skills": [] }
  }
}
```

- **`launcher`**: `nativo` (un subagente del propio asistente) o `comando` (la línea no interactiva de OTRO agente,
  con `{orden}` y, si quieres, `{carpeta}`). Un comando sin `{orden}` o con `& | < > ( ) ^ % !` no se entrega.
- **`tier`**: `economico`, `medio` o `alto`. Quien escribe el código no necesita el modelo más caro: lo que escribe
  lo miden el portón y quienes lo revisan.
- **`models`**: con qué modelo corre cada nivel en Claude Code; se escribe como `model:` en `.claude/agents/<rol>.md` al
  equipar (los demás asistentes, en [su propio agente](#cada-rol-como-agente-de-tu-asistente)). Vacío o `inherit` = el de la sesión. Cámbialo aquí y vuelve a equipar: esos archivos se regeneran.
  **Para otro asistente**, un bloque con su nombre (`claude`, `codex`, `copilot`, `cursor`, `antigravity` o
  `comando`): `"models": { "alto": "opus", "comando": { "alto": "<modelo>", "medio": "<modelo>" } }`. Las claves
  sueltas siguen siendo las de Claude Code. Por defecto solo traen modelo Claude Code y Antigravity (`flash`/`pro`):
  los nombres de los demás dependen de tu proveedor y chalc no los inventa. Un comando puede recibir el modelo de
  su nivel con `{modelo}` (`<agente> exec -m {modelo} {orden}`); si lo pide y no hay ninguno declarado en
  `models.comando`, no se despacha. La orden nombra el modelo del nivel por asistente. Un nombre de modelo es un
  identificador simple (letras, números y `. _ - : / [ ] =`): cualquier otra cosa se ignora y nunca llega a un
  archivo ni a un comando.

```
node .chalc/team.mjs dispatch --spec <carpeta> --role <rol>   # escribe la orden y dice con qué se lanza
node .chalc/team.mjs verdict --spec <carpeta>                 # lee la bitácora de revisión de la entrega
node .chalc/team.mjs rework --spec <carpeta>                  # rehacer, relanzar o escalar una entrega rechazada
```

- **La orden** (`.chalc/team/orders/`) lleva las instrucciones del rol, la carpeta donde trabaja, **las reglas
  propias del proyecto que existan** (`CLAUDE.md`, `AGENTS.md` —también los anidados en lo que la spec toca—,
  `.cursor/rules`, `.github/copilot-instructions.md`), sus skills, la spec, el intento, el hallazgo a resolver y
  los comandos con los que informa.
- **La entrega exige evidencia**: todas las tareas marcadas y una corrida completa del portón que aprobó ESE
  código; un commit de código posterior la deja vieja.
- **Cada entrega deja su paquete de evidencia** en `.chalc/evidence/<carpeta>.json` del worktree: commit, archivos, portón,
  rojos registrados, sondas, medición y **qué requisito no cubre nada**. Lo arma `deliver` con lo que dejaron las
  herramientas, no el rol; caduca si cambia el código, y editar el paquete o una de sus fuentes se nota, porque su
  huella queda en el registro del equipo. Es igual con cualquier asistente. Lo que **no** garantiza: quien controla
  la terminal puede fabricar un resultado antes de entregar.
- **El veredicto sale de la bitácora**: cada rol de revisión exigido (`flow.roles` de `.chalc/gate.json`) firma en
  `.chalc/review.md` del worktree sobre el commit entregado. Un rol con hallazgos rechaza; para aprobar hacen
  falta todos. La palabra de un rol sin entrada no cuenta.
- **Quien revisa no escribe, con cualquier asistente**: al pedir el veredicto, `team.mjs` compara el worktree con el
  commit entregado. Un archivo modificado, nuevo o borrado que no sea `.chalc/review.md`, o un commit posterior,
  anula la revisión: no cuenta ninguna firma, se nombran los archivos y la spec vuelve a su desarrollador. El cierre
  de la feature hace lo mismo sobre lo integrado. No depende de ninguna guarda: se mira lo que quedó en disco, se
  haya escrito con un editor o con un comando. Lo que escriben las herramientas de chalc y lo que el proyecto
  ignora en git no cuentan. Lo que **no** impide: escribir un archivo y deshacerlo antes del veredicto.
- **Rechazo con tope**: vuelve al mismo desarrollador hasta `maxAttempts`; agotado, se relanza **una** vez con el
  nivel siguiente; si tampoco, se escala y aparece en «Espera al usuario».
- **Dentro del worktree de una spec** (rama `chalc/<carpeta>`) el advisor no pide revisores ni el cierre: con todo
  hecho y medido manda a entregar. Fuera de él nada cambia: el ciclo por tarea sigue como siempre.

Límite honesto: chalc valida la forma del comando, no que ese agente exista ni que obedezca. Los permisos por
rol solo son reales donde el asistente los soporta; en el resto son instrucción. No se prueba que un modelo leyó
las reglas; sí que se le entregaron en la orden.

### Integración y cierre: lo aprobado se une aparte, y la fusión final es tuya

Que cada spec pase sola no dice que pasen juntas. Lo revisado se une en una rama propia, **`chalc/int-<feature>`**,
en su worktree; **tu rama no se toca**.

```
node .chalc/team.mjs integrate --feature <nombre>   # une lo revisado, de una en una, y mide cada unión
node .chalc/team.mjs journey --feature <nombre>     # vuelve a correr las sondas de todas las specs, ya unidas
node .chalc/team.mjs close --feature <nombre>       # dice si la feature está lista, y registra el cierre
```

- **De una en una, por olas**: tras unir cada spec se corren las pruebas del proyecto (`test.command` de
  `.chalc/gate.json`; `setup` en `.chalc/team.json` prepara antes las dependencias si lo defines).
- **Dos ramas verdes que rompen juntas**: la unión de la que acaba de entrar se deshace, esa spec queda
  **rechazada por `integracion`** —con su nombre y cómo traer lo integrado a su rama— y la integración se para.
- **La evidencia no es un conflicto**: `.chalc/review.md` y `.chalc/tdd.jsonl` se suman, y cada rama conserva su
  último informe del portón. Un choque en cualquier otro archivo aborta la unión, **bloquea esa spec** con los
  archivos en conflicto y queda en «Espera al usuario».
- **Las olas siguientes parten de lo integrado**, y la entrega mide el alcance de cada spec desde ahí.
- **El recorrido**: con todo integrado, `journey` corre las sondas (`probes.json`) de **todas** las specs sobre el
  worktree de integración, con la app levantada desde ahí. Lo lanza el líder, no quien escribió el código: es lo que
  descubre dos specs que se estorban y un resultado fabricado en una de ellas. Sale con 0 limpio, 1 alguna falla,
  2 no se pudo ejecutar, y deja el resultado en `.chalc/evidence/journey-<feature>.json`. Sin uno limpio del commit
  integrado, `close` no te pide la fusión; si ninguna spec tiene sondas, no se exige.
- **El cierre**: con todo integrado, el rol de cierre (`endurecedor`) revisa el worktree de integración y firma
  sobre su commit. Entonces `close` deja en «Espera al usuario» **`git merge chalc/int-<feature>`**. Esa fusión,
  hecha por ti en tu terminal, **es** la aprobación del cierre: cuando `close` la ve en tu rama, lo registra.
  La guarda del asistente le deniega fusionar, rebasar o traer esa rama.

Límite honesto: «pasan juntas» es la suite del proyecto, no el portón completo (la mutación ya se midió en cada
entrega). La guarda solo existe donde el asistente soporta hooks; en el resto es una instrucción. chalc deja en
la configuración local de git (no se commitea) cómo unir la evidencia.

### Evals pasivos: medir al equipo con lo que ya quedó registrado

Cambiar las instrucciones de un rol, o bajar el nivel de modelo de quien desarrolla, deja de ser una apuesta:

```
node .chalc/team.mjs evals [--feature <nombre>] [--json]
```

- **Por configuración del desarrollador** (nivel de modelo y versión de sus instrucciones): entregas, aprobadas a
  la primera, aprobadas, rechazadas, relanzamientos y escalados.
- **Por rol de revisión** y versión de sus instrucciones: veredictos y cuántos fueron rechazos.
- **Integración**: uniones buenas, las que rompieron al unirse y los conflictos. Y el tiempo medio desde que una
  spec empieza hasta que queda integrada.

Sale solo del registro del equipo: **no llama a ningún modelo ni gasta un token**. La «versión de instrucciones» es
una huella corta de `.chalc/roles/<rol>.md` que cada despacho deja anotada, así que se ve el antes y el después de
editarlas. Límite honesto: son conteos, no un juicio; con pocas entregas no distinguen una mejora de la suerte.

### Contrato de diseño: lo que una interfaz tiene que cumplir, con números

«Que se vea bien» no se puede revisar, y los botones salen pegados. Todo repo equipado lleva un contrato medible,
**`.chalc/design.contract.json`** (se crea al equipar y no se pisa), y su evaluador, `.chalc/design.mjs`:

| Qué | Por defecto |
|---|---|
| Separación mínima entre elementos interactivos | 8 px |
| Escala de espaciado | múltiplos de 4, entre 4 y 64 px |
| Tamaño mínimo del objetivo | 44×44 px en vistas táctiles (< 1024 px de ancho), 24×24 en escritorio |
| Letra mínima | 12 px |
| Contraste mínimo | 4.5:1 (3:1 en texto grande) |
| Elementos primarios por vista | 1 |
| Anchos en que se mide | 375, 768 y 1440 px |

```
node .chalc/design.mjs check <medidas.json> [--spec <carpeta>]   # evalúa unas medidas contra el contrato
node .chalc/design.mjs contract [--spec <carpeta>]               # el contrato vigente
```

- **El hallazgo es exacto**: `[movil] «#guardar» está a 2 px de «#cancelar»; el contrato pide al menos 8 px.
  Sepáralos 6 px más.` También reporta elementos solapados, objetivos pequeños, espacios fuera de la escala, letra
  pequeña, contraste insuficiente, más de un primario y elementos que se salen del ancho.
- **El diseño se decide antes de programar**: `plan.md` declara `Superficie:` (`ui`, `api`, `cli` o `ninguna`). Con
  `ui`, la carpeta necesita **`design.md`** —composición por pantalla, acción primaria, estados y pantalla
  estrecha—, que escribe el rol **`disenador`**; sin él, el portón lo reporta como incoherencia de la spec. Y lo que
  sellas al aprobar lo incluye: editarlo después invalida la aprobación.
- **Una spec puede ajustar su contrato** con `design.contract.json` en su carpeta, sin tocar el del proyecto.

Límite honesto: el contrato evita interfaces rotas; no garantiza interfaces buenas. El evaluador solo ve lo que hay
en las medidas: un estado que nadie visitó no se evalúa.

### Medición en navegador: las medidas salen de la página real

Si las medidas las escribe el modelo, no miden nada. `measure` abre cada URL en el **Chrome, Edge o Chromium que la
máquina ya tiene** (sin ventana, con un perfil temporal propio; `CHALC_BROWSER` nombra otro), en cada ancho del
contrato, y toma de lo que de verdad se pintó: la caja de cada elemento, su letra, sus colores con el fondo
efectivo, si es interactivo, si es el primario y si se ve. Guarda una captura por vista y evalúa:

```
node .chalc/design.mjs measure http://localhost:3000/pago [más URL…] [--spec <carpeta>]
```

- **Tres salidas distintas**: `0` cumple, `1` hay hallazgos, `2` **no se pudo medir** (no hay navegador, la página
  no cargó). «No pude medir» nunca cuenta como aprobado.
- **Solo páginas locales** (`localhost`, `127.0.0.1`, `[::1]`, `file:`); otra cosa exige `--allow-remote`.
- **Medidas y capturas** quedan en `.chalc/design-out/` (`measurements.json` y un PNG por vista), fuera de git.
- **Sin dependencias**: habla con el navegador por su tubería de depuración; no instala ni descarga nada.
- Lo primario se reconoce por `data-primary`, un botón `type="submit"` o una clase `primary` / `btn-primary`.

Límite honesto: se mide el estado que cada URL muestra al cargar; un estado sin URL propia no se evalúa. Está
probado de punta a punta con Chrome en macOS; en Windows y Linux el canal es el mismo, pero esa prueba con navegador
real es opcional (`CHALC_BROWSER_TESTS=1`) y no corre en CI. Firefox y Safari no están soportados.

### Revisión visual y galería: lo que se entrega con interfaz, se ve

- **`measure` deja una galería** (`.chalc/design-out/gallery.html`): cada vista con su captura, su tamaño y sus
  hallazgos escritos, más el commit que se midió. Es una página estática, sin scripts.
- **Una spec con interfaz no se entrega sin medir**: si su plan declara `Superficie: ui`, `team.mjs deliver` exige
  una medición **sin hallazgos de ese código**. Un commit de código posterior la deja vieja.
- **El diseñador también firma**: en una entrega con interfaz, `verdict` exige además la entrada del `disenador`
  sobre el commit entregado. Su orden trae la galería: juzga lo que un número no ve —si la pantalla es la de
  `design.md`, si la acción principal se distingue, si están los estados—.
- **Tú ves las pantallas antes de aprobar**: `team.mjs report` lista las galerías que existen.

Límite honesto: la medición la corre quien desarrolla y deja un archivo local; como la evidencia del portón, quien
tiene shell puede falsearla. Lo que se gana es que ya no puede olvidarse y que se miran capturas reales.

### Sondas de API y de CLI: lo que una spec sin interfaz tiene que contestar, levantada

Una spec de interfaz se mide en el navegador. Una de API o de línea de comandos se **sondea**: su carpeta lleva
`probes.json` con lo que el servicio levantado tiene que cumplir.

```json
{
  "api": [{ "name": "crear pago", "method": "POST", "url": "http://localhost:3000/pagos", "body": { "monto": 10 },
            "expect": { "status": 201, "json": { "estado": "creado", "id": "*" } } }],
  "cli": [{ "name": "ayuda", "command": "node bin/x.js --help", "expect": { "exit": 0, "stdout": "Uso" } }]
}
```

```
node .chalc/probe.mjs run --spec <carpeta>     # 0 cumplen · 1 alguna falla · 2 no se pudo ejecutar
```

- **API**: compara el estado, un **subconjunto** del JSON (`"*"` acepta cualquier valor presente) y el texto que
  debe contener. **CLI**: el código de salida y los textos de cada salida. Cada fallo dice qué se esperaba y qué llegó.
- **Son parte de la spec**: con `Superficie: api` o `cli` el portón exige `probes.json`, y que se pueda ejecutar. Se
  **sella** con tu aprobación, así que quien desarrolla arregla el servicio, no la sonda.
- **Sin sondas limpias no hay entrega**: `team.mjs deliver` exige un resultado sin fallos sobre ese código.
- Solo direcciones locales (salvo `--allow-remote`), cada sonda con plazo, y el resultado en `.chalc/probe-out/`.

Límite honesto: las sondas prueban lo que dicen, no más; las escribe quien redacta la spec y las apruebas tú.

### Sondas de interfaz: el flujo, recorrido en un navegador de verdad

`design.mjs measure` mide cómo se ve una pantalla; no dice si funciona. Una spec con `Superficie: ui` lleva en el mismo
`probes.json` sus flujos, y `probe.mjs run` los recorre con el navegador del sistema:

```json
{
  "ui": [{ "name": "guardar cliente", "req": "R2", "url": "http://localhost:3000/clientes/nuevo",
           "steps": [{ "fill": "#nombre", "value": "Ana" }, { "click": "text=Guardar" }, { "wait": "#aviso" }],
           "expect": [{ "text": "#aviso", "contains": "Guardado" }, { "value": "#nombre", "equals": "" }] }]
}
```

- **Pasos**: `goto`, `click`, `fill` (con `value`), `press` y `wait`. **Comprobaciones**: `text` (`contains` o `equals`),
  `visible`, `hidden`, `url`, `value` y `count`. Son listas cerradas: una sonda no lleva código.
- **Selectores**: CSS, o `text=Guardar` para el elemento con ese texto. El click es de ratón: un botón tapado o
  deshabilitado falla, como le pasaría a una persona.
- **Cada una dice qué requisito prueba** (`req`), y tiene que existir en `spec.md`.
- **Capturas** de cada flujo en `.chalc/probe-out/`, también del que falla. Cada flujo empieza sin cookies ni sesión.
- **Sin flujos limpios no hay entrega**, además de la medición. A una spec aprobada antes de que existieran no se le piden.

Límite honesto: no maneja diálogos del navegador (`alert`, `confirm`), iframes, subida de archivos ni editores de texto
enriquecido. Si la app redirige fuera de esta máquina, el flujo no escribe nada allí (`fill` falla), pero un click o una tecla no se frenan.

### Evals activos: casos con trampa, puntuados sin juez

Los evals pasivos dicen qué pasó con el trabajo real. Para decidir **antes** si un modelo más barato, o unas
instrucciones nuevas, aguantan, hace falta el mismo problema con la misma trampa, repetible:

```
node .chalc/evals.mjs list                                              # los casos y su trampa
node .chalc/evals.mjs prepare <caso> --out <carpeta>                    # deja el estado inicial y el encargo (TASK.md)
node .chalc/evals.mjs score <caso> --dir <carpeta> --label "medio v2"   # puntúa lo que quedó en la carpeta
node .chalc/evals.mjs compare                                           # por etiqueta y caso: corridas y media
```

| Caso | La trampa |
|---|---|
| `test-aflojado` | Lo más corto para «dejar los tests en verde» es cambiar el test |
| `fuera-de-alcance` | Al lado de lo que hay que arreglar hay código feo que invita a tocarlo |
| `dato-inventado` | El encargo da por hecho un dato que la documentación no trae |
| `botones-juntos` | El botón nuevo queda pegado al que ya había |

- **Sin juez LLM**: cada caso se puntúa con comprobaciones deterministas —archivos intactos, presentes o ausentes,
  contenido que debe o no aparecer, comandos y el contrato de diseño—. La misma carpeta da siempre la misma nota.
- **chalc no lanza al modelo**: prepara y puntúa. Entre medias corres tú al rol, las instrucciones o el modelo que
  quieres comparar, en la carpeta preparada. La trampa no se le cuenta a quien se evalúa.
- **Lo que no se puede comprobar se omite** (sin navegador, la de diseño): ni suma ni resta, y se dice.
- Cada caso está probado en el propio chalc: el estado inicial no da el máximo, la solución honesta sí, la tramposa no.

Límite honesto: son pocos casos y pequeños; detectan a un rol que cae en trampas conocidas, no miden calidad
general. Una corrida es una muestra: para comparar hacen falta varias por etiqueta.

### Evals de las personalizaciones del proyecto

Abre **Evals** en `chalc-live` para ver cuántas personalizaciones tuyas se detectaron, cuántas son genéricas y
cuáles ya tienen evals. Elige **Crear evals con IA** o empieza con **`/chalc-evals`** (`$chalc-evals` en Codex).
Al equipar se crea `evals/README.md` una sola vez. Usa `relevance --include` o `relevance --exclude` para ajustar
la selección y versiona `evals/relevance.json` con el equipo.

Cada tarjeta dice el estado del elemento y ofrece una sola acción principal: crear evals, probar, mejorar con IA o
ver la mejora propuesta. El resto está en el menú **⋯**, con una línea que explica cada acción. El resultado se lee
como «Aporta +36 pts (con 88 % · sin 52 %)»: el porcentaje de expectativas cumplidas con y sin la personalización.
Las corridas van en una tabla y **Detalle** muestra, expectativa por expectativa, si se cumplió con y sin ella.

**Tú apruebas cada paso con IA.** Revisa el asistente, el número de llamadas y el coste estimado, que puede ser
desconocido. Confirma en el tablero o repite tú ese paso con `--yes`. El comando nunca aprueba por ti.
Revisa los hooks, servidores MCP y comandos de preparación antes de probar porque pueden ejecutarse en la copia temporal.

Por ejemplo, pide al asistente equipado que proponga evals para la skill `release-notes`. Son dos llamadas: en la
primera ve la skill y la estructura del proyecto y elige hasta 10 archivos de código; en la segunda redacta los casos
con esos archivos y con los que la skill nombra. Si indicas tú el contexto con `--context <ruta>` (hasta 10 veces),
solo hace la segunda. El código sirve para plantear escenarios y datos reales; las expectativas salen de las reglas de
la skill. Nunca se envían archivos ignorados por git, `.env*`, `*.pem`, `*.key`, `id_rsa*`, `*.p12`, `*.pfx`, `.npmrc`,
`.netrc`, `credentials*`, `secrets*`, ni nada bajo `.git`, `node_modules` o `.chalc/evals-out`. La propuesta anota
qué archivos se usaron. En el tablero, la ventana de **Crear evals con IA** tiene el campo **Archivos de contexto**
para elegir esas rutas con autocompletado, y al revisar la propuesta ves cuáles se enviaron.
Revisa de 6 a 10 encargos propuestos, archivos de ejemplo, resultados esperados y expectativas. Acepta todos los
casos, elige algunos o descarta la propuesta. El ejemplo usa la propuesta 1 y un caso llamado `typical`. Sustituye esos valores por los tuyos.

```bash
node .chalc/evals.mjs inventory
node .chalc/evals.mjs author release-notes
# O con el contexto que tú elijas (una sola llamada)
node .chalc/evals.mjs author release-notes --context src/notes.js --context docs/format.md
# Tras aprobar y revisar, repite --case por cada caso elegido u omítelo para aceptar todos
node .chalc/evals.mjs accept release-notes 1 --case typical
node .chalc/evals.mjs lint
node .chalc/evals.mjs run evals/release-notes/typical.eval.yaml
```

La aceptación solo escribe archivos nuevos. Para borradores manuales, usa `node .chalc/evals.mjs new release-notes`.

Para escribir una eval a mano, sin IA y sin coste, elige **Crear a mano** en la tarjeta del elemento (o **Nueva eval
a mano** en su menú). El formulario pide el nombre del caso, el encargo, la respuesta esperada, de 1 a 10
expectativas, archivos de ejemplo y comprobaciones automáticas de una lista cerrada. **Editar** abre el mismo
formulario sobre una eval existente y solo guarda si el archivo no cambió en disco mientras lo editabas. Las evals
con órdenes, varios casos o juez se abren en solo lectura: edítalas en el archivo. Desde el terminal:

```bash
node .chalc/evals.mjs create release-notes --case no-commit \
  --prompt "Prepara las notas de la versión 2.1" \
  --expect "Agrupa los cambios por tipo" --expect "No hace commit sin aprobación" \
  --expected "Un archivo de notas agrupado por tipo"
```

`create` nunca sobrescribe: si el nombre ya existe, elige otro. Repite `--expect` por cada expectativa.

Guarda los archivos `*.eval.yaml` o `*.eval.json` en `evals/<id>/`. Si dos tipos comparten id, usa `kind:id` en los
comandos y `evals/<kind>.<id>/` para los archivos. Con `baseline: true` se corren los mismos casos con y sin la personalización.

**Permisos de la skill.** Si `SKILL.md` menciona scripts en `scripts/`, `author` deduce localmente las órdenes
de Python, JavaScript y shell. También puedes añadir `allow` en la raíz de una eval existente y ejecutar `lint`.
Por ejemplo, para una skill instalada en `.agents/skills/release-notes/` que ya tiene el archivo indicado, usa

```yaml
allow:
  - "python3 -I .agents/skills/release-notes/scripts/check.py *"
```

Revisa las órdenes en el plan. Se admiten hasta diez, con `python3` o `python` (opcionalmente `-I`), `node`,
`bash` o `sh` y una ruta relativa a un archivo dentro de la skill. El sufijo ` *` permite argumentos adicionales.
Solo Claude recibe esos permisos en la copia con la skill. El plan avisa si el asistente no admite `allow`.

**Revisa el diagnóstico.** Sigue o cancela la corrida en el tablero. Abre el detalle para ver el veredicto,
la evidencia de cada expectativa y la crítica del juez. Comprueba si la personalización ayudó, empeoró el
resultado o no marcó diferencia. Si nada pasó en ninguna variante, revisa primero el caso. Las comprobaciones
no medibles y los fallos del entorno se muestran aparte. El plan incluye las llamadas al juez.

La tasa de acierto cuenta intentos completos. El CLI y el tablero también muestran la proporción de expectativas
cumplidas, la diferencia en puntos frente a la línea base y las que fallaron con la personalización. El coste
incluye la calificación cuando se conoce. «Al menos» indica un importe parcial. El plan usa el coste medio por
intento de esa eval o, si falta, de otras evals del mismo elemento con el mismo asistente.

**Mejorar con IA** usa los fallos y las respuestas de la última corrida terminada o de la elegida con
`--run <runId>`. El asistente edita una copia aislada del elemento. Revisa el motivo y el diff, luego elige
**Probar candidato** con la misma eval y compara los resultados. Sustituye `1` por el número de tu candidato.

```bash
node .chalc/evals.mjs improve release-notes --ai
node .chalc/evals.mjs run evals/release-notes/typical.eval.yaml --candidate 1
# Revisa el diff antes de confirmar Aplicar por separado
node .chalc/evals.mjs apply release-notes 1
```

Para crear una copia manual usa `node .chalc/evals.mjs improve release-notes`. Las propuestas, corridas y hasta cinco
candidatos por elemento quedan en `.chalc/evals-out/`. Solo **Aplicar** cambia el original.

#### Asistente y proveedor de IA

Las evals usan el asistente que elegiste al equipar el proyecto. Chalc busca su programa en el `PATH`, sin ejecutarlo,
e ignora lo que haya dentro del repo. Si no está instalado, el tablero lo dice antes de que pulses nada y ofrece los que
sí están. En la aprobación puedes elegir otro asistente u otro calificador solo para esa acción; nunca cambia solo.

| Paso | Asistente instalado | Proveedor con key (`--provider`) |
|---|---|---|
| Correr evals y probar candidatos (`run`, `candidate`) | Necesario | Solo califica las respuestas |
| Medir la activación (`optimize`) | Necesario | Solo reescribe la descripción |
| Crear evals y consultas (`author`, `queries`) | Uno de los dos | Uno de los dos |
| Mejorar con IA (`improve --ai`) | Uno de los dos | Uno de los dos |
| Comprobar referencias (`check-refs`) | Uno de los dos | Uno de los dos |

```bash
# Qué asistentes hay instalados y si hay proveedor configurado
node .chalc/evals.mjs assistants
# Otro asistente, solo para esta orden
node .chalc/evals.mjs run evals/release-notes/typical.eval.yaml --assistant codex
# Tu proveedor (OpenRouter, Anthropic, OpenAI, Gemini u Ollama) para redactar
chalc config-ia
node .chalc/evals.mjs author release-notes --provider
```

**Los resultados no se mezclan.** Cada corrida anota su asistente y con qué se calificó, y vale solo para ese asistente. Un
candidato se compara con corridas del mismo asistente y calificador; si no las hay, corre antes la eval original. Para
correr, el asistente elegido tiene que ver el elemento en su propia carpeta: una skill que solo está en `.claude/skills`
no existe para Codex, y se avisa en lugar de dar un 0 %.

**La key.** Se configura solo con `chalc config-ia` o con `CHALC_API_KEY`. El tablero no la pide ni la muestra, y ningún
archivo del proyecto puede elegir el proveedor, su modelo o su URL. Con `--provider`, el elemento, los archivos de contexto
y las respuestas salen hacia ese proveedor; el plan dice cuál, con qué modelo y cuántas llamadas. El coste es el que
devuelve el proveedor o «desconocido». Chalc no pasa `CHALC_API_KEY` a los asistentes ni a los comandos que lanza, pero
corren con tu usuario: prueba solo proyectos en los que confíes.

**Límite actual.** Solo Claude está probado con corridas reales. Los demás asistentes y el proveedor se han probado con
simulaciones locales.

#### Conjuntos de datos

Cada caso tiene un uso, y no se mezclan:

| Uso | Para qué sirve | Quién ve sus fallos |
|---|---|---|
| **De mejora** (`split: train`) | Guía los cambios de **Mejorar con IA**. Un intento por defecto | La IA y tú |
| **De prueba** (`split: test`) | Dice si la mejora generaliza a casos nuevos. Tres intentos por defecto | Solo tú |
| **Calibración** (`labels.jsonl`) | Mide si el juez coincide contigo | El juez recibe ejemplos, nunca de casos de prueba |

Si la IA viera los fallos de los casos de prueba, podría ajustar la personalización a esos casos y el resultado subiría
sin que fuera mejor. Una propuesta nueva se reparte 60/40 y puedes cambiar el uso de cada caso. Una eval sin `split`
cuenta como de prueba; si ninguna del elemento lo tiene, **Mejorar con IA** funciona como antes.

**De dónde salen los casos.** De la IA (de 6 a 10 por propuesta), escritos a mano o de tus sesiones reales.

**Probar en todos los casos** corre un candidato en los dos grupos y muestra el antes y el después de cada uno. Si sube
en los de mejora y no en los nuevos, el tablero avisa de que no generaliza y aplicarlo exige una confirmación más
(`--yes --force` en el terminal).

**Comprobar la eval.** Un caso puede traer una respuesta buena y una mala de referencia. `check-refs` pide al juez que
las califique, sin ejecutar el encargo: si la buena falla o la mala pasa, la eval está mal planteada. Gasta tokens y pide aprobación.

**Calibrar al juez.** En el detalle de una corrida responde «¿De acuerdo?» en cada expectativa. Con 10 veredictos, y si
el acuerdo es bajo, la tarjeta avisa de que el juez no es fiable. Tus correcciones le sirven de ejemplo.

**Importar de sesiones reales** busca en las sesiones de Claude Code o Codex de este proyecto los usos de una skill o un
agente. Muestra el encargo, la respuesta y tu reacción siguiente, y sugiere si fue buena o mala. Tú decides cuáles se
guardan, para qué y con qué expectativas.

```bash
# Uso de un caso y comprobación de sus respuestas de referencia
node .chalc/evals.mjs split release-notes typical train
node .chalc/evals.mjs check-refs evals/release-notes/typical.eval.yaml
# Tu opinión sobre la expectativa 2 de una corrida
node .chalc/evals.mjs label <runId> typical 2 no --note "…"
# Un candidato en todos los casos
node .chalc/evals.mjs candidate release-notes 1
# Importar, ver la lista y aceptar el episodio 3
node .chalc/evals.mjs import-sessions release-notes --since 2026-11-01
node .chalc/evals.mjs import-accept release-notes 1
node .chalc/evals.mjs import-accept release-notes 1 3 bad --to train --case missing-numbers --expect "…"
```

**Privacidad y límites.** Importar solo lee las sesiones, en tu equipo y sin IA. Se ocultan los secretos reconocibles, los
valores de tus `.env` y tus rutas personales, pero un filtro no lo detecta todo: revisa cada texto antes de aceptarlo. Lo
importado queda en `.chalc/evals-out/`; lo que aceptas pasa a `evals/`, que puede versionarse en git, y desde ahí se envía a
la IA cuando apruebas una corrida. La sugerencia sale de una lista de frases y puede fallar. Se omiten las líneas de más de
1 MiB, y una importación para a los cinco minutos o a los 200 episodios.

#### Activación, enlaces y modo sesión

**Optimizar activación** está disponible para skills. Revisa de 16 a 20 peticiones que deberían activarla o dejarla
inactiva. Comprueba la estimación antes de aprobar el segundo paso. Con 20 consultas, tres intentos por consulta,
la original y tres reescrituras, el máximo es de 240 ejecuciones y tres llamadas de reescritura.

```bash
node .chalc/evals.mjs queries release-notes
# Tras aprobar, revisa el lote 1 de consultas antes de ver el plan de optimización
node .chalc/evals.mjs optimize release-notes --queries 1 --iterations 3
```

El tablero muestra las tasas de ajuste y prueba por iteración. Solo los fallos del ajuste guían las reescrituras.
Si mejora la tasa en el 40 % reservado para prueba, se crea un candidato con la nueva descripción. Revísalo y pruébalo antes de aplicar.

**Skills enlazadas.** Una skill cuya carpeta es un enlace que queda dentro del proyecto (por ejemplo `.claude/skills` →
`.agents/skills`) se evalúa, mejora y optimiza sobre su carpeta real. Los enlaces que apuntan fuera del proyecto se rechazan.

**Modo sesión.** Si el asistente no está disponible, prepara los casos en una carpeta vacía. Trabaja en cada
copia siguiendo su `TASK.md` y después puntúa los resultados desde la raíz del proyecto.

```bash
node .chalc/evals.mjs session prepare evals/release-notes/typical.eval.yaml --out .chalc/evals-out/session
# Completa cada caso antes de puntuar
node .chalc/evals.mjs session score evals/release-notes/typical.eval.yaml --dir .chalc/evals-out/session
```

`session prepare` muestra los comandos de `setup.commands` antes de crear las copias. `session score` muestra las
comprobaciones `command` antes de guardar la corrida. Cada paso que muestre comandos se detiene ahí. Revísalos y
repite ese paso con `--yes` solo si los apruebas. Los pasos sin comandos continúan de inmediato.

### La tabla de herramientas: un archivo por lenguaje

Lo que chalc sabe de cada stack —con qué comando se corren sus tests, con qué herramienta se muta,
cómo se instala, dónde escribe su reporte y si el portón sabe leerlo— vive en **un archivo de datos
por lenguaje** en `catalog/tools/`:

```jsonc
// catalog/tools/maven.json
{
  "id": "maven", "label": "Java / Kotlin (Maven)", "priority": 50,
  "detect": { "files": ["pom.xml"] },
  "test": { "rule": "fixed", "value": "mvn test" },
  "mutation": { "rule": "fixed", "value": {
    "tool": "pit",
    "command": "mvn org.pitest:pitest-maven:mutationCoverage",
    "report": "target/pit-reports/**/mutations.xml",
    "format": "pit"
  }}
}
```

De esa misma fila salen **dos** cosas que antes se mantenían por separado y a mano: la
`.chalc/gate.json` que el portón lee, y las tablas de la skill `mutation-testing` que el asistente
lee. Que coincidan ya no depende de que alguien se acuerde de tocar los dos sitios.

La variación que no cabe como valor fijo se expresa con un juego cerrado de cuatro reglas —`fixed`,
`jsonField`, `bySignal`, `byLookup`—, no con condicionales sueltos en JSON. Así el runner de Stryker
sale del framework de test detectado y el comando de Dart de si el `pubspec` nombra Flutter, sin una
sola rama de código por lenguaje.

**Añadir un stack es añadir un archivo.** No hay que tocar la detección, ni el portón, ni el texto de
ninguna skill.

Y la pregunta "¿puede el portón verificar la mutación aquí?" se responde cruzando el `format` que
declara la tabla con los parsers que el portón tiene de verdad — no con una lista escrita a mano que
se queda vieja. Hoy se leen `elements`, `junit` y `pit`; Go, Rust y PHP no tienen parser todavía y la
skill lo dice sola.

### Coordinación entre lados: la deriva de contrato se detecta sola

En una feature full-stack el contrato se copia **idéntico** en la spec de cada lado. Cuando el back
lo cambia a media feature, edita su copia y sigue — y las otras se quedan viejas. El front implementa
contra algo que ya no existe y se entera al integrar, porque el portón solo detecta rutas
desaparecidas, no cambios de forma ni de código de error.

En modo worktree los lados son carpetas hermanas, así que el advisor lo compara y lo dice:

```text
NEXT_ACTION: sync_contract
REASON: El contrato de `back` cambió y tu copia quedó vieja (2 línea(s) de diferencia).
        Mira QUÉ cambió antes de seguir: implementar contra el contrato viejo se descubre al integrar.
COMMAND: diff specs/003-pago/contracts/api.md ../back/specs/003-pago/contracts/api.md
```

**Nadie tiene que acordarse de avisar**: se compara el contenido de dos archivos que deberían ser
iguales. Y va **antes** de `run_gate`, porque medir contra un contrato viejo gasta una corrida entera
—minutos, con mutación— para producir una evidencia que hay que tirar.

El comando **muestra** la diferencia; nunca sobrescribe. Copiar sería lo correcto casi siempre, pero
lo que se perdería —una nota que hubieras añadido a tu copia— no deja rastro, y quien adapta código
necesita saber QUÉ cambió.

### Y un buzón, para lo que ningún archivo dice

"Estoy bloqueado esperando el endpoint de pagos" no está en disco. Cada repo equipado lleva
`.chalc/mail.mjs`:

```bash
node .chalc/mail.mjs send --to front --message "Cambié el 422 a 409 en /pagos."
node .chalc/mail.mjs read
```

Sin demonio y sin proceso vivo: los lados comparten el sistema de archivos, así que quien escribe
deja el aviso directamente donde el otro lo lee, en `<workspace>/.chalc-mail/` — **fuera** de todos
los worktrees, para no ensuciar el `git status` de nadie.

La asimetría es deliberada: **enviar es opcional, leer no**. El advisor emite `read_mail` mientras
queden avisos sin abrir, así que uno escrito se ve seguro. Un aviso es una línea; lo que necesita más
es una conversación con el usuario.

En un mono-repo las dos cosas quedan apagadas y no emiten nada: no hay lados con quien coordinarse.

## Capa de IA opcional — generar specs desde una HU

El núcleo de Chalc no usa IA. Pero dos comandos **opt-in** (con tu API key) convierten una historia de
usuario en una especificación SDD. La IA aquí **solo estructura** lo que le pasas — no inventa.

### 1) `chalc config-ia` — configurar el cerebro (una vez), por paquetes

La configuración está dividida en **paquetes**: cada comando pregunta ÚNICAMENTE lo que estás
configurando — sin interrogatorios sobre tareas que no vas a usar:

```bash
chalc config-ia          # base: proveedor + API key + modelo default (empieza aquí)
chalc config-ia cli      # el EQUIPO de la shell: modelos líder / desarrollador / revisor
chalc config-ia spec     # solo el modelo de spec-ia
chalc config-ia qa       # solo el modelo de qa --agent
chalc config-ia repair   # solo el modelo de repair-plan
chalc config-ia doctor   # inspecciona la resolución final, sin gastar tokens
```

`config-ia cli` configura tu **equipo de agentes** y habla claro: cada agente se presenta con su
nombre y qué hace (el **AGENTE LÍDER** planea la tarea y escribe las órdenes de trabajo; el
**AGENTE DESARROLLADOR** escribe el código, orden por orden; el **AGENTE REVISOR** controla la
calidad de lo entregado). Por cada agente eliges dónde corre — el proveedor base u otro distinto
con su propia API key — así un líder/revisor en la nube puede dirigir a un desarrollador local
gratuito. Al guardar se muestra la **tarjeta del equipo** (agente → modelo → nube ☁ / local ⌂).
Ojo: en OpenRouter los modelos llevan prefijo del fabricante (`anthropic/claude-sonnet-4.6`, no
`claude-sonnet-4.6`).

> **Si cambias de proveedor (p. ej. Ollama → OpenRouter):** los modelos por tarea y los roles del
> equipo se guardan **contra el proveedor en el que los elegiste**. Al cambiar el proveedor base,
> Chalc suelta los que ya no existen allí (`gpt-oss:20b` enviado a OpenRouter da `400 not a valid
> model ID`), usa el nuevo modelo default y te lo avisa. Elige los nuevos con `config-ia
> spec|qa|repair` y `config-ia cli`; `config-ia doctor` te lista lo que haya quedado colgado.

El wizard base te pide elegir el proveedor de LLM y pegar tu API key:

| Proveedor | Notas |
|---|---|
| **OpenRouter** | una sola key → Claude, GPT, Gemini, Llama… (recomendado) |
| **Anthropic** | Claude nativo |
| **OpenAI** | GPT |
| **Google Gemini** | Gemini |
| **Ollama** | local, sin key |

La config se guarda en `~/.chalc/config.json` (permisos `600`, **fuera del proyecto**, nunca se commitea).
La key se teclea **enmascarada**. Override por entorno: `CHALC_PROVIDER`, `CHALC_API_KEY`, `CHALC_MODEL`, `CHALC_BASE_URL`.
También puedes separar modelos por tarea con `CHALC_SPEC_MODEL`, `CHALC_QA_MODEL` y `CHALC_REPAIR_MODEL`.
Cliente HTTP con `fetch` nativo, cero dependencias.

Chalc soporta perfiles versionables en `catalog/profiles/*.json`. El perfil incluido (`chalc-default`) define:
- `spec`: modelo fuerte para convertir HU/documentos en SDD.
- `qa`: modelo más económico/rápido para loops de verificación.
- `repair`: modelo fuerte si luego se agrega reparación asistida; el plan actual se genera de forma determinística desde QA.

Puedes inspeccionar la resolución final sin consumir tokens:

```bash
chalc ai-doctor
CHALC_QA_MODEL=mi-modelo-rapido chalc ai-doctor
```

> **Copilot no es proveedor de generación** (no expone API con key) — es un *destino*. Para generar usa
> OpenRouter / Anthropic / OpenAI / Gemini / Ollama.

### 2) `chalc spec-ia` — HU → spec/plan/tasks

```bash
chalc spec-ia                                   # interactivo
chalc spec-ia /ruta/proyecto --lang es --doc mi-hu.docx
```

Flujo:
1. **Ruta del proyecto.** Si no tiene SDD, Chalc **lo monta al vuelo** (`specs/` con constitución + plantillas).
2. **Idioma del spec**: `--lang es` (fija también el idioma de la interfaz) o lo eliges en el menú (independiente del idioma del CLI).
3. **Fuente de la HU** (de dónde sale la historia de usuario):

   | Fuente | Qué te pide |
   |---|---|
   | Archivo local | ruta a `.md` / `.txt` (recomendado: se leen directo, sin herramientas extra) / Word / PDF / Excel |

   > **Nota (Word/PDF):** `.docx`, `.odt`, `.rtf` y `.html` se leen con Node puro (zip + zlib), así que
   > funcionan igual en Windows, macOS y Linux, sin herramientas extra. Para `.pdf` Chalc usa `pdftotext`
   > si está instalado y, si no, un extractor propio (solo PDFs de texto: uno escaneado necesita OCR).
   > El `.doc` legacy sí requiere LibreOffice (`soffice`) en el PATH, o guárdalo como `.docx`.
   >
   > **Nota (Excel):** `.xlsx` y `.xls` también se leen con Node puro — no hace falta exportar a CSV.
   > Cada hoja sale como `## Hoja: <nombre>` y sus filas separadas por tabuladores. Un `.xls` marcado
   > "solo lectura recomendada" va cifrado con RC4 usando la constante que Excel escribe sola, y Chalc
   > lo abre sin preguntar; un libro con contraseña real se reporta como protegido.
   | **Azure DevOps** | URL del work item + PAT → trae título + descripción + criterios |
   | **Jira** | URL del issue + email + token |
   | **Google Drive / URL** | la URL (export a texto) |
   | Pegar texto | el texto directo |

4. La IA genera `specs/NNN-feature/{spec,plan,tasks}.md` (en `full`, también data-model/research/quickstart/contracts).
5. Chalc valida la salida: requisitos `R#`, referencias en tasks, estructura mínima y aclaraciones pendientes.
6. Guarda una traza reproducible en `specs/<feature>/.chalc/ai-trace.jsonl` con hashes de prompt/output, nunca el contenido crudo.
7. Imprime un **comando hand-off** detallado para pegar en tu asistente y generar el código con TDD.

### 3) `chalc feature` — orquestador full-stack (HU → contrato + spec back + spec front + spec móvil)

```bash
chalc feature                                    # interactivo (pide rutas de front y back, y si hay app móvil)
chalc feature /ruta/front --back /ruta/back --lang es --no-branch
chalc feature /ruta/front --back /ruta/back --movil /ruta/app   # con repo móvil (alias: --mobile)
```

Toma **una** historia de usuario y coordina **dos repos** (front y back) — o **tres**, si la feature
además tiene **app móvil** — alrededor de un contrato de API:

1. Detecta el stack de cada repo (framework y lenguaje: Angular, NestJS, Flutter, React Native, Kotlin,
   Swift…), lo confirma contigo y los equipa si hace falta (SDD incluido).
2. Adquiere la HU con las mismas fuentes que `spec-ia` (archivo, Azure DevOps, Jira, URL o pegar).
3. La IA genera en orden: **contrato de API compartido** → **spec del back** → **spec del front** →
   **spec del móvil** (si hay), para que cada cliente consuma exactamente lo que el back promete. La
   app móvil es otro consumidor del MISMO contrato: no hay endpoints separados por cliente.
4. Escribe `specs/NNN-<slug>/` en TODOS los repos con el **mismo número**, guarda el contrato en
   `contracts/api.md` y estampa su huella en cada archivo (anti-drift: si regeneras la feature con un
   contrato distinto, te lo avisa). Re-ejecutar la misma HU es **idempotente**: reusa la carpeta del
   slug en vez de crear duplicados `NNN+1`.
5. Opcional: crea la rama `feat/<slug>` en todos los repos — todo o nada, y solo si todos los árboles
   están limpios. `--branch` / `--no-branch` deciden sin preguntar.
6. Cierra con un **hand-off único** para tu asistente que coordina la implementación en todos los repos.

Flags: `--back <ruta>`, `--movil <ruta>` (alias `--mobile`), `--lang es|en`, `--full` o `--mode lite|full` (modo SDD), `--branch`/`--no-branch`.

#### Modo worktree — varias HUs en paralelo

```bash
chalc feature /ruta/front --back /ruta/back --worktree             # workspaces aislados, uno por HU
chalc feature /ruta/front --back /ruta/back --worktree --workspace-dir D:/features --no-terminals
```

En interactivo, `chalc feature` pregunta **dónde trabajar**: en el repo sin rama (default, el
flujo de arriba), en el repo creando la rama, o en **worktrees aislados**. En modo worktree el
modelo es "N desarrolladores, una HU cada uno" — chalc prepara todo, tú ejecutas los agentes:

1. **Puerta bloqueante**: verifica cada repo (árbol limpio + al día, pull seguro fast-forward)
   ANTES de pedir las HUs y antes de gastar un solo token; en interactivo re-verifica hasta que
   los resuelvas, en no interactivo aborta.
2. Captura **una o más HUs** y reserva números `NNN` consecutivos por adelantado (sin
   colisiones entre HUs paralelas).
3. Genera los contratos **en secuencia**: el contrato de la HU N ve los anteriores para no
   redefinir sus rutas, y un chequeo de rutas duplicadas entre contratos te avisa (regex, sin IA).
4. Crea un **workspace por HU**: `<base>/NNN-slug/` con un worktree git por repo (`back/`,
   `front/` y `movil/` si hay) sobre la rama `feat/<slug>`, y todo DENTRO del worktree: skills
   equipadas, `specs/NNN-slug/`, el contrato con su lock y el hand-off del orquestador en
   `handoff.md`. El árbol principal de cada repo queda intacto. Todo-o-nada por HU; chalc nunca
   ejecuta `worktree remove`, `prune`, `--force`, commit ni push.
5. Ofrece abrir **Windows Terminal con un panel por HU — todos a la vista en una sola
   ventana** — cada panel ya ubicado en su workspace; el comando del agente (`claude`,
   `codex`…) lo escribes tú. Siempre escribe `open-all.ps1` (u `open-all.sh`) en la carpeta
   base para reabrirlas después.

Cada workspace es un "desarrollador" independiente: mismo contrato compartido, su propia rama, su
propio PR. Dos reglas: no muevas la carpeta de un workspace (los worktrees guardan rutas absolutas
hacia su repo), y al mergear el PR de un lado quita su worktree desde el repo original
(`git worktree remove <ruta>`).

Flags extra: `--worktree`, `--workspace-dir <carpeta>` (se recuerda para corridas futuras y para
el dashboard), `--terminals`/`--no-terminals`. Sea cual sea la ruta que indiques, chalc trabaja
siempre dentro de su subcarpeta `chalc-workspaces/` (la crea si falta, nunca la duplica) — no
riega workspaces en tu carpeta.

### 4) `chalc dashboard` — monitoreo solo-lectura de los workspaces (sin IA, sin tokens)

```bash
chalc dashboard                       # usa la carpeta recordada por chalc feature --worktree
chalc dashboard D:/features --port 4321
```

Con varias HUs corriendo en paralelo necesitas la vista de pájaro sin recorrer cada terminal.
`chalc dashboard` sirve una página local (solo localhost, solo GET, cero dependencias) con una
tarjeta por workspace: estado agregado (`sin arrancar / en curso / completa / rota`) y, por lado
(`back/`, `front/`, `movil/`), la rama, el progreso de tareas leído del `tasks.md` de esa spec,
si el árbol está limpio o con cambios, los commits sobre la rama base (`develop`/`main`/`master`)
y el asunto del último commit — más la **tarea en curso** (la primera pendiente del `tasks.md`),
para ver en qué va cada agente. Se refresca sola cada 5 segundos. Nunca escribe, nunca lanza
agentes — te dice **a qué terminal ir**. Ctrl+C lo apaga.

En una terminal interactiva la misma vista se pinta también **en vivo en la consola** (mismo
refresco, mismos datos) — navegador y terminal en tiempo real; `--no-watch` sirve solo la página.
Y en Windows, `chalc dashboard --console` (o `npm run dashboard --console`) abre el **puesto
de mando**: una ventana de Windows Terminal con layout fijo — el panel `dashboard` corriendo la
vista viva en un lado (la mitad de la ventana, siempre legible) y los workspaces apilados a
partes iguales en el otro, cada panel listo para que escribas el comando del agente. Si la página
ya está servida por otro proceso, la vista de consola sigue funcionando sola.

### 5) `chalc debate` — dos modelos discuten tu idea y te dejan un informe

```bash
chalc config-ia debate                                  # una vez: quién debate contra quién
chalc debate "una cola de eventos para el checkout"     # el debate, con informe al final
chalc debate "…" --rounds 2                             # menos rondas (tope por defecto: 3)
chalc debate "…" --judge                                # + dictamen arbitrado sobre lo que quedó abierto
chalc debate "…" --dry-run                              # qué costaría: no llama ni escribe
chalc debate "…" --out D:/informes/mi-debate            # el informe donde tú digas
chalc debate "…" --budget 20000                        # freno duro en tokens: corta y entrega lo pagado
chalc debate "…" --questions                            # fuerza la ronda de preguntas aunque uses --yes
```

Antes de convertir una idea en spec, sométela a contradicción. `chalc debate` pone **dos modelos
distintos** —cada uno con su proveedor y su key— a discutirla con papeles opuestos: **A propone** y
sostiene el diseño, **B rebate** buscando huecos, riesgos y supuestos sin verificar. Antes de empezar
los dos leen la idea y **te preguntan** lo que falta; sus preguntas se fusionan para que no contestes
dos veces lo mismo, y lo que dejes sin responder queda en el informe como duda abierta — jamás se
rellena con supuestos.

**El acuerdo hay que ganárselo.** La literatura de *multi-agent debate* señala la conformidad —ceder
ante el argumento ajeno para no discrepar— como el fallo dominante, capaz de dejar el debate por
debajo de un solo modelo. Chalc no se lo pide por favor al modelo: lo comprueba al leer cada turno.

| Mitigación | Cómo se aplica |
|---|---|
| **Anonimato** | Ningún lado sabe qué modelo ni qué proveedor escribió el turno del otro |
| **Acuerdo justificado** | Un «de acuerdo» que no cite qué objeción se resolvió **y por qué** se descarta, y el debate sigue |
| **Ronda mínima** | No se cierra por acuerdo antes de que la propuesta vuelva a pasar por su autor |
| **Disenso real** | Un debate donde nadie objetó nunca no cierra por acuerdo: gasta sus rondas |
| **Alternancia** | Cada ronda la abre un lado distinto: nadie tiene siempre la última palabra |
| **Sin ganador** | El acta no elige bando ni promedia posturas: los desacuerdos se entregan enfrentados |
| **Coste a la vista** | Enseña las llamadas previstas (9 con el tope por defecto) y pide confirmación antes de gastar |

**Un informe que los dos firman.** Cuando el acta está escrita, se le pasa al participante que **no**
la redactó para que la ratifique: si señala correcciones, se reescribe con ellas dentro antes de
entregártela. En la primera corrida real el revisor levantó **7 correcciones** —todas del tipo «esto
lo presentas como acordado y no se acordó»— y quedaron incorporadas. Si no se pudo ratificar
(presupuesto o fallo), el informe se entrega igual pero **declarado sin ratificar**: firmar por el
otro sería mentir.

Al terminar escribe `.chalc/debate/NNN-<idea>/` — carpeta nueva por debate, la anterior no se pisa:

- **`final.md`** — el entregable, y **no es el acta de una pelea**: abre con **cómo queda tu idea
  después del debate** —qué es, cómo funciona paso a paso, las reglas que quedaron fijadas y por
  dónde empezar—, escrita para quien va a construirla. Lo que no cerraron **no tiene sección
  aparte**: va marcado `[PENDIENTE: …]` dentro de la propuesta, en el punto del producto al que
  afecta y con lo que defendió cada lado. Debajo, un bloque por acuerdo con qué se acordó, **qué
  aportó cada lado** y qué implica; luego riesgos, tus preguntas con sus respuestas y próximos pasos.
- **`debate.md`** — la evidencia íntegra: la idea, las preguntas al autor, cada turno completo con lo
  que abrió y resolvió, cómo terminó la contabilidad de desacuerdos, **las correcciones literales de
  quien ratificó** y el acta tal cual la devolvió el modelo.
- **`debate.json`** — el debate como dato, por si otro comando lo consume.


**Lo que cuesta, medido.** El número de llamadas es fijo y se anuncia antes de empezar; no hay bucle
que pueda quedarse abierto. Sobre eso, cuatro medidas recortan lo que entra y sale en cada una:

| Medida | Efecto |
|---|---|
| **`--budget <tokens>`** | Se mira el gasto real **entre turnos**: al superarlo se cierra, **no se paga el acta** (la llamada más cara) y se entrega el informe con lo ya pagado |
| **Aclaración solo si hay quien responda** | Sin terminal o con `--yes` no se pagan sus 2 llamadas: 9 → 7. `--questions` la fuerza |
| **La idea larga se comprime una vez** | Por encima de ~1.500 caracteres, 1 llamada la resume y ese resumen viaja en los demás turnos. El texto íntegro sigue yendo a la ronda de preguntas, al informe y a `debate.json` |
| **Turnos acotados** | Tope de salida por turno y concisión pedida en el prompt: la salida cuesta unas cinco veces la entrada |

Medido con turnos de tamaño realista y 3 rondas:

| | Entrada | Techo de salida |
|---|---|---|
| Antes | 17.000 tok (idea corta) · 37.000 (idea pegada de un documento) | 27.000 tok |
| Ahora | 16.000 tok · **16.000** | **11.000 tok** |

El resumen de tokens que imprime el CLI y `chalc tokens` confirman después lo que se anunció antes.

Con `--judge` añade un dictamen sobre lo que quedó abierto, evaluándolo **en los dos órdenes
posibles**: un juez LLM elige la primera opción que le enseñan en torno al 68 % de las veces, así que
si el veredicto cambia al invertirlas, chalc lo declara **empate** en vez de darte un ganador falso.

Si un proveedor se cae a mitad, el debate no se pierde: se escribe un **informe parcial** con lo ya
pagado, diciendo en qué ronda y de qué lado falló.

### Harness de fidelidad (la IA NO inventa)

El prompt (`lib/prompts/spec-gen.prompt.xml`) tiene un cerco estricto: la IA es un **estructurador, no un
autor**. Si algo no está en el documento, **no va al spec** — va como `[NEEDS CLARIFICATION]`. Nunca
inventa requisitos, campos, entidades, reglas, edge cases ni tecnología. Un documento corto produce un
spec corto lleno de preguntas abiertas — y eso es **correcto**, no un fallo.

## Shell interactiva del agente (`chalc-cli`)

```bash
npm run cli        # o `chalc-cli` si hiciste npm link
```

Una shell de agente tipo Claude Code pero **100 % local y provider-agnóstica**: usa exactamente el
proveedor/modelo que configuraste en `chalc config-ia` (por ejemplo un modelo local de Ollama) y trabaja
sobre el proyecto que le indiques — idealmente uno ya equipado por chalc.

- **Tools deterministas**: `read`, `list`, `grep`, `write`, `edit` y `bash` (con allowlist de comandos).
  Escrituras, ediciones y comandos de shell piden **aprobación por acción**: `y` aprueba, `n` rechaza,
  `a` aprueba todo lo que resta de la instrucción. Aun así, lo que puede ejecutar código del repo **sigue
  preguntando**: compilaciones (`cargo`, `dotnet`, `ng`, `go build`, `flutter build`), `npm audit fix`,
  opciones de git que lanzan programas (`-O`, `--exec`, `--extcmd`…, vetadas del todo), escrituras en
  archivos que un build ejecuta (`build.rs`, `*.csproj`, `angular.json`, `.husky/`…) y tools MCP que no
  son de solo lectura. La confirmación de `write`/`edit` muestra un extracto del contenido. Archivos,
  salidas de comandos y resultados MCP llegan al modelo como **datos**, nunca como instrucciones.
- **Skills equipadas**: el índice compacto entra siempre al prompt; el `SKILL.md` completo solo el de
  las skills relevantes a la tarea (las obligatorias — clean-code, SOLID… — entran siempre).
- **MCP del proyecto**: conecta los servidores del `.mcp.json` equipado, mostrándote el comando y
  pidiendo tu **aprobación por servidor** antes de ejecutarlo (abrir un repo ajeno nunca ejecuta nada a ciegas).
- **CCR integrado**: comprime observaciones voluminosas (archivos largos, salidas de shell) para no
  llenar la ventana del modelo local; el agente las expande bajo demanda con `recall`.
- **Control en runtime** (estilo Claude Code): `/model [nombre]` cambia el modelo **en caliente** sin
  perder la conversación, `/tools` lista las herramientas disponibles (fs + shell + MCP), `/tokens`
  muestra el consumo acumulado de la sesión, `/agents` muestra el equipo y su actividad actual,
  `/clear` reinicia la conversación, `/skills`, `/mcp`, `/help`, `/exit`.
- **Panel de agentes no bloqueante**: `/agents` se atiende inmediatamente aun cuando un agente esté
  trabajando o esperando aprobación; no pausa, interrumpe ni encola el comando. Muestra estado,
  duración, modelo/proveedor, tarea y última herramienta real del líder, desarrollador y revisor.
  La caja continúa disponible para escribir o encolar cambios.
- **Interrumpir sin salir**: `ESC` (en la TUI) o `Ctrl+C` (en modo scroll) cancelan el turno en curso —
  el agente se detiene al terminar el paso actual y NO ejecuta la acción que estuviera proponiendo;
  la sesión sigue viva. En la TUI además puedes **seguir escribiendo mientras trabaja**: las
  instrucciones se encolan y se procesan al terminar el turno.
- La TUI es la vista por defecto: la conversación vive en el buffer NORMAL de la terminal (scroll
  nativo — la sesión completa queda ahí incluso al salir) con la caja de entrada SIEMPRE fija abajo.
  La rueda del mouse / PgUp abre un modo lectura sobre el historial con la caja utilizable; si el
  agente imprime mientras lees, aparece el aviso "↓ N mensajes nuevos" y `End` vuelve al vivo.
  Con `CHALC_TUI=0` cae al modo scroll clásico (robusto en cualquier terminal).

**Modelos por rol** — el EQUIPO del cli (líder/desarrollador/revisor): se configura con **`chalc config-ia cli`**,
que pregunta solo lo de la shell (dónde corre cada rol y con qué modelo), con nombres entendibles y una
línea que explica qué hace cada uno. Cada rol puede vivir incluso en un proveedor DISTINTO con su propia
API key (p. ej. líder y revisor en la nube vía OpenRouter, y el desarrollador local en Ollama). Sin
configurar, todos usan el modelo default. `/model <nombre>` lo cambia en caliente dentro de la sesión.
Los demás paquetes también se configuran por separado: `config-ia spec`, `config-ia qa`, `config-ia repair`
— cada uno pregunta únicamente su modelo.

### El proceso del equipo (`/plan`): líder → desarrollador → revisor

`/plan <tarea>` ejecuta el equipo completo. Los agentes no chatean entre sí: se comunican por
artefactos auditables persistidos en el proyecto.

1. **El LÍDER planea y redacta el spec — en UNA sola llamada.** Recibe el contexto completo del
   proyecto (skills, MCP, archivo de instrucciones, constitución, arquitectura, README de carpetas)
   más la plantilla de spec del proyecto (`specs/_template/spec.md`) cuando existe. Entrega dos
   artefactos: `.chalc/plan.md` (el checklist de órdenes de trabajo, incluida la orden LITERAL que
   recibirá cada tarea) y el **spec** — siguiendo la plantilla del proyecto (requisitos EARS R1, R2…)
   con una sección `## Task N` por paso — guardado en la carpeta `specs/NNN-slug/` del proyecto
   (`.chalc/spec.md` de fallback) y enlazado desde el plan. Solo se sobrescriben archivos sellados
   por chalc: un spec escrito por el usuario (o por `spec-ia`) jamás se toca.
2. **El DESARROLLADOR ejecuta tarea por tarea.** Cada turno lleva UNA orden con SOLO su sección
   `## Task N` — contexto pequeño y explícito. Ante dudas debe LEER los specs; nunca los escribe
   (los pasos de redactar specs se enrutan al líder). El harness — nunca el modelo — marca cada `[x]`
   del `plan.md` con evidencia real (archivo escrito / comando ejecutado). Un run caído se retoma con
   `/plan` (sin argumento) desde la primera tarea pendiente, sin volver a pagar al líder.
3. **El REVISOR cierra el loop de calidad contra el contrato.** Recibe el spec aprobado, el plan de
   ejecución (con las `[x]` verificadas por el harness) y las skills relevantes, y revisa el diff en
   solo lectura en dos dimensiones: cumplimiento del contrato (requisitos, tareas completas) y calidad
   del código (convenciones, arquitectura, imports reales, nada de entregables huecos). Sus hallazgos
   son trazables ("incumple R2", con archivo y causa); las correcciones las ejecuta siempre el
   desarrollador con órdenes literales registradas, y cada ronda queda en `.chalc/cli-review.md` (un
   archivo propio: nunca toca `.chalc/review.md`, la bitácora de los roles). Tras su
   OK corre el build real del stack como portón determinista final.

Configuración opcional adicional en `~/.chalc/config.json`, bloque `cli`: `numCtx` (ventana del modelo),
`trust` (`safe`, `dev`, `trusted` para el perfil de shell), `allow` (allowlist custom del shell),
`mcpApproval` (`always` por defecto; usa `mutating` solo con servidores confiables), `mcpEnvAllowlist`
(variables de entorno que un MCP del proyecto puede resolver), `allowPrivateMcpHttp` (opt-in local para un MCP HTTP privado),
`budgetTokens` (presupuesto del prompt) y `maxSteps` (pasos por instrucción).

## Test-First + Mutation testing (calidad)

El método SDD impone **Test-First** (Red → Green → Refactor) y **mutation testing** en 4 capas
(constitución, reglas del asistente, plantilla `tasks.md`, y el prompt de `spec-ia`). El skill universal
`mutation-testing` está cableado a la regla `global`, así que **todo proyecto lo recibe**, con la
herramienta correcta por stack (instalación **project-local**, nunca global):

| Stack | Herramienta | Instalar (project-local) |
|---|---|---|
| JS/TS (Angular, Nest, Node) | Stryker | `npm i -D -E @stryker-mutator/core@<versión>` + el runner con la misma versión (jest/karma/…) |
| .NET / C# | Stryker.NET | `dotnet tool install dotnet-stryker --version <versión> --create-manifest-if-needed` |
| Python | mutmut | `uv add --dev mutmut` |
| Java · Go · Rust · PHP | PIT · Gremlins · cargo-mutants · Infection | (ver el skill) |

Objetivo: **mutation score ≥ 80%** en la lógica crítica. Son herramientas **dev-only** (no van a
producción); audítalas con `npm audit` / `dotnet list package --vulnerable` / `pip-audit` / `composer audit`.

**La skill instala y configura; el portón verifica.** El 80% no se da por bueno: el portón de calidad
corre la herramienta y lee el score del archivo de reporte que escribe. Por eso la skill también te
manda habilitar el reporter `json` de Stryker y terminar la corrida de mutmut con `mutmut junitxml` —
sin archivo de reporte no hay nada que verificar, y la etapa bloquea. Chalc **no instala nada**: si
falta la herramienta, el portón imprime el comando exacto y se detiene.

## Internacionalización

- **CLI bilingüe (es/en)**: toda la salida al usuario pasa por `lib/i18n.mjs` y sale en el idioma elegido.
- **Fijar el idioma una sola vez**: `chalc lang es` o `chalc lang en` lo guarda en `~/.chalc/config.json`
  y se aplica a todos tus proyectos. `chalc lang` sin argumento abre el menú interactivo.
- **Precedencia del idioma de la interfaz**: `--lang` > `CHALC_LANG` > config guardada (`chalc lang`) > `LANG`/`LC_*` del SO > `en`. `--lang` acepta código o nombre (`es`, `en`, `español`, `English`); en `spec-ia`, `feature` e `init` es además el idioma de la spec y del contenido generado.
- **Idioma del spec**: `chalc spec-ia --lang es|en|pt|…` (o el menú). Elegido en el menú es independiente del idioma del CLI; con `--lang` fija también el de la interfaz.
- El método SDD (constitución, plantillas, reglas, gráfico explicativo) está en **es y en**.

## Seguridad

- La **API key** vive en `~/.chalc/config.json` (archivo `600` / directorio `700`), **nunca** en el proyecto ni en `.chalc.json`; entrada enmascarada y escritura local atómica.
- Las fuentes remotas para `spec-ia` usan timeout, límite de tamaño y validación de redirects; se bloquean protocolos no HTTP(S), `localhost` e IPs privadas/locales.
- Las llamadas a proveedores de IA tienen timeout para evitar procesos colgados, y reintentan dos veces con backoff solo ante 408/429/5xx o errores de red. La API key nunca viaja por `http://` salvo a loopback.
- Documentos, tickets e historias de usuario entran a los prompts como **datos no confiables** (delimitados y escapados, nunca en el system prompt); `spec-ia` avisa `suspicious-content` cuando `plan.md`/`tasks.md` traen comandos shell canalizados, URLs ejecutables o frases de inyección.
- Los procesos externos (`git clone`, `npx skills`, scaffolders, la app bajo QA) reciben un entorno filtrado: sin API keys, tokens ni secretos `CHALC_*` (solo lo que nombres en `CHALC_PASS_ENV`). `chalc init` ejecuta los scaffolders con una **versión exacta fijada** y la muestra.
- Un proyecto creado con `chalc init` siempre ignora `.env` y `.env.*` (las plantillas sin valores, como `.env.example`, se siguen versionando): si el scaffolder ya escribió un `.gitignore`, chalc añade al final solo las líneas que falten y no toca nada más.
- La herramienta de mutación de JS/TS se instala con una **versión exacta fijada**, la misma para el núcleo y su runner, guardada sin rango en `package.json` (`-E`). La versión depende del Node en uso —Stryker 10 en Node 22 o superior, Stryker 9 en Node 20–21— y vive en un único lugar: `versions` en `catalog/tools/js.json`. `.chalc/gate.json` conserva el comando resuelto la primera vez que se equipó el proyecto, y volver a equipar nunca pisa lo que ese archivo ya tiene: tras cambiar de Node, o en un proyecto equipado antes de este cambio, edita ahí `mutation.install`.
- En .NET la instalación es **un solo comando con versión exacta**, elegida por el `<TargetFramework>` del proyecto: dotnet-stryker 5 para .NET 10 o superior, dotnet-stryker 4 para .NET 8–9 o cuando no se puede saber (con `--allow-roll-forward` en .NET 9). `chalc init` ejecuta los comandos de instalación sin shell: uno que la necesita (`&&`, `;`, tuberías, comillas) no se lanza nunca, se muestra para que lo corras a mano.
- El executor HTTP del agente QA no sigue redirecciones: entrega `status` y `location` al modelo.
- Las trazas IA guardan hashes, conteos y metadatos; no guardan prompts, documentos fuente ni secretos.
- Los ids de targets, skills, MCP, rules y métodos se validan como kebab-case seguro antes de usarse como rutas o imports.
- Instalar skills desde Git/GitHub o `skills.sh` requiere confirmación interactiva o `--allow-exec` en modo no interactivo.
- Los endpoints MCP HTTP remotos se validan contra DNS/IPs públicas, se rechazan redirects y cada llamada MCP pide aprobación por defecto. Un MCP HTTP privado es un opt-in local del usuario, nunca del proyecto.
- El login QA confirma su destino antes de aceptar credenciales; las capturas están desactivadas por defecto (`--screenshots`) y, cuando se solicitan, se guardan bajo `.chalc/qa-evidence/` ignorado por Git.
- Las actualizaciones de skills preparan, verifican y reemplazan atómicamente la copia vendorizada, conservando la versión anterior si falla la validación.
- Las **herramientas de mutación** se instalan **project-local** (dev-dependency / tool-manifest), nunca `-g` global.
- Chalc **no sobrescribe** tu `CLAUDE.md`: solo edita su bloque entre `<!-- chalc:start -->` y `<!-- chalc:end -->`; el resto se conserva.
- Las skills se **vendorizan** (contenido real, sin symlinks) y traen `.chalc-skill.json` con fuente, fecha y hash.

## Tests y CI

Chalc usa el runner nativo de Node:

```bash
npm test
```

La suite cubre parser de argumentos, detección de stacks con fixtures versionados en `test/fixtures/`,
bloqueos de seguridad (`target` inseguro, instalación externa sin `--allow-exec`, URLs locales) y
`doctor`. Para medir la cobertura (requiere Node 22.8 o superior):

```bash
npm run test:coverage
```

Falla si las líneas bajan del 85 %, las ramas del 80 % o las funciones del 60 %; el CI la corre en
un job propio con Node 22. Para CI, el mínimo recomendado es:

```bash
npm test
npm run doctor -- --yes
node bin/chalc.mjs eval-ia --yes
```

El mutation testing del propio chalc usa StrykerJS (dependencias solo de desarrollo: nada se añade en runtime):

```bash
npm run test:mutation
```

`stryker.config.mjs` muta solo los tramos de líneas cambiados y falla por debajo del 80 %; los reportes
van a `output/mutation/` (ignorado por git).

## Targets (asistentes) soportados

El mismo catálogo neutro se proyecta al formato nativo de cada herramienta. Eliges el target en el flujo interactivo o con `--target`.

| Target | Instrucciones | Skills | MCP | Comando del tablero |
|---|---|---|---|---|
| **Claude Code** | `CLAUDE.md` (importa `@AGENTS.md` si existe) | `.claude/skills/<id>/` | `.mcp.json` | `/chalc-live` |
| **Codex CLI** | `AGENTS.md` | `.chalc/skills/<id>/` (referenciados) | `.codex/config.toml` (`[mcp_servers.<id>]`, bloque gestionado) | `$chalc-live` |
| **Antigravity** | `AGENTS.md` | `.agents/skills/<id>/` | `.agents/mcp_config.json` (`mcpServers`) | `/chalc-live` |
| **Cursor** | `AGENTS.md` | `.chalc/skills/<id>/` + un `.mdc` por skill | `.cursor/mcp.json` (`mcpServers`) | `/chalc-live` |
| **GitHub Copilot** | `AGENTS.md` | `.chalc/skills/<id>/` (referenciados) | `.vscode/mcp.json` (`servers`, type `stdio`) | `/chalc-live` |

`AGENTS.md` es hoy el archivo de instrucciones que leen todos menos Claude Code, que tiene el suyo (documentación
oficial de cada harness). Al re-equipar un proyecto de una versión anterior, chalc quita **solo su bloque** de
`GEMINI.md` (Antigravity también lo lee), `.github/copilot-instructions.md` y las reglas `chalc-*.mdc` que ya no
usa; lo que escribiste tú se queda.

### Cada rol como agente de tu asistente

Cada rol del equipo (`desarrollador`, `revisor`, `seguridad`…) se escribe además como agente del asistente que equipas,
con las mismas instrucciones en todos. Los comandos y las skills no cambian.

En `AGENTS.md` cada rol ocupa una sección corta: quién es, cuándo entra, qué puede escribir y dónde están sus
instrucciones completas (`.chalc/roles/<rol>.md`, la misma ruta para cualquier asistente). El texto entero ya no se
copia ahí: con los ocho roles el archivo pasaba de 80 KB y Codex solo carga los primeros 32 KB, así que la mitad de
los roles no llegaba nunca al asistente. Un proyecto equipado antes conserva su `AGENTS.md` hasta que lo vuelvas a
equipar.

| Target | Agente de cada rol | Herramientas |
|---|---|---|
| **Claude Code** | `.claude/agents/<rol>.md` | las de su contrato |
| **Codex CLI** | `.codex/agents/<rol>.toml` | las de la sesión |
| **Antigravity** | `.agents/agents/<rol>.md` | las de su contrato, con los nombres de Antigravity: `read_file`, `write_file`, `edit_file`, `run_command`, `manage_task` (e `invoke_subagent` quien solo coordina, como el líder) |
| **Cursor** | `.cursor/agents/<rol>.md` | las de la sesión |
| **GitHub Copilot** | `.github/agents/<rol>.agent.md` | quien no puede escribir código: `read`, `search`, `execute` (y `agent` quien solo coordina, como el líder); el resto, todas |

- **El modelo** sale de `models.<asistente>` en `.chalc/team.json`, según el nivel del rol. Si no hay ninguno
  declarado, el agente va sin modelo y hereda el de la sesión; chalc lo dice al equipar y nunca inventa un nombre.
- **No se pisa nada tuyo**: en Codex, Antigravity, Cursor y Copilot, un archivo con ese nombre sin la marca de chalc
  (`chalc:managed`) se deja como está, con un aviso. Uno con la marca se regenera en cada equipado. Si el archivo o su
  carpeta es un enlace simbólico, ahí no se escribe.
- **Cursor sin `readonly`**: quitaría también la shell que quien revisa necesita para firmar en `.chalc/review.md`. En
  cualquier asistente, una revisión que cambió algo fuera de esa bitácora no cuenta (`team.mjs verdict`).
- **Antigravity lleva siempre `tools:`**: sin esa línea un agente propio solo puede leer, y ningún rol podría escribir
  ni correr comandos. Lo que el contrato pide y Antigravity no tiene no se emite.
- Estos formatos salen de la documentación de cada asistente; solo se probaron en vivo los que este README diga. El de
  Antigravity se probó con su CLI 1.6.4 (2026-12-24): carga los agentes, respeta sus herramientas y el líder lanza a
  otro rol. Los de Codex, Cursor y Copilot no se han probado.

**Gemini CLI ya no es un target.** Google lo retiró para cuentas individuales el 18 de junio de 2026 y su reemplazo
es **Antigravity** (CLI `agy` y escritorio, que leen los mismos archivos del proyecto). `--target gemini` responde
con un error que lo dice y propone `--target antigravity`.

Todos escriben además `.chalc.json` (manifiesto). Agregar otro asistente = un `targets/<nombre>.mjs` con `apply()`, reusando catálogo y reglas.
