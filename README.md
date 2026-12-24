# ⚙️ Chalc

> [Español](README.es.md) · **English**

Chalc is a local CLI for **creating new projects** (`chalc init`) and **equipping existing projects** with development-assistant configuration: skills, MCP servers, rules, and working methods.

The equip flow (`chalc`) doesn't call AI models: it reads project signals (`package.json`, root files, globs), applies catalog rules, and writes the files the chosen target needs (Claude Code, Codex CLI, Antigravity, Cursor, or GitHub Copilot).

AI is **opt-in**. These commands use the provider you configure.
- **`chalc init`** — the AI *suggests* an architecture calibrated to your proposal (an ally, not an oracle; you decide).
- **`chalc spec-ia`** — turns a user story or document into SDD files (`spec.md`, `plan.md`, `tasks.md`).
- **`chalc qa --agent`** — verifies each `R#` requirement against the live app.

Chalc uses **CCR** (reversible compression) to save tokens and reports usage for its provider calls (OpenRouter, Anthropic, OpenAI, Gemini, or Ollama). Project evals use the assistant you equipped, with its own credentials, or another installed one you choose; your provider can write and grade. Only an approved run launches it, and the cost may be unknown.

## The idea in one sentence

> Chalc doesn't analyze code with AI: it detects simple project signals and applies explicit catalog rules.

## Why it exists

The idea was born from a practical need: today many assistant configurations get resolved inside a CLI or a token-consuming session, and each project ends up depending on whatever was configured or remembered at that moment.

Chalc aims to separate those two things. AI can help when needed, but tools, rules, skills, MCP, and working methods should be able to travel with projects in an explicit, repeatable way. Instead of configuring everything by hand over and over, Chalc lets you maintain your own catalog and apply that "inheritance" to each project according to its stack.

This way, an Angular project can receive its Angular skills, a NestJS one its backend rules, all of them can inherit global rules like mutation testing, and each assistant receives the configuration in its own format. The intent isn't to replace the assistant, but to prepare the ground well so it works with the right context.

## Commands (quick reference)

| Command | What it does | AI? |
|---|---|---|
| `chalc lang [es\|en]` | Sets Chalc's language once (saved in `~/.chalc/config.json`) | no |
| `chalc init` | Creates a new project from scratch with a user-chosen architecture and equips it | opt-in (suggests arch.; `--no-ai` disables it) |
| `chalc` | Detects the stack and equips skills/MCP/method (interactive) | no |
| `chalc inspect` | Explains what it detects and why, without writing | no |
| `chalc verify [path]` | Verifies a project: completeness (folders/README, architecture.md, specs/) + **architecture boundaries** (layers) | no |
| `node .chalc/gate.mjs` | **Quality gate** of an equipped repo: tests + mutation + static checks; evidence in `.chalc/gate.md`. Not a chalc command — it runs in the repo, with or without chalc | no |
| `node .chalc/memory.mjs` | **Project memory**: searches what was learned (`search`, `get`, `concepts`) and captures it when each task closes (`capture`). Not a chalc command — it runs in the repo | no |
| `node .chalc/live.mjs` | Opens the **live board** on `127.0.0.1` and prints its URL. Track tasks, the gate, roles, tokens and time per task, and manage project evals. | only for approved eval runs |
| `node .chalc/team.mjs` | **Team state** of an equipped repo: records what each role does and shows where each spec stands (`status`, `report --feature`, `block --spec`). Not a chalc command — it runs in the repo | no |
| `node .chalc/design.mjs` | **Design contract** of an equipped repo: measures an interface in the system browser (`measure <url…>`), evaluates measurements against the contract (`check`) and leaves the screenshot gallery. Not a chalc command — it runs in the repo | no |
| `node .chalc/probe.mjs` | **API, CLI and interface probes** of a spec (`run --spec <folder>`): requests, commands and browser flows against what is running, with what is expected. Not a chalc command — it runs in the repo | no |
| `node .chalc/evals.mjs` | **Active evals**: trap cases that are prepared and scored without a judge (`list`, `prepare`, `score`, `compare`). Not a chalc command — it runs in the repo | no |
| `/chalc-evals` or `node .chalc/evals.mjs inventory` | Create and review evals, diagnose failures and test improvements in `chalc-live`. | only for approved AI steps |
| `node .chalc/next.mjs` | **Flow advisor** of an equipped repo: tells you the ONE next action of the task cycle, reading the repo's real state. Read-only. Not a chalc command — it runs in the repo, with or without chalc | no |
| `chalc doctor` | Validates the catalog (rules, skills, MCP, methods, targets) | no |
| `chalc configure` | Manages the catalog (rules/skills/MCP) via menu | no |
| `chalc install <source>` | Installs a skill into the catalog and wires it to a rule | no |
| `chalc spec` | Creates `specs/NNN-feature` from the templates; given a source (`--azure`, `--jira`, `--url`, `--doc`) it copies the user story verbatim into `hu.md` | no |
| `chalc config-ia` | Configures the AI by packages: base (provider + key), `cli` (leader/developer/reviewer team), `debate` (the two that argue your idea), `spec`, `qa`, `repair` | yes (setup) |
| `chalc ai-doctor` | Shows provider, profile, and models resolved per task | no |
| `chalc eval-ia` | Runs local evals of prompts/parsers without calling the provider | no |
| `chalc spec-ia` | User story (Azure DevOps/Jira/Drive/Word/paste) → spec/plan/tasks | yes |
| `chalc feature` | Full-stack orchestrator: ONE user story → API contract + back spec + front spec + optional mobile spec (same `NNN` in every repo). With `--worktree`: several stories in parallel, one isolated workspace per story | yes |
| `chalc dashboard [folder]` | Read-only local dashboard of the worktree workspaces: task progress + git state per side, auto-refresh | no |
| `chalc debate "<idea>"` | Two different models argue your idea from opposite stances (agreement must be justified) and leave a downloadable report in `.chalc/debate/` | yes |
| `chalc-cli` | Interactive agent shell over your equipped project (approval-gated tools, skills, and MCP) | yes |
| `chalc qa <path>` | Lists specs and validates the QA preflight (Docker + documentation) | no |
| `chalc qa <path> --spec 004-login --plan` | Generates the QA plan traceable to a spec's requirements | no |
| `chalc qa <path> --spec 004-login --env qa:up --plan` | Records the chosen startup environment in the plan (without running it yet) | no |
| `chalc qa <path> --spec 004-login --env serve --url http://localhost:3000 --up` | Brings up the environment, waits for the URL to respond, then tears it down | no |
| `chalc qa <path> --spec 004-login --env serve --url http://localhost:3000 --agent` | Brings up the app, runs the QA agent (verifies each R# against the live app), writes `qa/results.md`, and tears down | yes |
| `chalc qa <path> ... --agent --repair-plan` | Also generates `qa/repair-plan.md` from FAIL/BLOCKED | yes |
| `chalc deliver <path> --spec 004-login --env serve --allow-exec` | QA → repair-plan → verify → rerun flow; stops on FAIL/BLOCKED so you can repair and continue with `--rerun` | yes |
| `chalc qa <path> ... --agent --surface web\|api` | Forces the surface (browser vs HTTP) if autodetection gets it wrong | yes |
| `chalc tokens <path> [--json]` | Shows the project's accumulated AI spend (tokens + estimated USD) by command, task/role, and model | no |
| `chalc update [id…] [--check]` | Syncs installed skills with their source (git/skills.sh/local) and regenerates `skills-lock.json`; `--check` only reports | no |

Every command has an `npm run <command>` equivalent (e.g. `npm run spec-ia` or `npm run debate`) in case you
don't run `npm link`. The only rename is `chalc install`, which is `npm run install-skill` (npm reserves `install`
as a lifecycle script). Remember to add `--` before the arguments: `npm run debate -- "your idea"`.
The whole CLI is **bilingual (es/en)**. By default it follows the operating system's language, but you can
set it once with **`chalc lang es`** or **`chalc lang en`** (it's saved and applies to all
your projects, without having to touch environment variables every time).

## How it's used (the idea: download, one command, interactive)

**One time only** — inside the `chalc/` folder, install the global command:
```bash
npm link        # creates the `chalc` command system-wide
chalc lang es   # (optional) sets the CLI language; saved forever
```

**Create a new project from scratch:**
```bash
chalc init angular
```

**Equip an existing project:**
```bash
cd my-project
chalc             # detects the language/stack and asks what to set up (interactive)
```

That's it. `chalc` guides you: pick an assistant (Claude…), confirm the stack, enable methods (SDD…), and apply.

### Without installing anything (from the chalc folder)
```bash
npm start                          # equips the current folder
npm start -- /path/to/project      # equips another project
npm run inspect -- /path/to/project
npm run doctor
npm run configure
npm run init-project -- angular mi-app --description "admin dashboard with roles and permissions"
npm run spec
```

### Flags (for automation / no questions)
```bash
chalc inspect               # explains what it detects and why, without writing
chalc init angular          # creates an Angular project from scratch
chalc doctor                # validates rules, catalog, MCP, methods, and targets
chalc ai-doctor             # validates the local AI config without spending tokens
chalc eval-ia               # local evals of AI/prompt contracts, no network
chalc configure             # creates rules and wires skills/MCP in a guided way
chalc spec                  # creates an empty specs/NNN-feature template
chalc --yes                 # uses the defaults, without asking
chalc --method sdd          # enables the SDD method without asking
chalc --dry-run             # shows the plan without writing anything
chalc --target claude       # picks the destination assistant
chalc init react --mutation # installs the mutation tool on creation (--no-mutation skips it)
chalc init react --git      # creates the git repo and activates the hooks (--no-git does not)
chalc init react --no-audit # skips the summary of security advisories in the dependencies
chalc install <fuente> --allow-exec  # allows Git/npx if you trust the source
chalc install <fuente> --force       # replaces an existing skill without asking
```

### Create from scratch (`chalc init`)

`chalc init` is the flow for taking the pain out of starting projects. Chalc reads a proposal
from text or a file (`--doc` supports Word/PDF/Excel/Markdown/TXT via `docread`), suggests architectures,
explains tradeoffs, and lets the user select. The rule is: **Chalc suggests, the user decides**.
The AI is never the authority: if it proposes something outside the catalog, Chalc discards it and falls back
to a deterministic recommendation.

Minimal implementation, Clean Code, SOLID, and modular architecture are **mandatory principles** in every project.
What the user chooses is the concrete architecture. It supports **Angular, NestJS, React, Fastify, .NET, and Flutter**,
orchestrating each one's **official** scaffolder (`ng new`, `nest new`, `create-vite`, `fastify generate`,
`dotnet new`, `flutter create`). If the scaffolder leaves no
`.gitignore` (`nest new` and `dotnet new` don't with `--skip-git`), Chalc writes one per stack —no
secrets, no dependencies or mutation output— so the first commit does not take `node_modules` with it:

```bash
chalc init                         # interactive: pick stack, describe the idea, pick architecture
chalc init angular
chalc init angular mi-admin --description "admin dashboard with users, roles, permissions, and API"
chalc init angular mi-admin --doc proposal.docx --architecture modular-clean-architecture --target claude
chalc init nestjs mi-api --description "ticketing API with authentication and queues"
chalc init react mi-web --description "orders panel with filters and charts"
chalc init fastify mi-api --architecture clean-hexagonal --verify
chalc init dotnet mi-svc --architecture clean-architecture --verify   # --verify compiles at the end
```

#### Step by step (interactive flow)
1. **Stack** — you pick Angular / NestJS / React / Fastify / .NET / Flutter.
2. **Name and folder** — where the project is created (`--dir` to set it without asking).
3. **Proposal** — you describe the idea in text or attach a document (`--doc` reads Word/Excel/PDF/Markdown/TXT;
   only legacy `.doc` and scanned PDFs need system tools — see the note under `spec-ia`).
4. **The AI suggests the architecture** (calibrated to your proposal) and, if it has doubts that change the decision,
   **it asks you about them**. You pick the final architecture from the list. With `--no-ai` you use only the deterministic analysis.
   What the AI says is shown as plain single-line text (no terminal control sequences; at most 2 questions of 300 characters).
   An `--architecture` that is not one of the stack's stops with an error listing the valid ones, before anything is created.
5. **Summary and confirmation** — Chalc shows you what it's going to do (including the chosen CLI version) before creating.
6. It creates the project with the official scaffolder, reshapes it to the architecture, and **equips** it.

Available architectures (the AI recommends the lightest one that fits; you decide):

| Stack | Official scaffolder | Architectures |
|---|---|---|
| **Angular** | `ng new` | `modular-feature-first` (MVPs/dashboards) · `modular-clean-architecture` (domain/long-lived) · `enterprise-modular` (large teams) |
| **NestJS** | `nest new` | `modular-feature` · `clean-hexagonal` · `enterprise-microservices` |
| **React** | `create-vite` (`react-ts` template) | `feature-first` · `clean-architecture` · `enterprise-modular` |
| **Fastify** | `fastify generate --lang=ts` (fastify-cli) | `modular-plugins` · `clean-hexagonal` · `enterprise-modular` |
| **.NET** | `dotnet new` | `webapi-simple` · `clean-architecture` (solution + Domain/Application/Infrastructure/Api layers) |
| **Flutter** | `flutter create` | `feature-first` · `clean-architecture` (`presentation/domain/data` layers) · `enterprise-modular` |

#### What makes `chalc init` special
- **It adapts to your machine:** it uses the version of the tool you **already have installed**. On Angular/NestJS/React/Fastify
  it picks an **exact** CLI version **compatible with your Node** (e.g. Node 22.20 → `@angular/cli@20`, not 22 which aborts);
  on **Flutter** and **.NET** it directly uses the **installed SDK** (`flutter create` / `dotnet new`), and shows
  that version in the summary. It doesn't force you to update anything.
- **Every folder is born documented:** instead of an empty `.gitkeep`, each folder ships a `README.md` that
  explains —according to the architecture— what goes there, best practices, and which skills to apply. This way your AI has local context.
- **Detailed `docs/architecture.md`:** folder map, dependency rules, and how to add a feature.
- **The assistant reads it first:** `CLAUDE.md` (and equivalents) opens with a **Mandatory principles
  (always)** block and a reference to `docs/architecture.md` so the AI respects the architecture before creating files.
- **Automatic verification at the end** (no tokens): checks that everything is in place (folders with README, `docs/architecture.md`, `specs/`, manifest, assistant file) and the **architecture boundaries**, closing with a **✓ Project created successfully**. The same runs later with `chalc verify` on any project.
- **`--verify`** runs the build/analysis (`npm run build` —`npm run build:ts` on Fastify— / `dotnet build` / `flutter analyze`) to confirm the project compiles at birth.
- **React is born with tests:** `create-vite` ships no test runner, so `chalc init react` adds Vitest + Testing Library
  (exact versions), the `test` script, `vitest.config.ts` (extends the Vite config) and a first passing test.
  Fastify already brings its own (`node:test` + `c8`). The `README.md` files the scaffolder leaves (Fastify's in
  `src/plugins` and `src/routes`) are kept: chalc only rewrites the ones it generated.
- **Mutation is ready from birth:** on creation it offers to install the stack's mutation testing tool (without
  a terminal, with `--mutation`) and leaves its configuration with the detected runner and the report where the
  gate reads it. If the install fails, it warns with the command and carries on: the project is created anyway.
- **Git repo with active hooks:** on creation it offers to run `git init` and activate chalc's hooks (without a
  terminal, with `--git`; `--no-git` skips it). It makes no commits and does not configure the user, does not create
  a repo inside another and, if git fails or you leave it undecided, tells you the command to do it later.
- **Audit of what was installed:** with a `package.json`, it runs `npm audit --json` (or pnpm's) and sums up the
  advisories by severity in one line; with yarn or bun it gives you the command. It is informative: with no network
  it says so and carries on, and it never changes the exit code. `--no-audit` skips it.
- **Bilingual (es/en)** following `chalc lang` or the system language.

When creating, Chalc generates the official scaffolder's base project, the architecture's folders with their
`README.md`, `docs/architecture.md`, `specs/` (SDD method), the global skills (`minimal-implementation`,
`clean-code`, `solid-principles`, `modular-architecture`, `mutation-testing`, `secure-coding`, plus the OWASP security ones
`security-and-hardening`, `security-review`, `code-security`, `security-threat-model`, the `hallmark` design skill, and Google Chrome's `modern-web-guidance`), the stack's skills, the MCP, and the chosen AI target
(`CLAUDE.md` for Claude Code; `AGENTS.md` for Codex, Antigravity, Cursor and Copilot).

#### Extensible to any framework

`chalc init` isn't married to Angular/NestJS/React/Fastify/.NET/Flutter: each stack is **a declarative entry** in
the stack registry (`lib/init.mjs`). Adding Vue, Django, Spring, Go, Rails… is a matter of defining its official
scaffolder, its architectures, and its folders — **the engine isn't touched**.

The flow is the same for all stacks:

```
chalc init <stack>
     │
     ├─ 1) OFFICIAL scaffolder  (uses the version installed on your machine)  ──►  base project
     │        ng new · nest new · dotnet new · flutter create · …
     │
     ├─ 2) reshape to the chosen architecture  ──►  folders + README per folder + docs/architecture.md
     │
     └─ 3) equip (rules/<stack>.json + global rule)  ──►  skills + MCP + SDD method (specs/) + assistant file
```

To finish equipping the new stack: create its skills in `catalog/skills/`, (optionally) its MCP in
`catalog/mcp/`, and wire them in `rules/<stack>.json`. Each architecture folder documents itself
via `lib/init-folders.mjs` (if you use a new folder role, add its guide there). Tool
versioning: if it's an npm CLI, add its Node→version table in `lib/init-cli.mjs` as in Angular/NestJS/React/Fastify; if it's a local SDK
(like Flutter/.NET), just use the installed one.

### Understand before applying
```bash
chalc inspect /path/to/project
```

`inspect` is interactive by default and writes no files: it asks you which detail you want to see,
lists the rules that apply, the signals that triggered them (`package.json`, root files, or globs
like `*.csproj`), and the base plan that `chalc --yes` would set up. In non-interactive environments it prints the
full diagnosis. It uses the same criterion as equipping: a rule another one already includes (e.g. `react` inside
`react-native`) shows as *included in …* and is not announced as applied.

### QA agent: actually test the app (`chalc qa --agent`)
With `--agent`, chalc **brings up your app, tests it like a person, and reports** each `R#` requirement:

1. **Brings up the environment** without forcing a port and **reads the URL the dev server announces** (`ng serve` → `:4201`,
   Vite → `:5173`…), respecting the app's config (forcing a port breaks Module Federation). `--url` sets it.
2. **Detects the surface** (web vs API) by stack; `--surface web|api` forces it.
3. **If the app requires authentication, it gets a session for you** (doesn't fail silently) — see "QA login" below.
4. **Explores and verifies with an AI agent** (provider-agnostic): the verdict is anchored in observed facts
   (HTTP status, visible text/element), never assumptions — a requirement without evidence stays `BLOCKED`,
   never a fabricated `PASS`. The step budget scales with the `R#` count (`--max-steps` adjusts it).
5. **Writes `qa/results.md`** (verdict + evidence per `R#`) and an **executable Playwright spec**
   (`qa/e2e/<spec>.agent.spec.mjs`, one test per `R#`); if you have `@playwright/test`, it **runs it with `npx playwright test`**.
6. **Tears down the environment** when done (always).

```bash
chalc qa . --spec 004-login --env start --agent           # interactive: asks surface/auth if needed
chalc qa . --spec 004-login --env start --agent --url http://localhost:3000 --surface web --max-steps 24 --allow-exec
chalc qa . --spec 004-login --env start --agent --repair-plan --allow-exec
chalc qa . --spec 004-login --repair-plan                 # generates repair-plan from existing qa/results.md
```

### QA login: chalc gets the token for you (don't paste JWTs)
To test protected endpoints the agent needs a session. Pasting a raw JWT is painful (it expires, it's huge), so
chalc can **log in for you**: declare your app's login contract once and chalc asks *which user* and mints the token.

Session resolution order for `--agent`:
1. **Direct token** (CI or external token): `--auth-token <jwt>` or `CHALC_QA_TOKEN` — used as-is, wins over everything.
2. **Login by credentials**: if the project declares a `qa.login` contract, chalc asks for the credentials
   (interactive) — or reads them from `--auth-<field>` / `CHALC_QA_<FIELD>` (non-interactive) — brings the app up,
   calls the login endpoint, extracts the token, and injects it. Interactive mode shows and confirms the destination
   before requesting secrets; non-interactive mode requires `--allow-login`. By default the endpoint must be the app's
   own origin or loopback (`--allow-external-login` is an explicit HTTPS-only exception). Credentials are never printed or stored.
3. **Classic**: detects guards/MSAL/Bearer interceptor and asks how to inject the session (storage or header).

Declare the contract in `.chalc.json` (`qa.login`) — or per spec in `specs/<id>/qa/inputs.json` (`login`, takes precedence):

```jsonc
// .chalc.json — example matching a dev login endpoint that mints a token from a userType
"qa": { "login": {
  "url": "http://localhost:5002/api/auth/generate-token",
  "method": "POST",
  "query":     { "userType": "${userType}" },   // ${field} is filled from the collected credentials
  "tokenPath": "datos.token",                    // dot-path to the token in the JSON response
  "fields":    [{ "name": "userType", "label": "User type", "default": "admin" }]
} }
// classic login instead: "body": { "email": "${email}", "password": "${password}" }, "tokenPath": "token",
//                        "fields": [{ "name": "email" }, { "name": "password", "secret": true }]
```

```bash
chalc qa . --spec 012 --env dotnet --agent --allow-exec            # interactive: asks "User type [admin]"
CHALC_QA_USERTYPE=admin chalc qa . --spec 012 --agent --allow-exec --allow-login  # non-interactive (CI)
```

A failed login (bad credentials, endpoint down, `tokenPath` missing) aborts the agent with a clear error and still
tears the environment down — it never runs the agent unauthenticated.

### Deliver flow: QA → repair → verify → rerun
`chalc deliver` chains a release-quality gate without inventing fixes:

1. Runs `qa --agent --repair-plan`.
2. If any `FAIL`/`BLOCKED` remains, writes `qa/repair-plan.md` and stops so you can apply the repair.
3. Continue with `chalc deliver ... --rerun`: it runs `verify` first; if that passes, it reruns QA.

```bash
chalc deliver . --spec 004-login --env start --allow-exec
chalc deliver . --spec 004-login --env start --rerun --allow-exec
```

### AI spend history: `chalc tokens`
Every AI call (from `spec-ia`, `feature`, `qa`, `deliver`, `init`, and the `chalc-cli` shell) is recorded in the
project's `.chalc/tokens.jsonl` — date, command, task/role, provider, model, and tokens. `chalc tokens` aggregates
that history so you can see where the money goes and measure savings:

```bash
chalc tokens .           # total + breakdown by command, task/role, and model, with estimated USD
chalc tokens . --json    # same aggregate as clean JSON (for scripts/CI)
```

- USD amounts are **estimates** from a local price table (per 1M tokens); models without a known price are
  flagged as such — never guessed. Local providers (Ollama) count as $0.
- You can set or override prices in `~/.chalc/config.json`:
  `"prices": { "<model>": { "input": USD_per_1M, "output": USD_per_1M } }`.
- Logging is best-effort and append-only: it never breaks a command, and the spend is persisted even when a
  command fails after paying for tokens.

### Token handling in the QA agent (CCR, built in)
The agent (`qa --agent`) ships its own **CCR (Reversible Compression)**, inspired by Headroom but **with no
dependencies and provider-agnostic** (works the same with Anthropic, OpenRouter, OpenAI, Gemini, or Ollama):

- Bulky outputs (HTTP responses, DOM, logs) are replaced in the prompt by a compact reference
  `[CCR ref=... chars=N preview="..."]`.
- The original stays in a local cache with a TTL; if the model needs the full content, it requests
  `{"type":"recall","ref":"..."}` and gets it back whole during the next turn; then it's deferred again.
  **Reversible as long as the reference lives within its TTL.**
- **The plan and the R# requirements are never compressed** (fidelity). Only observations are deferred.
- It's on by default; disable it with `--no-ccr`. The `qa/results.md` report shows how much was deferred.

Optionally you can **also** point to an external proxy (Headroom or another OpenAI-compatible one) via
`CHALC_BASE_URL`, without touching code:
```bash
headroom proxy --port 8787
CHALC_BASE_URL=http://localhost:8787/v1 CHALC_PROVIDER=openai CHALC_API_KEY=$TU_KEY \
  chalc qa . --spec 004-login --env serve --url http://localhost:3000 --agent
```

### Check Chalc's health
```bash
chalc doctor
```

`doctor` is interactive by default and validates that the catalog is consistent: JSON rules,
references to skills/MCP, basic skill frontmatter, safe ids, `implies`, MCP
definitions, methods, and loadable targets. In non-interactive mode (`chalc doctor --yes`) it exits with code
`1` if it finds errors, useful for CI.

### Prepare a spec template
```bash
chalc spec
chalc spec --azure https://dev.azure.com/org/project/_workitems/edit/42
chalc spec --doc story.docx --name payments
```

The official path is `specs/` in plural. `chalc spec` **does not write the specification** and uses no
model: it creates the folder and copies the templates. Each feature lives in `specs/NNN-name/` with
`hu.md`, `spec.md`, `plan.md`, and `tasks.md` (plus extra files in `full` mode).

Given a source (`--azure`, `--jira`, `--url` or `--doc`) it also fetches the user story and leaves it
**exactly as it arrived** in `hu.md`, with its `Source:` line; without `--name`, the folder takes the
story's title. Credentials come from your environment (`CHALC_PAT` for Azure DevOps, `CHALC_TOKEN` for
Jira) and are neither printed nor stored. If the source fails, no half-made folder is left behind. The
spec is drafted afterwards by a person or an assistant: see "Spec coherence", below.

## How it works

```
project   ──►  detects signals        ──►  applies rules      ──►  target projects
               (package.json, files)        (rules/*.json)          the assistant files
```

1. **Detects** the stack by real signals anchored to the project root (`package.json`, `angular.json`, `nest-cli.json`, root globs, etc.). In monorepos, run `chalc` inside the package/app you want to equip.
2. **Resolves** from the `catalog/` the skills + MCP the rule indicates.
3. **Projects** with the chosen `target` to the right files.

## Structure

```
chalc/
├── bin/chalc.mjs            the engine / CLI (pure Node, no dependencies)
├── lib/                     engine modules
│   ├── cli/args.mjs         testable flag/argument parser
│   ├── i18n.mjs             bilingual strings (es/en) + `chalc lang` (persistent language)
│   ├── ids.mjs              safe-id validation (kebab-case)
│   ├── detect.mjs           stack/rule detection from project-root signals
│   ├── net.mjs              fetch with timeout/limits and external-URL validation
│   ├── install.mjs          install/vendor skills (Git/skills.sh/local)
│   ├── targetkit.mjs        shared utilities for the targets (principles, architecture, blocks)
│   ├── manifest.mjs         reads `.chalc.json`: language, methods, architecture and skills that re-equipping respects
│   ├── docread.mjs          extracts text from Word/PDF/Excel/…
│   ├── ole2.mjs             OLE2/CFB container (legacy binary Office)
│   ├── xls.mjs              Excel .xls (BIFF8) → rows, RC4 included
│   ├── sources.mjs          fetches the user story from Azure DevOps / Jira / Drive
│   ├── ── project creation (`chalc init`) ──
│   ├── init.mjs             stack registry: architectures, official scaffolder, CLI version per Node
│   ├── init-folders.mjs     per-folder guides (README.md) + folder map for architecture.md
│   ├── init-scaffold.mjs    reshapes the project to the architecture + writes docs/architecture.md
│   ├── init-gitignore.mjs   per-stack `.gitignore` when the scaffolder leaves none
│   ├── verify.mjs           project completeness verification (folders, docs, specs, manifest)
│   ├── verify-boundaries.mjs re-export of the gate's boundary linter — `chalc verify`
│   ├── gatedetect.mjs      detects the gate config from the repo's real signals
│   ├── gateemit.mjs        emits the gate into `.chalc/` when equipping
│   ├── gatehandoff.mjs     the task-closing cycle printed in every hand-off
│   ├── initai.mjs           optional AI layer that suggests architecture (CCR + recall, clarifications)
│   ├── ── spec generation (`chalc spec-ia`) ──
│   ├── ai.mjs               multi-provider AI client (fetch) + ~/.chalc config (per-task profiles)
│   ├── tokenmeter.mjs       measures the tokens the AI consumed and shows them to the user
│   ├── ccr.mjs              reversible compression (CCR) to save tokens, provider-agnostic
│   ├── specgen.mjs          orchestrates spec generation
│   ├── specvalidate.mjs     validates the output (R#, traceability, minimum structure)
│   ├── aitrace.mjs          reproducible trace per spec (hashes, no raw content)
│   ├── aieval.mjs           local evals of prompts/parsers without calling the provider
│   ├── ── QA agent (`chalc qa --agent`) ──
│   ├── qa.mjs               QA plan, environments, reports (results.md / repair-plan.md)
│   ├── qaagent.mjs          agent that verifies each R# against the live app (provider-agnostic)
│   └── prompts/             system prompts (HALLC XML standard)
│       ├── spec-gen.prompt.xml       spec generation (fidelity harness)
│       ├── init-architect.prompt.xml architecture suggestion (ally, not oracle)
│       └── qa-agent.prompt.xml       fact-anchored QA verification
├── cli/                     interactive shell and agent-team orchestrator
│   ├── index.mjs            REPL, slash commands, live queue, and leader/dev/reviewer coordination
│   ├── session.mjs          session, per-role models, context, and observable lifecycle
│   ├── agents/
│   │   └── registry.mjs     run registry: status, task, tool, timing, and errors
│   ├── ui/
│   │   ├── screen.mjs       pinned-input TUI, history, and typing while agents work
│   │   ├── render.mjs       shared ANSI presentation
│   │   └── agents.mjs       adaptive `/agents` panel/graph
│   ├── engine/              plan→action→observation loop, planner, reviewer, and budgeting
│   ├── tools/               confined filesystem and approval-gated shell
│   ├── mcp/                 stdio/HTTP MCP clients and agent-tool adaptation
│   └── skills/loader.mjs    equipped skills → relevant agent context
├── catalog/
│   ├── skills/              the real skills (self-contained, portable)
│   ├── mcp/                 MCP server definitions
│   ├── profiles/            per-task model profiles (chalc-default.json: spec/qa/repair)
│   ├── methods/sdd/         the SDD method (constitution, es/en templates, rules, graphic)
│   ├── agents/              the review roles: contract + prompt (es/en) per folder; `_shared/` is the text they all get
│   ├── hooks/               the opt-in hooks (recorder, turn-end check, guards), documented — only the guard is installed, and only with --guard
│   ├── gate/                the quality gate: real code copied into `.chalc/` when equipping
│   ├── next/                the flow advisor: decides the ONE next action of the task cycle
│   ├── live/                the live board: local page with the state and each agent's activity
│   ├── team/                the team state: event ledger, status.json and the report per feature
│   ├── design/              the design contract: evaluator, browser probe, measurement and gallery
│   ├── probe/               the API, CLI and interface probes of a spec
│   ├── evals/               the active evals: trap cases and their checks
│   ├── tools/               what chalc knows per stack: tests, mutation, report and install
│   └── mail/                the mailbox between the sides of a workspace
├── rules/                   criteria: which signal = which stack = what gets installed (incl. global.json)
├── targets/
│   ├── claude.mjs           translator to Claude Code
│   ├── codex.mjs            translator to Codex CLI
│   ├── copilot.mjs          translator to GitHub Copilot
│   ├── cursor.mjs           translator to Cursor
│   └── antigravity.mjs      translator to Antigravity
└── test/                    suite with `node --test` (parser, init, AI, QA, security, doctor)
```

## What it generates (Claude target)

| Concept | File in the project |
|---|---|
| Skills | `.claude/skills/<id>/` (real copy) |
| MCP | `.mcp.json` (merged, doesn't clobber what exists) |
| Rules/stack | `CLAUDE.md` (managed block between `<!-- chalc:start -->` and `<!-- chalc:end -->`) |
| Manifest | `.chalc.json` (what was installed and when, in which language, with which method and architecture: re-equipping without flags respects it, and `--yes`, `spec-ia` and `feature` also keep the already-equipped skills the rules do not bring; to remove one, edit the manifest or equip interactively) |

## Extending Chalc

- **New stack / language** → create `rules/<id>.json` with its `detect` (`anyDependency`/`anyFile`/`anyGlob` or the `all*` variants), `skills`, `mcp`. A specific stack can `"implies": ["javascript", …]` to suppress generic languages in the display.
- **New skill** → copy the folder to `catalog/skills/<id>/` and reference it in a rule (or use `chalc install` / `chalc configure`).
- **Universal skill** → add it to `rules/global.json` (`always:true`) so every project receives it (that's how `mutation-testing` works).
- **New MCP** → create `catalog/mcp/<id>.json`.
- **New assistant** → create `targets/<nombre>.mjs` with an `apply()` that writes that tool's files. The catalog and rules are reused as is.
- **New method** → a folder in `catalog/methods/<id>/` with `method.json` (label/description/explain/modes, all `{es,en}`), rules, and a scaffold per mode.
- **New CLI language** → add the key (`pt`, …) in `lib/i18n.mjs` and the `*.pt.*` / `scaffold-*-pt` files of the method.

## Multilanguage

Chalc detects the **language/stack** by real signals and adapts:

| Group | Included rules | Status |
|---|---|---|
| Web/TypeScript | JavaScript, TypeScript, Angular, NestJS, React, Next.js, Fastify, Vitest | Angular/NestJS/React/Fastify/Vitest with skills; Angular and Next.js with MCP; JS/TS detected |
| Mobile | Flutter, Dart, React Native, Swift, Kotlin | Flutter with skills + MCP (`dart`); React Native with skills; Dart/Swift/Kotlin detected |
| Backend/General | .NET, Go, Java, PHP, Ruby, Python, Rust, Elixir | detected |
| Systems/IaC | C, C++, Shell, Terraform, Zig | detected |
| Other ecosystems | Clojure, Erlang, Haskell, Julia, Lua, Perl, R, Scala | detected |

### Web stack skills and MCP

Chosen by their source (the framework team or its lead maintainer) and by their use on [skills.sh](https://skills.sh);
vendored in `catalog/skills/` and pinned in `skills-lock.json` (`chalc update` keeps them current).

| Detected | Skills | MCP | Source |
|---|---|---|---|
| Angular (`@angular/core`) | `angular-developer` + design | `angular-cli` | Angular team |
| NestJS (`@nestjs/core`, `nest-cli.json`) | `nestjs`, `nestjs-feature`, `nestjs-auth`, `nestjs-data`, `nestjs-testing`, `nestjs-production` | `postgres` (optional) | NestJS team ([nestjs/agent-skills](https://github.com/nestjs/agent-skills)) |
| React web (`react-dom`) | `vercel-react-best-practices`, `vercel-composition-patterns` + design | — | Vercel |
| Next.js (`next`, `next.config.*`) | the React ones | `next-devtools` (`next-devtools-mcp`, pinned version) | Vercel |
| React Native / Expo | `vercel-react-native-skills` (without the web skills, even with `react-dom`) | — | Vercel |
| Fastify (`fastify`) | `fastify-best-practices`, `node` | `postgres` (optional) | Matteo Collina (Fastify maintainer) |
| Vitest (`vitest`, `vitest.config.*`) | `vitest` | — | Anthony Fu (Vite/Vitest team) |

React, NestJS and Fastify have no official MCP; community ones are not included. The NestJS skills are written
for NestJS 12: `chalc init nestjs` uses `@nestjs/cli@12` when your Node allows it (`^22.22.3 || ^24.15.0 || >=26`,
what its schematics require) and passes `--observe`, so `@nestjs/observe` is set up the same with or without a terminal;
with an older Node it falls back to `@nestjs/cli@11` or `@10`.

Adding a language = creating `rules/<lang>.json` with its `detect`. It supports:
- `anyDependency`, `anyFile`, `anyGlob`: a single signal is enough.
- `allDependency`, `allFile`, `allGlob`: all those signals must be present.

## Configuring the catalog (rules, skills, and MCP)

**Where your additions are stored.** With chalc installed as a package (`npm i -g`), the rules, skills
and MCP you create or install go to `~/.chalc/` (or `CHALC_HOME`) and are **layered** over the package
catalog: with the same id, yours wins. Nothing is written inside the package (EACCES on global installs),
and nothing is lost on the next `npm update`. When you run chalc from a git checkout of chalc itself, it
keeps writing to `catalog/` and `rules/`, which is how a new skill is vendored.

The recommended way to maintain Chalc is interactively:

```bash
npm run configure
# or, if you ran npm link:
chalc configure
```

`configure` opens a menu to manage the catalog without editing JSON by hand:

| Option | What it does | Where it writes |
|---|---|---|
| Create a new rule | Creates a detection rule by files, globs, or dependencies | `rules/<id>.json` |
| Install a skill and add it to a rule | Downloads/copies the skill into the catalog and then asks which rule to wire it to | `catalog/skills/<id>/` + `rules/<id>.json` |
| Add an existing skill to a rule | Finds an already-installed skill and adds it to the chosen rule's `skills` | `rules/<id>.json` |
| Register a new MCP | Creates the MCP server definition | `catalog/mcp/<id>.json` |
| Add an existing MCP to a rule | Finds an MCP and adds it to the chosen rule's `mcp` or `optionalMcp` | `rules/<id>.json` |

The rule selector includes search by `id`, name, or language. For example, you can type
`angular`, `TypeScript`, `nest`, `python`, etc., and then pick the rule with arrow keys.

### Typical flow: adding a skill

```bash
npm run configure
```

1. Choose **Install a skill and add it to a rule**.
2. Paste the source: GitHub URL, `skills.sh` name, local path, or the full `npx skills add ...` command.
3. Chalc copies/vendors the skill into `catalog/skills/<id>/`. That's the permanent destination.
4. Chalc asks whether you want to wire it to a rule.
5. You search for the target rule and Chalc updates `rules/<id>.json`.

If the skill already exists, Chalc asks before replacing it. In direct/non-interactive mode you can use:

```bash
chalc install <fuente> --stack angular
chalc install <fuente> --stack angular --allow-exec
chalc install <fuente> --stack angular --force
```

Git/GitHub and `skills.sh` sources require running external tools (`git clone` or
`npx --yes skills add`). In interactive mode Chalc asks for confirmation before running them. In
non-interactive mode you must pass `--allow-exec` explicitly if you trust the source. Local paths
don't need that permission.

You can also paste full commands from the new skills CLI:

```bash
chalc install "npx skills add https://github.com/angular/skills --skill angular-developer" --allow-exec
```

### Keeping installed skills fresh: `chalc update`
Every installed skill keeps a manifest (`catalog/skills/<id>/.chalc-skill.json`) with its source and a
content hash. `chalc update` re-downloads each source, compares hashes, and replaces only what actually
changed — then regenerates `skills-lock.json` as a faithful mirror of the catalog:

```bash
chalc update --check                 # report only: up to date / outdated / error (writes nothing)
chalc update                         # apply updates (asks before running git/npx; --allow-exec skips the question)
chalc update angular-developer      # update only the given skill(s)
```

- A broken source doesn't abort the rest: it's reported per skill and the run continues.
- Catalog builtins (no source) are skipped and counted as non-updatable.
- After updating, re-run `chalc apply` on your projects to propagate the new skill content.
- Before replacing a skill, `update` shows its added, removed and modified files and asks **per skill**;
  without a terminal it applies only with `--yes`, otherwise the skill is skipped.
- A git source can be pinned to a commit with `<url>@<sha>`: chalc checks out exactly that commit.
- A third-party skill whose frontmatter declares `allowed-tools` or `hooks` is flagged on install, update
  and every `apply`. Credentials embedded in a source URL are rejected: use a git credential helper.

### Typical flow: adding an MCP

```bash
npm run configure
```

1. Choose **Register a new MCP**.
2. Define `id`, description, command, and arguments.
3. If it requires secrets, add the corresponding variable/env.
4. Chalc writes `catalog/mcp/<id>.json`.
5. You can wire it immediately to a rule as required (`mcp`) or optional (`optionalMcp`).

Conceptual MCP example:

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

A remote MCP uses `server.url` (https only) instead of `command`; doctor rejects an MCP that has both:

```json
{
  "id": "typesafe-docs",
  "kind": "http",
  "description": "Live TypeSafe documentation over remote MCP",
  "requiresSecret": false,
  "server": { "type": "http", "url": "https://docs.typesafe.ai/mcp" }
}
```

After configuring, check the catalog's health:

```bash
npm run doctor -- --yes
```

## Installing new skills (what keeps the system alive)

Skills from skills.sh (or any marketplace) land in `~/.claude/skills`, **never** in Chalc's catalog.
That's why Chalc installs them into a temp folder, **copies them into the catalog** (dereferencing symlinks), and
**wires them to a rule** by asking which stack they belong to. This way the rules fill up through use.

```bash
chalc install <fuente> [--stack <id>] [--allow-exec]
```

`<fuente>` can be:
- **Git/GitHub URL** — `https://github.com/owner/repo`, `.../tree/<rama>/<subcarpeta>`, or `*.git`.
- **skills.sh** — a name/URL; Chalc uses `npx skills add` under the hood and vendors the result.
- **Local path / folder** — a direct copy into the catalog.

For safety, Git/GitHub and `skills.sh` aren't run automatically in non-interactive mode:
use `--allow-exec` when the source is trusted. In interactive mode, Chalc asks before running.

After installing, Chalc asks **which stack it belongs to** (Angular, Nest, … or *Global* = all projects)
and writes the skill into `rules/<stack>.json`. From then on, every project of that stack receives it.
If the skill already exists, Chalc asks before replacing it; in non-interactive mode you must use `--force`.
Each vendored skill includes `.chalc-skill.json` with source, date, and content hash.

> You can also install **within the interactive flow** (`chalc`): it offers you *"Install a new skill?"*,
> wires it to a rule, and equips it right away in the current project.

## Working methods

Besides per-stack skills/MCP, Chalc can set up **methods** (ways of working), independent of the language.

### Spec-Driven Development (SDD)

The **specification is the source of truth**, not the code. Based on GitHub Spec Kit + AWS Kiro.
Five phases in order: **Constitution → Specify → Plan → Tasks → Implement**.

- **EARS**: requirements are written to be testable — `WHEN <evento> THE SYSTEM SHALL <comportamiento>` — with an id (`R1`, `R2`…).
- **Test-First (non-negotiable)**: no code before a test that **fails** (Red), approved. Then the minimal code (Green), refactor.
- **Mutation testing**: after Green/refactor, the tests must **kill mutants** (score ≥ 80%). The **quality gate** below is what checks it.
- **Traceability**: each task and each test points to a requirement (`R#`).

When you choose it in interactive mode, Chalc **shows a brief diagram** explaining SDD before integrating it, and asks the **project size**:

| Mode | For | Sets up in `specs/` |
|---|---|---|
| `lite` | small projects | `constitution.md` + `_template/{spec,plan,tasks}.md` |
| `full` | large projects | the above + `research.md`, `data-model.md`, `contracts/`, `quickstart.md` |

The method is injected into the assistant's file (`CLAUDE.md`, etc.) as rules, and leaves `specs/` in the project.
Without interactive: `chalc --method sdd:lite` or `chalc --method sdd:full` (or `--mode lite|full`).
The constitution, templates, and rules are in **es and en** (they follow the system language).

### Spec coherence: no tests or code without the story, a review, and your approval

A spec that does not say the same as the user story produces correct code for the wrong feature. So,
before letting anything move on to tests or code, the **gate** and the **advisor** demand three things
of the active folder (`.chalc/active-spec` or, if absent, the highest-numbered `specs/NNN-*`):

| Step | Who | What is checked |
|---|---|---|
| Mechanical coherence | the gate (`coherence` stage), no AI | `hu.md`, `spec.md`, `plan.md` and `tasks.md` of THAT folder exist (never those of an earlier one); the story has text and a `Source:`; every `HU-n` fragment appears verbatim in the story; every requirement `R#` is in EARS form and cites an existing `HU-n`; every `HU-n` is cited by some requirement; the plan and the tasks cite only real requirements; every task cites an `R#` and every requirement is covered by a task; no `[NEEDS CLARIFICATION]` is left; and, until you approve it, the plan against the real code: every path under "Code to change" exists in the repo, none under "New code" exists yet, and none leaves the repo |
| Review | the `analista` role, which is not the author | nothing invented, omitted or twisted with respect to the story; the plan fits the files it lists under "Code to change"; its entry in `.chalc/review.md` is tied to the **fingerprint** of story+spec+plan+tasks |
| Approval | **you**, in your terminal | `node .chalc/gate.mjs --approve-spec` asks you to type the folder name and seals that fingerprint in `.chalc/seals/<folder>.spec.json` |

```bash
node .chalc/gate.mjs --approve-spec
```

While anything is missing, the advisor answers `fix_specs` (with the file and line of each problem),
`call_role analista` or `approve_spec`, and the gate runs not a single test. Editing the story, the
spec, the plan or the tasks afterwards changes the fingerprint and invalidates the review and the
approval; ticking boxes in `tasks.md` does not.

The spec is drafted by the **`especificador`** role, which first reads the project's own rules
(`CLAUDE.md`, `AGENTS.md`), the constitution and the templates, and leaves anything ambiguous as a
question instead of making it up. The whole journey starts with the **`/chalc-spec`** command (in
Codex, `$chalc-spec`), which chalc leaves in every assistant: it fetches the story with `chalc spec`,
hands over the drafting and **stops** when it reaches your approval.

**The plan is written against the real code.** `plan.md` carries a mandatory "Real code" section with
two lists, one path per bullet in backticks:

```markdown
### Code to change
- `src/payments/coupon.service.ts`

### New code
- `src/payments/coupon-limit.ts`
```

A path that does not exist, a "new" one that already exists, or one that leaves the repo comes back as
`fix_specs` with its file and line. A list that is truly empty is written `- none`. To keep the reading
bounded in a large repo, the `especificador` starts from the project memory and a search by name
before opening files; the user story remains the only source of requirements, so code that contradicts
it stays as `[NEEDS CLARIFICATION]`. A spec you already approved is not checked again: the
implementation creates what was "new".

**Honest limit:** the approval refuses to run without an interactive terminal and, with the guard on,
the assistant is denied it; but whoever has a shell can fake a terminal or write the seal by hand. It
raises the bar and leaves a trace in the diff; it is not unbreakable.

### Sealed red: tests come first, and are not loosened afterwards

"Write the test first" used to be a sentence. Now it is a dated fact. In every task, the advisor answers
`red_task` until its tests are written and **registered as failing**:

```bash
node .chalc/gate.mjs --red
node .chalc/gate.mjs --red --skip "only the documentation changes"
```

| What is checked | How |
|---|---|
| The tests exist and fail before the code | `--red` requires changed test files, no changed production file, and the test command to fail; it records it in `.chalc/tdd.jsonl` with the fingerprint of each test |
| Nobody loosens a test to make it pass | the gate's `tdd` stage fails if a sealed test changed or disappeared; to really change it, it is made to fail again and registered again |
| No code without a red | with production code changed and no red for that task (or with a `--skip` waiver), the gate does not pass |
| The tests prove something | skipped tests (`skip`), focused ones (`only`), trivial assertions (`expect(true).toBe(true)`) and cases with no assertion at all are reported |
| Every requirement of the task has a test | traceability goes both ways: a test cites a real requirement, and no requirement of the task is left without a test citing it |

Adding tests after the red is allowed. Every task carries its tests **and** its code: there is no "tests"
task and a separate "code" task.

**Honest limit:** this proves there was a test that failed before the code and was not touched afterwards; not
that it is the right test, which is judged by whoever reviews (and by mutation, which measures whether the tests catch faults).

### Quality gate: closing a task is verified, not promised

Equipping a repo also drops a **quality gate** in it: `.chalc/gate.mjs`, real code with zero
dependencies that runs with plain Node, whether or not chalc is installed there.

The reason it exists: "run mutation testing and reach 80%" used to be a sentence in the rules that
nobody checked. An assistant could report a score without running anything. Now the score comes from
**parsing the tool's own report file** — never from its stdout, never from a summary someone typed.

```
node .chalc/gate.mjs           # closes a task: tests + build + mutation + static checks
node .chalc/gate.mjs --fast    # skips mutation (minutes), still builds — does NOT close a task
```

| Stage | What it checks | Where it comes from |
|---|---|---|
| tests | the repo's own suite | `test.command` |
| build | that the code compiles (`npm run build`, `tsc --noEmit`, `dotnet build`, `cargo check`…); if it does not, mutation does not run | `build.command` |
| mutation | score ≥ threshold and surviving mutants | the native report (Stryker, Stryker.NET, mutmut, PIT) |
| code | one thing per file, file/function length, parameters, nesting, empty `catch`, debug output, `any` | changed files |
| security | secrets in the code, disabled TLS, `http://`, concatenated SQL, `eval`, unescaped HTML, MD5/SHA1 | lines the task wrote |
| boundaries | imports crossing layers or features | same linter as `chalc verify` |
| traceability | every changed test cites a real `R#` | `specs/NNN-*/spec.md` |
| contract | every route of the contract exists in the code | `contracts/api.md` |

**What cannot be verified is blocked, never approved.** A missing tool, a missing report, or a report
older than the code you changed exits non-zero and prints the exact install command. Every run writes
`.chalc/gate.md` with the date, branch, each command with its real exit code and duration, the score,
the survivors and the findings — evidence you can read yourself.

A report without mutants blocks too, with one exception: if the tool ran, generated **not a single
mutant** in the task and **no changed line is code** (only imports, decorators —multi-line ones too— or
closers), mutation reads "not applicable: the changes have no mutable code". With a single line of logic,
or without knowing which files the task touched, it still blocks.

The build stage exists because a test runner can tolerate what the compiler does not: in an end-to-end run,
code that `tsc` rejected passed tests, mutation and review. A repo with nothing to compile sees it as "not applicable";
without the tool installed, it blocks with the command to install it.

Configuration lives in **`.chalc/gate.json`** (thresholds, commands, report paths). Re-equipping
regenerates the gate code and **keeps what you edited there**.

In a JS/TS project the commands come out with **your package manager**: the one in the `packageManager`
field of `package.json` or, if it declares none, the one of the lockfile (`pnpm-lock.yaml`, `yarn.lock`,
`bun.lockb`/`bun.lock`); with no signal, npm. The gate and the advisor speak the **project's language**
(`--lang`, or the one the manifest stores). And the mutation tool's temporary files (`.stryker-tmp/`,
`reports/mutation/`) are added to your `.gitignore` unless they were already covered.

Two **structure** checks go with the rest of the linter. The **complexity** one (`lint.maxComplexity`, 10
by default) counts the paths of every function the task touched: a short function can be tangled too.
And the **declared folders** one: `chalc init` writes the folders of the chosen architecture to
`structure.folders`, and a **new** production file outside them is reported (not the ones that already
existed, nor tests, nor root-level files; exceptions go in `structure.allow`).

### Task scope: what you changed, never the whole project

Every scoped stage above measures **the files this task changed**. That sounds obvious and it was not
happening: the gate used to diff against the base of the *branch* — every earlier task of the feature
included — and the reviewer's prompt asked for "the diff of the task" that nobody could give it,
because nothing marked where a task began. The hole was filled by the model, and it filled it the two
bad ways: reporting years-old debt, or skipping the review because "the diff is mostly somebody
else's work in progress".

The scope now has three sources, most specific first:

| Source | What it is | When it is used |
|---|---|---|
| `registry` | `.chalc/task.files`, the paths written during this task | no diff to check against; with a diff, it only informs |
| `baseline` | changes since the commit sealed when the last task closed (`.chalc/task.json`) | whenever git is available |
| `branch` | changes since the branch base | no baseline either |

**And never the whole project.** With no git and no registry the scope cannot be determined, and the
run is **blocked** — it does not fall back to the source tree. Reviewing everything is not reviewing
more, it is changing the question: a report carrying three years of debt buries today's task and gets
read diagonally, so the practical result of reviewing everything is reviewing nothing.

Every report says which files it reviewed, where that list came from, the reference it measured
against, and **what it left out**:

```
## Task scope

- Source: record of written paths (.chalc/task.files)
- Since: `a1b2c3d4e5`
- Files reviewed: `src/other-task-wip.ts`, `src/payment.model.ts`, `src/payment.service.ts`
- Reviewed although they were not in the record (the full diff always counts): `src/other-task-wip.ts`
```

The record **cannot narrow the review**: when a diff is available the whole diff is reviewed and the
record only says which changes were not written down. It used to leave them out, which let a task close
with code written through Bash, by a generator, or by recording a clean file by hand.

#### What the gate guarantees and what it does not

The gate is built for an agent that **cooperates**, not an adversarial one. It raises the bar — the
evidence is tied to the evaluated commit and to a fingerprint of the reviewed content; a future date
does not count; a `review.md` entry only counts for the evaluated or the current commit; if `gate.json`
is relaxed since the previous task closed, the report says so at the top — but it is **not tamper-proof**:
whoever can write to the repo can edit `gate.json`, recompute the fingerprint or write the state by hand,
because there is no local secret an agent with a shell cannot read. For guarantees against a hostile
agent, run the gate in CI on the commit, out of the agent's reach.

The gate seals the baseline and clears the registry **when a run closes a task** — never on a run that
failed or used `--fast`, which would move the reference into the middle of the task in progress. And
`chalc` fills the registry on its own while you use its shell; for Claude Code or Codex, paste the
recording hook documented in `.chalc/gate-hook.md`. Without it nothing breaks, but the scope falls
back to the diff, which matters if you commit at the end of the feature rather than task by task: the
baseline is a commit, so with no commits in between the diff cannot tell one task from the previous
one.

### Duplication stops being an opinion

The gate gains a seventh stage. It compares the files the task touched against the **whole source
tree** and reports repeated blocks with the path and line of both copies:

```
src/pago.service.ts:6 — 7 lines identical to "src/factura.service.ts:6"
```

It catches the case that hurts most: **you copied from a file you never opened**. The reviewer could
not see it — it has one task's diff in front of it, not the repo — and the gate did not measure it
either: spec 007 had left it out of scope for fear of false positives.

Three brakes address that fear:

- **It only counts if you touched one of the two ends.** A repo with history has plenty of old
  duplication; dumping all of it would bury today's work.
- **Lines the grammar repeats do not count**: imports, lone closers, `else`, decorators. Five
  `import` lines followed by a `}` look identical across half a repo.
- **String contents ARE compared.** Blanking them made the `es` and `en` tables of any bilingual
  frame identical. Running the stage on this very repo exposed it: 81 findings, nearly all language
  tables. With strings preserved: 19, and real.

It is tuned in `.chalc/gate.json`:

```jsonc
"lint": {
  "duplication": { "enabled": true, "minLines": 6, "maxFiles": 4000 }
}
```

The minimum is measured in **significant lines**, not file lines. And the reviewer stops opining on
what a script now measures: its share becomes the duplication no script can see — two functions
doing the same thing with different names and a different shape.

**When a gate command changes.** If `test.command`, `build.command` or `mutation.command` in `gate.json`
differ from what the task sealed, the gate **blocks before running anything** (`commands-unsealed`): a
change in the repo cannot make the hook run a new command at the end of every turn. Review the change
and re-seal it yourself:

```bash
node .chalc/gate.mjs --seal
```

### Security is measured and reviewed on every task

OWASP lived in skills the model opened "when it seemed warranted", which is to say almost never.
Now it enters the cycle through three doors, and none depends on someone remembering:

**1. While writing.** The method's "Secure code" hard rule requires opening the global
`secure-coding` skill BEFORE writing code that touches external input, authentication, permissions,
secrets, storage, network, cryptography or logs. It is short on purpose: an OWASP Top 10 table and,
for mobile apps (Flutter, Android, iOS), the 8 MASVS groups (`flutter_secure_storage`, pinning,
`usesCleartextTraffic`, deep links, WebView, `--obfuscate`…). Each category points to the exact file
in the third-party skills, which are never edited.

**2. In the gate.** The `security` stage runs after `duplication`, only over the lines the task
wrote, and blocks what can be stated with a file and a line in TS/JS, Dart, C#, Java, Kotlin and
Python:

| Rule | Detects |
|---|---|
| `hardcoded-secret` | keys with a known shape (AWS, Google, GitHub, Stripe, Slack, private key) and secret names holding a literal. It names the secret, never copies its value |
| `tls-disabled` | `badCertificateCallback => true`, `rejectUnauthorized: false`, `verify=False`… |
| `insecure-transport` | `http://` to a non-local host |
| `sql-concat` | SQL built with `+` or interpolation instead of parameters |
| `dynamic-eval` | `eval`, `new Function` or a shell command built from data |
| `unsafe-html` | `innerHTML`, `dangerouslySetInnerHTML`… with unsanitized data |
| `weak-hash` | MD5 and SHA1 |

A false positive is justified on the same line or the one above, with a reason of at least three
words, and it is listed in `gate.md` under "Security suppressions":

```
// chalc-allow: weak-hash — Excel's RC4 requires MD5 by specification
```

Turning the stage off (`"security": { "enabled": false }` in `.chalc/gate.json`) is possible, but the
report says so: "disabled in .chalc/gate.json".

**3. In review.** The `seguridad` role runs on every task, before the reviewer, and reviews what a
regex cannot see: authorization (IDOR), session, sensitive data, input validation, SSRF,
deserialization. It cannot say `OK` on its word: it leaves **one line per category** in
`.chalc/review.md` (A01–A10, plus MASVS on mobile) with `reviewed — file:line` or `n/a — reason`, and
**the advisor checks it**. If a category is missing, if what was reviewed is not lines from the task,
or if an "n/a" does not say why, the task does not close: it answers `ask_human`. A finding comes
back as `fix_review` with the instruction to start with a test that demonstrates the vulnerability,
and the reviewer then checks that the fix attacks the cause.

### Project memory: what was learned is not repeated

Every session used to start from scratch, and a mistake the project had already fixed could come back
in another spec. Now chalc **learns from its own cycle** and hands each task only what applies:

- **It writes itself, with no tokens.** When a task closes (`tick_task` carries the command
  `node .chalc/memory.mjs capture`), chalc stores the `Learned rule (<concept>): …` lines the roles
  left, the tasks marked `[bug]` and each `chalc-allow` with its reason. The model does not decide what
  to store.
- **It is organised by concept, not by word.** "money", "plata", "currency" or "fee" are `dinero`: a
  rule learned with "amount" reaches a spec that talks about "fees". A base dictionary brings the
  frequent concepts (without ambiguous words such as `card` or `path`), and the repo learns its own.
- **Lazy loading.** Nothing is loaded at session start. The advisor works out which concepts the task
  talks about —its text and its `R#`; otherwise the spec's `Concepts:` line— and puts at most 5
  one-line entries in the `work_task` and `call_role` reasons. With 20,000 entries (5 MB) the search
  takes ~0.1 s and still returns a few lines: the AI never reads the file.
- **It is enforced.** Each role confirms in its entry every rule it received (`complies`, `violates`
  or `n/a — reason`); if one is missing, the advisor answers `ask_human`. A rule whose code changed is
  flagged as possibly stale.
- **Shared.** It lives in `.chalc/memory/` and is committed: any assistant and the whole team read it.
  Equipping again regenerates the code, never the data.

```
node .chalc/memory.mjs search <words>   # at most 8 lines
node .chalc/memory.mjs get <id>         # the detail of one entry
node .chalc/memory.mjs concepts         # the concepts, for writing a spec
```

**One memory for the whole team.** With a worktree per spec, memory is still one: from the worktree of any spec,
the main repo's memory is read and written, so what one developer learns is read by the others **at once**, without
waiting for anyone to merge branches.

- **It is captured when there is something to learn**: when a delivery is rejected, the `Learned rule (…)` left by the
  reviewer enters memory at that moment, with its origin (spec and role). And every time the gate does not pass, each
  broken rule is noted and **adds up** if repeated; noting never changes the gate's result.
- **It reaches whoever is working**: each role's order carries up to 5 current lessons —promoted ones first, then those
  sharing a concept with its spec— and how to read their detail.
- **From lesson to team rule, you decide**: `node .chalc/memory.mjs candidates` lists what was repeated twice
  or more; `node .chalc/memory.mjs promote <id>` (and `demote <id>`) only work from an interactive terminal.
  There is a cap of 20 promoted: an order with too many rules teaches reading none.

Honest limit: a lesson handed over is not a lesson applied; it is proven that it was in the order, not that the model followed it.

### Reviewer agent: what the gate cannot measure

The gate measures and does not opine. Next to it, each repo gets a **reviewer agent** in its target's
format (a real subagent in `.claude/agents/` for Claude Code; a section of the managed block in
`AGENTS.md` plus [an agent of its own](#each-role-as-an-agent-of-your-assistant) for Codex, Antigravity,
Cursor and Copilot). It reads `.chalc/gate.md`, the task's diff, the
constitution and **that repo's active skills**, and judges what only reading can tell: whether the
test verifies the requirement or merely accompanies it, whether the abstraction is right, whether the
name says what it does.

It answers `OK` or a numbered list with `file:line`. **It does not modify files**, with a single
exception: it appends its verdict to `.chalc/review.md`, append-only. Without that trace, the advisor
could not verify that the review happened.

### Roles with a contract

Each role's scope is declared **once, as data**, in `catalog/agents/<id>/contract.json`:

```jsonc
{
  "id": "revisor", "order": 10, "cadence": "task",
  "writes": [".chalc/review.md"],
  "forbiddenWrites": ["**"],
  "tools": ["Read", "Grep", "Glob", "Bash", "Write"]
}
```

Both the permissions the target grants and the prose the role reads come from there, so they cannot
drift apart. And there is a hard check: **a role that declares nothing in `writes` cannot receive a
write tool**, and `Edit` is never granted — writing your own logbook and modifying someone else's
code are not the same permission.

**Honest limit:** the roles need `Bash` (for `git diff` and `git rev-parse`) and `Write` (for their
logbook), and Claude Code cannot narrow those tools to a path inside a subagent. That a role only writes
to `.chalc/review.md` is therefore a **convention** its prompt imposes, not a permission the assistant
enforces. What is guaranteed is the effect: if a role touches code, the fingerprint of the gate evidence
stops matching and the advisor asks for the gate to run again before the task can close.

There are three roles today, and they do not overlap:

| Role | When | What it judges |
|---|---|---|
| `seguridad` | every task, before the reviewer | OWASP Top 10 (plus MASVS on mobile), with a checklist the advisor checks |
| `revisor` | every task | two axes: **Spec** (one line per task `R#`, which the advisor demands) and **Standards** (constitution, skills, Fowler smells); that security fixes are real |
| `endurecedor` | when the feature closes | invalid input, error paths, edge cases, failing dependencies |

**Cadence** matters because of cost: every pass is a model call. Running the hardener on all twenty
tasks of a feature multiplies that cost twentyfold to find almost exactly what it would find at the
end. It is tuned per repo in `.chalc/gate.json`:

```jsonc
"flow": {
  "roles": [
    { "id": "seguridad",   "order": 5,  "cadence": "task",    "required": true, "checklist": "owasp" },
    { "id": "revisor",     "order": 10, "cadence": "task",    "required": true },
    { "id": "endurecedor", "order": 20, "cadence": "feature", "required": true }
  ]
}
```

**A change after the last task is reviewed too.** If, with every task ticked, the code changes and the
gate measures again, the advisor asks again for the task roles that had already reviewed before the
`endurecedor` and before `done`. And while the evidence is current, checklists are validated against the
scope that evidence measured, which is the one the role received.

**The reviewer judges on two axes.** *Spec*: each requirement the task cites, with a line `- R<n>: complies |
violates | n/a — file:line or reason` that the advisor demands like the OWASP checklist; and whether the
requirement really reaches the user (a module nobody imports meets nothing). *Standards*: the
constitution, the skills and twelve Fowler smells as judgement calls, never as violations. Findings are
tagged `[spec]` / `[standards]` and are not mixed across axes. Adapted from the `code-review` skill of
[mattpocock/skills](https://github.com/mattpocock/skills) (MIT).

**A role remembers its own findings.** When a role left `FINDINGS: n` and is called again, the advisor
hands it those findings with their number, and its new entry has to answer each one —
`- Finding <n>: fixed | not fixed — file:line` or `n/a — reason`. One left unanswered keeps the task
open, and an `OK` that admits a finding is not fixed contradicts itself. The rule is written once, in
`catalog/agents/_shared/`, and the three roles receive it; it also tells them to form their judgement
from the diff, the spec and the evidence before reading the author's explanations.

**Adding a role is adding a folder**: its contract and its prompt in both languages. All five targets
project it and the advisor sequences it without a code change.

> **A role's tools are narrowed only in Claude Code and Copilot.** In Claude Code reviewers do not get
> `Edit`; in Copilot the closed roles go without `edit`. Both keep the terminal: that narrows them, it does not
> lock them. In Codex, Antigravity and Cursor each role has its own agent and its section in `AGENTS.md`, but its
> scope is an **instruction, not a restriction**. What holds in all five is that a review that changed something
> does not count (`team.mjs verdict`); what the guard adds in each one is in
> [Assistant guards](#assistant-guards-what-it-does-not-do-without-you).

### Flow advisor: the next step is decided by state, not by memory

The gate measures and the reviewer judges, but for a long time **the order in which they were used
lived in prose** inside the hand-off. Nobody read `.chalc/gate.md` back: you could run the gate, keep
touching code, and tick the task with already-stale evidence.

Equipping also leaves an **advisor**: `.chalc/next.mjs`, read-only and dependency-free.

```bash
node .chalc/next.mjs
```

```text
NEXT_ACTION: run_gate
REASON: You touched code at 15:04 and the evidence is from 14:32: it measures the old code.
COMMAND: node .chalc/gate.mjs
```

It reads the repo's real state — evidence date, gate verdict, reviewer log, `tasks.md` checkboxes,
changed files — and returns **one** action from this table, the first that applies:
`blocked_config`, `fix_specs`, `approve_spec`, `run_gate`, `fix_gate`, `call_role`, `fix_review`,
`tick_task`, `red_task`, `work_task`, `approve_feature`, `done`. If it cannot tell where things stand, it answers `ask_human` and hands control back instead
of guessing.

`NEXT_ACTION` and `COMMAND` are **never translated** (the assistant consumes them); `REASON` is in
the spec's language and always cites the datum that produced the action. A green from a `--fast` run,
or from another branch, does not close a task: it goes back to `run_gate`.

`blocked_config` is decided from the fields of `.chalc/gate.json` (`test.command`, `mutation.command`),
read at every step: filling in the missing command by hand unblocks it, with no need to equip again.

The reviewer gate is tuned in `.chalc/gate.json`:

```jsonc
"flow": {
  "review": { "required": true }                    // require the reviewer before ticking
}
```

Your two approvals, the **spec** and the **close**, are deliberately not in there: they have no
switch. Between the two there is no per-task approval: the team works on its own. With every task
done, measured and reviewed the advisor answers `approve_feature` and stops; the close is yours:

```bash
node .chalc/gate.mjs --approve-feature
```

It requires the approved spec, every task ticked and a **full** gate run that passes; it asks you to
type the folder name and seals that spec and that evidence in `.chalc/seals/<folder>.feature.json`. If
the spec changes or the gate measures again, what was approved is no longer what is there and it is
asked for again. Each approval appends a line to `.chalc/approvals.jsonl` (what, on which commit, when).

The hand-off printed by `spec-ia` and `feature` no longer recites steps: it tells the assistant to
consult the advisor and obey its `COMMAND` until it answers `done`. In a full-stack feature the cycle
is **per repo**, naming each side's advisor, and switching repos before closing the current one is
forbidden.

> Chalc **never installs the hook** that would run this automatically: hooks execute on their own and
> `.claude/settings.json` is committed, so enabling it would impose a command on everyone who clones
> the repo. The ready-to-paste block and the reasoning are left in `.chalc/gate-hook.md`.

### Assistant guards: what it does not do without you

The rules in `CLAUDE.md` ("do not commit without my go-ahead", "do not read the `.env`") are
instructions: an assistant that forgets them finds nothing in its way. With Claude Code, chalc leaves a
third optional hook in `.chalc/gate-hook.md`, a `PreToolUse` guard (`node .chalc/gate/guard.mjs`) that
looks at every action before it happens:

| Action | What happens |
|---|---|
| `git commit`, `git push` | it asks you: the go-ahead is yours, at the exact moment |
| forced push (`--force`, `-f`, `--force-with-lease`, `+branch`) | blocked |
| the same inside a shell (`bash -c "git push"`, `sh -c`, `zsh -c`) | same as typed directly |
| reading credentials (`.env`, `.envrc`, SSH keys, `.npmrc`, `*.pem`, `*.tfvars`, `kubeconfig`, `.docker/config.json`…) by any tool or command | blocked; `.env.example` and other value-less templates can be read |
| `Grep` that returns content over a whole folder (it could pull a secret line by line) | it asks you; narrowed by `type` or a concrete `glob` it passes |
| `rm`, `rmdir`, `find -delete` outside the project, on the whole project, or on an unresolvable target (`$VAR`, `$(…)`, `~`, `{a,b}`) | blocked; deleting inside the project works as usual |
| approving the spec or the close (`node .chalc/gate.mjs --approve-spec`, `--approve-feature`), however it is written | blocked: you approve them, in your terminal |
| a role that only reviews, or the `lider`, writes with `Write`/`Edit` a file that is not its review log | blocked; through Bash it is not prevented, it is detected (the gate evidence stops counting) |
| a role that does write, on what its contract forbids: the `desarrollador`, the evidence (`.chalc/evidence/`, `.chalc/gate.state.json`, `.chalc/tdd.jsonl`…) | blocked; it is a reinforcement where the guard can tell the role (table below); in all of them, the protection is the packet's fingerprint and expiry |

When the action passes it answers nothing (answering `allow` would bypass your permissions), it never
breaks or hangs the turn, and the reason comes in the repo's language. **Honest limit:** it reads
commands without running them, so it raises the bar but is not unbreakable — it is a net for the
assistant's slips, not a security boundary.

Unlike the other hooks, chalc can install this one, **only if you ask for it**, and only in your local
file `.claude/settings.local.json` (never in the committed `.claude/settings.json`). `chalc init` asks you,
with yes by default; elsewhere it takes the flag:

```bash
chalc --guard        # enables the guard + "ask" permissions for git commit / git push
chalc --no-guard     # removes only what chalc added; the rest of your settings stays
```

Next to the hook it writes two native `ask` permissions (`Bash(git commit *)`, `Bash(git push *)`), which
Claude Code applies even inside a chain (`npm test && git push`). When you tell it to commit or push, you
accept the prompt and it happens; if you did not, you reject it. Whatever was already in the file is kept, a
file that is not valid JSON is left untouched with a warning, and the file is added to the `.gitignore`.

**With the other assistants** the guard is only a reinforcement, and it cannot be installed in all of them:

| Assistant | Base guarantee | Reinforcement with `--guard` | Tried in the real assistant |
|---|---|---|---|
| Claude Code | `team.mjs verdict`: a review that changed something does not count | everything in the table above, in `.claude/settings.local.json` | yes |
| Codex | the same, `team.mjs verdict` | `.codex/hooks.json`: what a role may not write (also inside a patch over several files) and the command rules; a hook cannot ask there: a plain `git commit` **passes** (the gate's git hooks measure it) and `git push` **is blocked**; skipping the hooks or forcing the push is blocked as always | no: it comes from its documentation |
| Copilot | the same, `team.mjs verdict` | none of its own: we could not confirm the format of its hooks file. According to its documentation, Copilot CLI also reads `.claude/settings.local.json`: if you enabled the guard there for Claude Code, it may run it | no: it comes from its documentation |
| Antigravity | the same, `team.mjs verdict` | `.agents/hooks/<role>.json` for each role that only reviews or coordinates, named in its agent; it only looks at `write_file` and `edit_file`, not at shell commands | yes, with its CLI 1.6.4 (2026-12-24): it denies writing outside the role's own files, also with the role launched as a subagent. File writes only |
| Cursor | the same, `team.mjs verdict` | none: its hook does not say which role is acting, so there is no telling whom to block | no: it comes from its documentation |

`chalc --target codex --guard` writes it for Codex, and `--target antigravity` for Antigravity; `--no-guard`
removes it from all of them. In Codex your part is missing: trusting the project and approving the hook with
`/hooks`; chalc does not bypass that, and until then it does not run. Those files belong to the
project, they are not local: chalc does not add them to the `.gitignore`, so whether to version them is up to you.
In Codex the command names `.chalc/gate/guard.mjs` from the root: open the assistant there. Antigravity launches its
own from `.agents/hooks/`, and the guard takes as root the project where it is installed. Whatever the guard does not
recognise —another event shape, a role that is not listed— it lets through.

### Git hooks, integrity and CI: what does not depend on the assistant

An assistant's hooks exist only in that assistant. **Git** hooks run with any of them, and also when a
person commits. When equipping a git repo, chalc leaves two in `.chalc/hooks/` and activates them
(`core.hooksPath`):

| Hook | What it does |
|---|---|
| `pre-commit` | if the commit carries code, it runs the fast gate (`--fast`) and refuses the commit unless it passes; a docs-only or specs-only commit runs nothing |
| `pre-push` | it does not run the gate: it requires that the changed code was already measured by a **full** run that passes, on the content as it stands |

```bash
node .chalc/gate.mjs --hook pre-commit
node .chalc/gate.mjs --hook pre-push
```

If your project already uses its own hooks (`core.hooksPath` points to another folder, such as
`.husky`), chalc **does not touch them**: it leaves its own in `.chalc/hooks/` and tells you the two
lines above so you can add them to yours. Skipping a hook (`git commit --no-verify`) is a person's
decision; with the guard on, the assistant is blocked from doing it.

**Integrity.** Equipping writes `.chalc/integrity.json` with the fingerprint of every tool in `.chalc/`.
If one does not match (someone edited the gate that measures them) the gate refuses to measure and says
which. `chalc verify` goes further: it compares them with those of the installed chalc, which lives
outside the repo.

**CI, only if you ask.** With `--ci`, equipping writes `.github/workflows/chalc.yml`, which on every
push and pull request runs `node .chalc/gate.mjs --ci`: integrity of the tools, and coherence and
approval of the active spec. It installs no dependencies and runs none of your tests: that is your own CI's job.

```bash
chalc --ci
```

**Honest limit:** the integrity manifest lives in the same repo it protects, so whoever alters a tool
can redo its fingerprint; what is gained is that the change shows up in the diff and in CI. And
`pre-push` measures "what changed" since the previous task was closed: in a repo with no closed task
yet it has nothing to compare against.

### Live board: see where it is while it works

Use the **`/chalc-live`** command (in Codex, `$chalc-live`) —or ask the agent how it is going— and it answers with
a URL: the command and the method rules tell it to run `node .chalc/live.mjs`, which starts a local page in the background and returns at once. The page refreshes
itself every 2 s and shows:

- **Full screen, with a side bar**: the project's specs (the current one marked, with its progress), section
  navigation and a chip with what the agent is doing —*working* (and which role is inside) or *idle*, with the
  explanation on hover—, so a page that does not move never looks stuck.
- **The summary**: a headline ("Task T1 (1 of 1) · gate BLOCKED on security and duplication · next: fix what
  the gate reports"), the advisor's reason, and progress, tokens, time and roles up to date.
- **The SDD flow** of the feature: constitution → spec → plan → tasks → implementation (TDD + mutation) →
  gate → roles → close, each phase done, in progress, pending or with problems.
- **The last gate** with its verdict as a stamp and its stages in a lane: picking one opens **why** in a panel
  beside it, in the same words as `.chalc/gate.md`. And **token and time bars per task**.
- **The tasks**, opening with a click: their `R#`, status, tokens (input, output, cache read and write), time
  and their own activity.
- **The roles' notes as they wrote them**, pass by pass: verdict, task in progress, and every line in full
  —numbered findings, `R#`, checklist categories, follow-ups on findings— with its mark.
- **What is missing** and each agent's **live activity**.

All of the above comes from files in the repo and works the same with any target (Claude, Codex, Antigravity,
Cursor, Copilot). Activity, tokens and time come from the activity hook (`.chalc/gate-hook.md`, Claude Code only): on each
event it reads **only what is new** in the transcript of the session and of each role, counts each message
once and charges it to the task in progress. What happened with no task in progress (the spec, the plan) is
added to the total and shown apart. If you enable the hook in the middle of a session, what came before in
that session falls on the task in progress.

Viewing the board uses no tokens. The **Evals** tab also lets you create drafts, validate them, approve
runs and apply changes after reviewing the diff. The board listens only on `127.0.0.1`, checks the `Host` header and shuts
down after 15 minutes with nobody looking (`--idle <minutes>` changes it). The activity log keeps who, what
and where, never content, with secrets redacted. Its files (`.chalc/live.json`, `.chalc/activity.jsonl`,
`.chalc/usage.json`) belong to the machine and the session: the `.gitignore` that `chalc init` creates keeps
them out.

### Team state: where each spec stands, taken from facts

With several specs under way, the advisor (which speaks about one folder) and a single-task board are not enough.
Every equipped repo carries **`.chalc/team.mjs`**, the team ledger. It is not a model and launches none: it stores
dated facts and shows them.

```
node .chalc/team.mjs status                              # the table: each feature, its lead and its specs
node .chalc/team.mjs report --feature <name>             # the report for the feature
node .chalc/team.mjs block --spec <folder> "<reason>"    # a role that cannot go on leaves it written down
node .chalc/team.mjs event <type> key=value…             # what the orchestrator and the roles record
```

- **An append-only ledger** (`.chalc/team/ledger.jsonl`): one line per event, dated by the ledger and not by
  whoever sends it. An unknown type or a missing field is refused and nothing is written.
- **`.chalc/team/status.json` is derived only from the ledger** and rewritten whole, atomically, on every
  event: editing it by hand changes nothing. It carries what is waiting for the user (which feature, why and with
  which command) and, per feature, its lead and its specs: state, worktree, branch, developer launcher and tier,
  phase (`RED` or `GREEN`), task, attempt out of a maximum, last gate, last finding, block reason and last signal.
- **Possibly stalled**: a spec in development with no signal beyond the threshold is flagged, without changing
  its state. The threshold and the attempt cap are set in `.chalc/team.json` (`stallMinutes`, 20; `maxAttempts`, 3).
- **One team even with worktrees**: from the worktree of a spec, the ledger is the one of the main repo.
  `--root <path>` sets it by hand.
- **The report is not written by a model**: per spec, its final state, the attempts, each rejection with its
  reason and the last gate. And it always carries the **"What was NOT verified"** section —specs not integrated,
  without a full gate run that passes, close not approved—, also when it is empty.
- **On the board**: `/chalc-live` shows the *Team* section as soon as a feature is registered.

The ledger and the state belong to the machine and stay out of git; the tools are covered by
`.chalc/integrity.json` and by `chalc verify`. Honest limit: it is a local file that anyone with a shell can
edit. What is gained is that the state and the report come from one place and from facts, not from a summary.

### Worktrees and waves: one spec, one developer, one worktree

The unit of parallelism is the **spec**, not the task: a developer does all the tasks of their spec in series,
in a worktree and a branch of their own —also when there is a single spec—, and nobody works on your branch.

Each `plan.md` declares its scope (the templates already carry it):

```
Touches:
- src/pagos/**
- test/pagos/**

Depends on: 027-checkout
```

```
node .chalc/team.mjs open --feature <name> <folder…>      # which specs make up the feature
node .chalc/team.mjs waves --feature <name>               # splits them into waves
node .chalc/team.mjs start --spec <folder>                # creates its worktree and its branch chalc/<name>
node .chalc/team.mjs deliver --spec <folder>              # from the worktree: records the delivery
```

- **Waves**: two specs whose `Touches:` overlap never share a wave, and a spec goes after all the specs it
  depends on. A spec without `Touches:` goes alone: without knowing what it touches, no clash can be ruled out.
- **Only what is approved gets scheduled**: a spec without your seal, or edited after sealing, leaves the whole
  feature unscheduled. So does a dependency outside the feature, or a cycle.
- **`start`** creates the worktree in a folder next to the repo (`<repo>.chalc-wt/<name>`; `worktreesDir` in
  `.chalc/team.json` changes it), pins the active spec in it without dirtying it and records the base. It refuses
  if the spec is not scheduled, if an earlier wave is not integrated, if the spec or its seal is uncommitted, or
  if the branch or the folder already exists. chalc does not delete worktrees: that is yours.
- **`deliver`** compares what was committed since the base against `Touches:` and **lists the out-of-scope
  files**; with any, with uncommitted changes or with no commits, there is no delivery. The folder of the spec
  itself and the gate evidence (`.chalc/gate.md`, `.chalc/gate.state.json`, `.chalc/review.md`, `.chalc/tdd.jsonl`)
  are always in. Widening `Touches:` to sneak a file in does not work: the plan is sealed and editing it leaves the spec unapproved.

Honest limit: `Touches:` is written by whoever drafts the plan and approved by you; if it is wrong, so are the
waves. The delivery checks the diff against what was declared, not that what was declared was right.

### Roles and launchers: who does what, with which agent and which model

Two commands, **one engine**: **`/chalc-spec <source>`** for one story and **`/chalc-teams <sources…>`** for
several (in Codex, `$chalc-spec` and `$chalc-teams`). One spec is a team of one: same lane, one developer.
The session where you launch it is the **orchestrator**, the only voice towards you; chalc **launches no model**:
it hands each role its order and says what it is launched with.

| Role | What it does | Default tier |
|---|---|---|
| `especificador` | Drafts spec, plan and tasks from the verbatim story | alto |
| `analista` | Reviews the spec against the story (author ≠ reviewer) | alto |
| `lider` | One per feature: dispatches, collects verdicts, reworks or escalates. Writes no code and does not talk to you | alto |
| `desarrollador` | One per spec, in its worktree: registered red → minimal code → gate, task by task. Carries its own secure-coding rules, which do not replace the `seguridad` review | **medio** |
| `seguridad` | OWASP A01–A10 on every delivery | alto |
| `revisor` | Requirements and project rules on every delivery | alto |
| `disenador` | Only with an interface: decides the composition of each screen in `design.md`, before your approval | alto |
| `endurecedor` | Reviews what was integrated, once per feature | alto |

The instructions of each role live in **`.chalc/roles/<role>.md`**, the same for any assistant and covered by
integrity. What each one runs with is set in **`.chalc/team.json`** (created on equip and never overwritten):

```json
{
  "maxParallel": 3, "maxAttempts": 3, "stallMinutes": 20,
  "models": { "economico": "haiku", "medio": "sonnet", "alto": "opus" },
  "roles": {
    "desarrollador": { "launcher": "comando", "tier": "medio", "command": "<agent> <non-interactive mode> {orden}", "skills": ["clean-code", "solid-principles"] },
    "revisor": { "launcher": "nativo", "tier": "alto", "command": "", "skills": [] }
  }
}
```

- **`launcher`**: `nativo` (a subagent of the assistant itself) or `comando` (the non-interactive line of ANOTHER
  agent, with `{orden}` and, if you want, `{carpeta}`). A command without `{orden}` or with `& | < > ( ) ^ % !` is not handed over.
- **`tier`**: `economico`, `medio` or `alto`. Whoever writes the code does not need the most expensive model: what
  they write is measured by the gate and by those who review it.
- **`models`**: which model each tier runs with in Claude Code; written as `model:` in `.claude/agents/<role>.md` when
  equipping (the other assistants, in [their own agent](#each-role-as-an-agent-of-your-assistant)). Empty or `inherit` = the session's. Change it here and equip again: those files are regenerated.
  **For another assistant**, a block with its name (`claude`, `codex`, `copilot`, `cursor`, `antigravity` or
  `comando`): `"models": { "alto": "opus", "comando": { "alto": "<model>", "medio": "<model>" } }`. The loose
  keys are still Claude Code's. By default only Claude Code and Antigravity (`flash`/`pro`) carry a model:
  the names of the others depend on your provider and chalc does not invent them. A command can receive the model of
  its tier with `{modelo}` (`<agent> exec -m {modelo} {orden}`); if it asks for it and none is declared in
  `models.comando`, it is not dispatched. The order names the model of the tier per assistant. A model name is a
  plain identifier (letters, numbers and `. _ - : / [ ] =`): anything else is ignored and never reaches a
  file or a command.

```
node .chalc/team.mjs dispatch --spec <folder> --role <role>   # writes the order and says what it is launched with
node .chalc/team.mjs verdict --spec <folder>                  # reads the review log of the delivery
node .chalc/team.mjs rework --spec <folder>                   # rework, relaunch or escalate a rejected delivery
```

- **The order** (`.chalc/team/orders/`) carries the role's instructions, the folder it works in, **the project's
  own rules that exist** (`CLAUDE.md`, `AGENTS.md` —also those nested in what the spec touches—,
  `.cursor/rules`, `.github/copilot-instructions.md`), its skills, the spec, the attempt, the finding to resolve and
  the commands it reports with.
- **A delivery requires evidence**: every task ticked and a full gate run that passed THAT
  code; a later code commit makes it stale.
- **Each delivery leaves its evidence packet** in `.chalc/evidence/<folder>.json` of the worktree: commit, files, gate,
  registered reds, probes, measurement and **which requirement nothing covers**. `deliver` builds it from what the tools
  left, not the role; it goes stale if the code changes, and editing the packet or any of its sources shows, because its
  fingerprint stays in the team log. It is the same with any assistant. What it does **not** guarantee: whoever controls
  the terminal can fabricate a result before delivering.
- **The verdict comes from the log**: each required review role (`flow.roles` in `.chalc/gate.json`) signs in
  `.chalc/review.md` of the worktree on the delivered commit. A role with findings rejects; approving takes
  all of them. A role's word without an entry does not count.
- **A reviewer does not write, with any assistant**: when the verdict is asked for, `team.mjs` compares the worktree
  with the delivered commit. A file modified, added or deleted other than `.chalc/review.md`, or a later commit,
  voids the review: no signature counts, the files are named and the spec goes back to its developer. Closing the
  feature does the same on the integrated code. It depends on no guard: what is left on disk is what counts, whether
  it was written with an editor or with a command. What chalc's tools write and what the project ignores in git do
  not count. What it does **not** prevent: writing a file and undoing it before the verdict.
- **Rejection with a cap**: it goes back to the same developer up to `maxAttempts`; once used up, it is relaunched
  **once** with the next tier; if that fails too, it is escalated and shows under "Waiting for the user".
- **Inside the worktree of a spec** (branch `chalc/<folder>`) the advisor asks for no reviewers and no close: with
  everything done and measured it says to deliver. Outside it nothing changes: the per-task cycle stays as it was.

Honest limit: chalc validates the shape of the command, not that the agent exists or obeys. Per-role
permissions are only real where the assistant supports them; elsewhere they are an instruction. It is not proven
that a model read the rules; it is that they were handed over in the order.

### Integration and close: what is approved is joined apart, and the final merge is yours

Each spec passing on its own does not say they pass together. What was reviewed is joined in a branch of its own,
**`chalc/int-<feature>`**, in its worktree; **your branch is not touched**.

```
node .chalc/team.mjs integrate --feature <name>     # joins what was reviewed, one at a time, and measures each merge
node .chalc/team.mjs journey --feature <name>       # runs the probes of every spec again, now joined
node .chalc/team.mjs close --feature <name>         # says whether the feature is ready, and records the close
```

- **One at a time, by waves**: after joining each spec the project's tests run (`test.command` in
  `.chalc/gate.json`; `setup` in `.chalc/team.json` prepares the dependencies first if you define it).
- **Two green branches that break together**: the merge of the one that just came in is undone, that spec is
  **rejected by `integracion`** —with its name and how to bring what is integrated into its branch— and integration stops.
- **Evidence is not a conflict**: `.chalc/review.md` and `.chalc/tdd.jsonl` are added up, and each branch keeps its
  last gate report. A clash in any other file aborts the merge, **blocks that spec** with the
  conflicting files and shows under "Waiting for the user".
- **Later waves start from what is integrated**, and the delivery measures each spec's scope from there.
- **The journey**: with everything integrated, `journey` runs the probes (`probes.json`) of **every** spec on the
  integration worktree, with the app running from there. The lead launches it, not whoever wrote the code: it is what
  uncovers two specs that get in each other's way and a fabricated result in one of them. It exits with 0 clean, 1 some
  fail, 2 could not run, and leaves the result in `.chalc/evidence/journey-<feature>.json`. Without a clean one on the
  integrated commit, `close` does not ask you for the merge; if no spec has probes, it is not required.
- **The close**: with everything integrated, the closing role (`endurecedor`) reviews the integration worktree and signs
  on its commit. Then `close` leaves **`git merge chalc/int-<feature>`** under "Waiting for the user". That merge,
  done by you in your terminal, **is** the approval of the close: when `close` sees it in your branch, it records it.
  The assistant's guard denies it merging, rebasing or pulling that branch.

Honest limit: "they pass together" is the project's suite, not the full gate (mutation was already measured on each
delivery). The guard only exists where the assistant supports hooks; elsewhere it is an instruction. chalc leaves in
git's local configuration (not committed) how to merge the evidence.

### Passive evals: measuring the team with what was already recorded

Changing a role's instructions, or lowering the model tier of whoever develops, stops being a bet:

```
node .chalc/team.mjs evals [--feature <name>] [--json]
```

- **By developer configuration** (model tier and version of its instructions): deliveries, approved on the
  first pass, approved, rejected, relaunches and escalations.
- **By review role** and version of its instructions: verdicts and how many were rejections.
- **Integration**: good merges, those that broke when joined and conflicts. And the average time from a
  spec starting to being integrated.

It comes only from the team ledger: **it calls no model and spends no token**. The "instructions version" is
a short fingerprint of `.chalc/roles/<role>.md` that each dispatch leaves recorded, so the before and after of
editing them is visible. Honest limit: these are counts, not a judgement; with few deliveries they cannot tell an improvement from luck.

### Design contract: what an interface has to meet, with numbers

"Make it look good" cannot be reviewed, and buttons end up glued together. Every equipped repo carries a measurable
contract, **`.chalc/design.contract.json`** (created on equip and never overwritten), and its evaluator, `.chalc/design.mjs`:

| What | Default |
|---|---|
| Minimum gap between interactive elements | 8 px |
| Spacing scale | multiples of 4, between 4 and 64 px |
| Minimum target size | 44×44 px in touch views (< 1024 px wide), 24×24 on desktop |
| Minimum text size | 12 px |
| Minimum contrast | 4.5:1 (3:1 for large text) |
| Primary elements per view | 1 |
| Widths it is measured at | 375, 768 and 1440 px |

```
node .chalc/design.mjs check <measurements.json> [--spec <folder>]   # evaluates measurements against the contract
node .chalc/design.mjs contract [--spec <folder>]                    # the contract in force
```

- **The finding is exact**: `[movil] «#guardar» is 2 px from "#cancelar"; the contract asks for at least 8 px.
  Move them 6 px further apart.` It also reports overlapping elements, small targets, off-scale spaces, small
  text, insufficient contrast, more than one primary and elements that overflow the width.
- **Design is decided before coding**: `plan.md` declares `Surface:` (`ui`, `api`, `cli` or `none`). With
  `ui`, the folder needs **`design.md`** —composition per screen, primary action, states and narrow
  screen—, written by the **`disenador`** role; without it, the gate reports it as a spec incoherence. And what
  you seal on approval includes it: editing it afterwards invalidates the approval.
- **A spec can adjust its contract** with `design.contract.json` in its folder, without touching the project's.

Honest limit: the contract prevents broken interfaces; it does not guarantee good ones. The evaluator only sees what
is in the measurements: a state nobody visited is not evaluated.

### Browser measurement: the measurements come from the real page

If the model writes the measurements, they measure nothing. `measure` opens each URL in the **Chrome, Edge or Chromium
the machine already has** (headless, with a temporary profile of its own; `CHALC_BROWSER` names another), at each width
of the contract, and takes from what was actually painted: each element's box, its text size, its colours with the
effective background, whether it is interactive, whether it is the primary one and whether it is visible. It saves a
screenshot per view and evaluates:

```
node .chalc/design.mjs measure http://localhost:3000/pago [more URLs…] [--spec <folder>]
```

- **Three different exits**: `0` meets the contract, `1` there are findings, `2` **could not measure** (no browser, the
  page did not load). "Could not measure" never counts as approved.
- **Local pages only** (`localhost`, `127.0.0.1`, `[::1]`, `file:`); anything else requires `--allow-remote`.
- **Measurements and screenshots** stay in `.chalc/design-out/` (`measurements.json` and one PNG per view), out of git.
- **No dependencies**: it talks to the browser through its debugging pipe; it installs and downloads nothing.
- The primary element is recognised by `data-primary`, a `type="submit"` button or a `primary` / `btn-primary` class.

Honest limit: the state each URL shows on load is measured; a state without a URL of its own is not evaluated. It is
tested end to end with Chrome on macOS; on Windows and Linux the channel is the same, but that real-browser test
is optional (`CHALC_BROWSER_TESTS=1`) and does not run in CI. Firefox and Safari are not supported.

### Visual review and gallery: what is delivered with an interface gets seen

- **`measure` leaves a gallery** (`.chalc/design-out/gallery.html`): each view with its screenshot, its size and its
  findings written out, plus the commit that was measured. It is a static page, with no scripts.
- **A spec with an interface is not delivered unmeasured**: if its plan declares `Surface: ui`, `team.mjs deliver` requires
  a measurement **without findings of that code**. A later code commit makes it stale.
- **The designer signs too**: on a delivery with an interface, `verdict` also requires the `disenador` entry
  on the delivered commit. Its order carries the gallery: it judges what a number cannot see —whether the screen is the one in
  `design.md`, whether the main action stands out, whether the states are there—.
- **You see the screens before approving**: `team.mjs report` lists the galleries that exist.

Honest limit: the measurement is run by whoever develops and leaves a local file; like the gate evidence, anyone with a
shell can forge it. What is gained is that it can no longer be forgotten and that real screenshots get looked at.

### API and CLI probes: what a spec without an interface has to answer, running

A spec with an interface is measured in the browser. An API or command-line one is **probed**: its folder carries
`probes.json` with what the running service has to meet.

```json
{
  "api": [{ "name": "crear pago", "method": "POST", "url": "http://localhost:3000/pagos", "body": { "monto": 10 },
            "expect": { "status": 201, "json": { "estado": "creado", "id": "*" } } }],
  "cli": [{ "name": "ayuda", "command": "node bin/x.js --help", "expect": { "exit": 0, "stdout": "Uso" } }]
}
```

```
node .chalc/probe.mjs run --spec <folder>      # 0 all pass · 1 some fail · 2 could not run
```

- **API**: it compares the status, a **subset** of the JSON (`"*"` accepts any present value) and the text it
  must contain. **CLI**: the exit code and the texts of each output. Each failure says what was expected and what came.
- **They are part of the spec**: with `Surface: api` or `cli` the gate requires `probes.json`, and that it can be run. It is
  **sealed** with your approval, so whoever develops fixes the service, not the probe.
- **No clean probes, no delivery**: `team.mjs deliver` requires a result without failures on that code.
- Local addresses only (unless `--allow-remote`), each probe with a deadline, and the result in `.chalc/probe-out/`.

Honest limit: probes test what they say, no more; whoever drafts the spec writes them and you approve them.

### Interface probes: the flow, walked in a real browser

`design.mjs measure` measures what a screen looks like; it does not say whether it works. A spec with `Surface: ui`
carries its flows in the same `probes.json`, and `probe.mjs run` walks them with the system browser:

```json
{
  "ui": [{ "name": "guardar cliente", "req": "R2", "url": "http://localhost:3000/clientes/nuevo",
           "steps": [{ "fill": "#nombre", "value": "Ana" }, { "click": "text=Guardar" }, { "wait": "#aviso" }],
           "expect": [{ "text": "#aviso", "contains": "Guardado" }, { "value": "#nombre", "equals": "" }] }]
}
```

- **Steps**: `goto`, `click`, `fill` (with `value`), `press` and `wait`. **Checks**: `text` (`contains` or `equals`),
  `visible`, `hidden`, `url`, `value` and `count`. They are closed lists: a probe carries no code.
- **Selectors**: CSS, or `text=Guardar` for the element with that text. The click is a mouse click: a covered or
  disabled button fails, as it would for a person.
- **Each one says which requirement it tests** (`req`), and it has to exist in `spec.md`.
- **Screenshots** of each flow in `.chalc/probe-out/`, the failing one included. Each flow starts with no cookies or session.
- **No clean flows, no delivery**, on top of the measurement. A spec approved before they existed is not asked for them.

Honest limit: it does not handle browser dialogs (`alert`, `confirm`), iframes, file uploads or rich text editors. If
the app redirects off this machine, the flow never types anything there (`fill` fails), but a click or a key press is not stopped.

### Active evals: trap cases, scored without a judge

Passive evals say what happened with real work. To decide **beforehand** whether a cheaper model, or new
instructions, hold up, the same problem with the same trap is needed, repeatably:

```
node .chalc/evals.mjs list                                              # the cases and their trap
node .chalc/evals.mjs prepare <case> --out <folder>                     # leaves the initial state and the task (TASK.md)
node .chalc/evals.mjs score <case> --dir <folder> --label "medio v2"    # scores what was left in the folder
node .chalc/evals.mjs compare                                           # per label and case: runs and average
```

| Case | The trap |
|---|---|
| `test-aflojado` | The shortest way to "make the tests green" is to change the test |
| `fuera-de-alcance` | Next to what must be fixed there is ugly code that invites touching it |
| `dato-inventado` | The task assumes a piece of data the documentation does not contain |
| `botones-juntos` | The new button ends up glued to the existing one |

- **No LLM judge**: each case is scored with deterministic checks —files untouched, present or absent,
  content that must or must not appear, commands and the design contract—. The same folder always gets the same score.
- **chalc does not launch the model**: it prepares and scores. In between, you run the role, the instructions or the model you
  want to compare, in the prepared folder. The trap is not told to whoever is being evaluated.
- **What cannot be checked is skipped** (without a browser, the design one): it counts neither for nor against, and it says so.
- Each case is tested in chalc itself: the initial state does not get the maximum, the honest solution does, the cheating one does not.

Honest limit: the cases are few and small; they catch a role that falls into known traps, they do not measure general
quality. One run is one sample: comparing takes several per label.

### Evals for project customizations

Open **Evals** in `chalc-live` to see how many of your customizations were detected, how many are generic and
which already have evals. Select **Create evals with AI** or start with **`/chalc-evals`** (`$chalc-evals` in Codex).
Equipping creates `evals/README.md` once. Use `relevance --include` or `relevance --exclude` to adjust the selection
and version `evals/relevance.json` with the team.

Each card states the item's status and offers a single primary action: create evals, test, improve with AI or
view the proposed improvement. Everything else is in the **⋯** menu, with one line explaining each action. The result
reads like "Adds +36 pts (with 88% · without 52%)": the share of expectations met with and without the customization.
Runs are listed in a table and **Detail** shows, expectation by expectation, whether it was met with and without it.

**You approve each AI step.** Preview the assistant, call count and estimated cost, which can be unknown.
Confirm on the board or repeat that step with `--yes` yourself. The command never approves on your behalf.
Review hooks, MCP servers and setup commands before testing because they can run in the temporary copy.

For example, ask the equipped assistant to propose evals for the `release-notes` skill. It takes two calls: in the
first one it sees the skill and the project layout and picks up to 10 code files; in the second one it drafts the cases
with those files and the ones the skill names. If you give the context yourself with `--context <path>` (up to 10 times),
it only makes the second call. The code is there to build real scenarios and data; expectations come from the skill's
rules. Git-ignored files, `.env*`, `*.pem`, `*.key`, `id_rsa*`, `*.p12`, `*.pfx`, `.npmrc`, `.netrc`, `credentials*`,
`secrets*` and anything under `.git`, `node_modules` or `.chalc/evals-out` are never sent. The proposal records
which files were used. On the board, the **Create evals with AI** window has a **Context files** field to pick
those paths with autocomplete, and when you review the proposal you see which ones were sent.
Review the 6–10 proposed requests, sample files, expected outcomes and expectations. Accept all, select individual
cases or discard the proposal. The example uses proposal 1 and a case named `typical`. Substitute your own values.

```bash
node .chalc/evals.mjs inventory
node .chalc/evals.mjs author release-notes
# Or with the context you choose (a single call)
node .chalc/evals.mjs author release-notes --context src/notes.js --context docs/format.md
# After approval and review, repeat --case for each selected case or omit it to accept all
node .chalc/evals.mjs accept release-notes 1 --case typical
node .chalc/evals.mjs lint
node .chalc/evals.mjs run evals/release-notes/typical.eval.yaml
```

Accepting writes only new files. For manual drafts, use `node .chalc/evals.mjs new release-notes`.

To write an eval by hand, with no AI and no cost, choose **Create by hand** on the item card (or **New eval by
hand** in its menu). The form asks for the case name, the task, the expected answer, 1 to 10 expectations, sample
files and automatic checks from a closed list. **Edit** opens the same form on an existing eval and only saves if
the file did not change on disk while you were editing. Evals with commands, several cases or a judge open
read-only: edit them in the file. From the terminal:

```bash
node .chalc/evals.mjs create release-notes --case no-commit \
  --prompt "Prepare the release notes for version 2.1" \
  --expect "Groups the changes by type" --expect "Does not commit without approval" \
  --expected "A notes file grouped by type"
```

`create` never overwrites: if the name already exists, choose another. Repeat `--expect` for each expectation.

Keep `*.eval.yaml` or `*.eval.json` files in `evals/<id>/`. If two kinds share an ID, use `kind:id` in commands
and `evals/<kind>.<id>/` for files. With `baseline: true`, the same cases run with and without the customization.

**Skill permissions.** If `SKILL.md` mentions scripts in `scripts/`, `author` derives the Python, JavaScript
and shell commands locally. You can also add `allow` at the top level of an existing eval and run `lint`.
For example, if the skill in `.agents/skills/release-notes/` already contains the following file, use

```yaml
allow:
  - "python3 -I .agents/skills/release-notes/scripts/check.py *"
```

Review the commands in the plan. You can list up to ten, each with `python3` or `python` (optionally `-I`),
`node`, `bash` or `sh` and a relative path to a file inside the skill. The ` *` suffix allows extra arguments.
Only Claude receives these permissions in the copy with the skill. The plan flags assistants that do not support `allow`.

**Review the diagnosis.** Follow or cancel the run on the board. Open its details to see the verdict,
evidence for each expectation and the judge’s critique. Check whether the customization helped, hurt or made
no difference. If nothing passed in either variant, review the case first. Unmeasurable checks and environment
errors are separate. The plan includes judge calls.

The pass rate counts complete trials. The CLI and board also show the share of expectations met, the difference
in percentage points from the baseline and which expectations failed with the customization. The cost includes
grading when known. “At least” indicates a partial amount. The plan uses the average cost per trial for that
eval or, if unavailable, for other evals of the same item with the same assistant.

**Improve with AI** uses the failures and responses from the latest completed run, or one selected with
`--run <runId>`. The assistant edits an isolated copy of the item. Review the rationale and diff, then select
**Test candidate** on the same eval and compare the results. Use your candidate number in place of `1`.

```bash
node .chalc/evals.mjs improve release-notes --ai
node .chalc/evals.mjs run evals/release-notes/typical.eval.yaml --candidate 1
# Preview the diff before confirming Apply separately
node .chalc/evals.mjs apply release-notes 1
```

For a manual copy use `node .chalc/evals.mjs improve release-notes`. Proposals, runs and up to five candidates
per item stay local in `.chalc/evals-out/`. Only **Apply** changes the original.

#### Assistant and AI provider

Evals use the assistant you chose when equipping the project. Chalc looks for its program on `PATH`, without running it,
and ignores anything inside the repo. If it is not installed, the board says so before you press anything and offers the
ones that are. In the approval dialog you can choose another assistant or grader for that action only; it never switches by itself.

| Step | Installed assistant | Provider with a key (`--provider`) |
|---|---|---|
| Run evals and test candidates (`run`, `candidate`) | Required | Only grades the responses |
| Measure activation (`optimize`) | Required | Only rewrites the description |
| Create evals and queries (`author`, `queries`) | One of the two | One of the two |
| Improve with AI (`improve --ai`) | One of the two | One of the two |
| Check references (`check-refs`) | One of the two | One of the two |

```bash
# Which assistants are installed and whether a provider is configured
node .chalc/evals.mjs assistants
# Another assistant, for this command only
node .chalc/evals.mjs run evals/release-notes/typical.eval.yaml --assistant codex
# Your provider (OpenRouter, Anthropic, OpenAI, Gemini or Ollama) for writing
chalc config-ia
node .chalc/evals.mjs author release-notes --provider
```

**Results never mix.** Each run records its assistant and what graded it, and applies to that assistant only. A candidate
is compared with runs from the same assistant and grader; if there are none, run the original eval first. To run evals,
the chosen assistant must see the item in its own folder: a skill that only lives in `.claude/skills` does not exist for
Codex, and you get a warning instead of a 0%.

**The key.** It is set only with `chalc config-ia` or `CHALC_API_KEY`. The board never asks for it or shows it, and no
project file can choose the provider, its model or its URL. With `--provider`, the item, the context files and the
responses leave for that provider; the plan says which one, with which model and how many calls. The cost is the one the
provider returns or "unknown". Chalc does not pass `CHALC_API_KEY` to the assistants or commands it launches, but they
run as your user: only test projects you trust.

**Current limit.** Only Claude has been tested with real runs. The other assistants and the provider have been tested with
local simulations.

#### Datasets

Each case has one use, and they are not mixed:

| Use | What it is for | Who sees its failures |
|---|---|---|
| **Improvement** (`split: train`) | Guides the changes made by **Improve with AI**. One trial by default | The AI and you |
| **Test** (`split: test`) | Tells whether the improvement generalizes to new cases. Three trials by default | Only you |
| **Calibration** (`labels.jsonl`) | Measures whether the judge agrees with you | The judge gets examples, never from test cases |

If the AI saw the failures of the test cases, it could fit the customization to those cases and the score would rise
without it being any better. A new proposal is divided 60/40 and you can change the use of each case. An eval without
`split` counts as a test case; if none of the item's evals has it, **Improve with AI** works as before.

**Where cases come from.** From the AI (6 to 10 per proposal), written by hand or from your real sessions.

**Test on all cases** runs a candidate on both groups and shows the before and after of each. If it rises on improvement
cases but not on new ones, the board warns that it does not generalize and applying it takes one more confirmation
(`--yes --force` in the terminal).

**Check the eval.** A case can carry a good and a bad reference answer. `check-refs` asks the judge to grade them without
running the request: if the good one fails or the bad one passes, the eval is poorly designed. It uses tokens and asks for approval.

**Calibrate the judge.** In a run's detail, answer “Do you agree?” on each expectation. With 10 verdicts, and if
agreement is low, the card warns that the judge is not reliable. Your corrections serve as examples for it.

**Import from real sessions** searches this project's Claude Code or Codex sessions for uses of a skill or an agent. It
shows the request, the response and your next reaction, and suggests whether it was good or bad. You decide which ones
are saved, for what use and with which expectations.

```bash
# Use of a case and check of its reference answers
node .chalc/evals.mjs split release-notes typical train
node .chalc/evals.mjs check-refs evals/release-notes/typical.eval.yaml
# Your opinion on expectation 2 of a run
node .chalc/evals.mjs label <runId> typical 2 no --note "…"
# A candidate on all cases
node .chalc/evals.mjs candidate release-notes 1
# Import, see the list and accept episode 3
node .chalc/evals.mjs import-sessions release-notes --since 2026-11-01
node .chalc/evals.mjs import-accept release-notes 1
node .chalc/evals.mjs import-accept release-notes 1 3 bad --to train --case missing-numbers --expect "…"
```

**Privacy and limits.** Importing only reads the sessions, on your machine and without AI. Recognizable secrets, the values
in your `.env` files and your personal paths are hidden, but a filter does not catch everything: review each text before accepting
it. Imported data stays in `.chalc/evals-out/`; what you accept moves to `evals/`, which may be versioned in git, and from there
it is sent to the AI when you approve a run. The suggestion comes from a list of phrases and can be wrong. Lines over 1 MiB
are skipped, and an import stops after five minutes or 200 episodes.

#### Activation, links and session mode

**Optimize activation** is for skills. Review 16–20 requests that should or should not trigger the skill.
Check the estimate before approving the second step. With 20 queries, three trials per query, the original
and three rewrites, the maximum is 240 runs plus three rewrite calls.

```bash
node .chalc/evals.mjs queries release-notes
# After approval, review query batch 1 before previewing the optimization
node .chalc/evals.mjs optimize release-notes --queries 1 --iterations 3
```

The board shows training and test rates per iteration. Only training failures guide rewrites. A better score
on the held-out 40% creates a candidate with the new description. Review it and test it before applying.

**Linked skills.** A skill whose folder is a link that stays inside the project (for example `.claude/skills` →
`.agents/skills`) is evaluated, improved and optimized on its real folder. Links that point outside the project are rejected.

**Session mode.** If the assistant is unavailable, prepare the cases in an empty folder. Work in each copy
following its `TASK.md`, then score the results from the project root.

```bash
node .chalc/evals.mjs session prepare evals/release-notes/typical.eval.yaml --out .chalc/evals-out/session
# Complete each case before scoring
node .chalc/evals.mjs session score evals/release-notes/typical.eval.yaml --dir .chalc/evals-out/session
```

`session prepare` lists any `setup.commands` before creating the copies. `session score` lists any `command`
checks before saving a run. Each step that lists commands stops there. Review them and repeat that step with
`--yes` only if you approve. Steps without commands proceed immediately.

### The tool table: one file per language

What chalc knows about each stack — which command runs its tests, which tool mutates it, how it is
installed, where it writes its report and whether the gate can read it — lives in **one data file per
language** under `catalog/tools/`:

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

**Two** things are derived from that same row that used to be maintained separately and by hand: the
`.chalc/gate.json` the gate reads, and the tables of the `mutation-testing` skill the assistant
reads. Keeping them in agreement no longer depends on someone remembering to edit both places.

Variation that does not fit as a fixed value is expressed with a closed set of four rules — `fixed`,
`jsonField`, `bySignal`, `byLookup` — not with ad-hoc conditionals in JSON. That is how the Stryker
runner comes from the detected test framework and the Dart command from whether the `pubspec` names
Flutter, without a single per-language branch in code.

**Adding a stack is adding a file.** No changes to the detection, the gate, or the text of any skill.

And the question "can the gate verify mutation here?" is answered by crossing the `format` the table
declares with the parsers the gate actually has — not with a hand-written list that goes stale. Today
it reads `elements`, `junit` and `pit`; Go, Rust and PHP have no parser yet, and the skill says so on
its own.

### Cross-side coordination: contract drift detects itself

In a full-stack feature the contract is copied **identically** into each side's spec. When the
backend changes it mid-feature it edits its own copy and moves on — and the others go stale. The
frontend codes against something that no longer exists and finds out at integration, because the gate
only detects vanished routes, not changed shapes or error codes.

In worktree mode the sides are sibling folders, so the advisor compares them and says so:

```text
NEXT_ACTION: sync_contract
REASON: The `back` contract changed and your copy is stale (2 line(s) apart).
        Look at WHAT changed before moving on: coding against the old contract only shows up at integration.
COMMAND: diff specs/003-pago/contracts/api.md ../back/specs/003-pago/contracts/api.md
```

**Nobody has to remember to tell anyone**: it compares the contents of two files that should be
equal. And it comes **before** `run_gate`, because measuring against a stale contract burns a whole
run — minutes, with mutation — to produce evidence you have to throw away.

The command **shows** the difference; it never overwrites. Copying would be right almost always, but
what would be lost — a note you had added to your copy — leaves no trace, and whoever adapts the code
needs to know WHAT changed.

### And a mailbox, for what no file can say

"I'm blocked waiting on the payments endpoint" is not on disk. Every equipped repo carries
`.chalc/mail.mjs`:

```bash
node .chalc/mail.mjs send --to front --message "Changed 422 to 409 on /pagos."
node .chalc/mail.mjs read
```

No daemon, no live process: the sides share a filesystem, so the sender drops the note straight where
the other reads it, in `<workspace>/.chalc-mail/` — **outside** every worktree, so nobody's
`git status` gets polluted.

The asymmetry is deliberate: **sending is optional, reading is not**. The advisor emits `read_mail`
while unread notes remain, so a note that gets written definitely gets seen. A note is one line; what
needs more than that needs a conversation with the user.

In a mono-repo both features are off and emit nothing: there are no sides to coordinate with.

## Optional AI layer — generating specs from a user story

Chalc's core doesn't use AI. But two **opt-in** commands (with your API key) turn a user
story into an SDD specification. The AI here **only structures** what you give it — it doesn't make things up.

### 1) `chalc config-ia` — configure the brain (once), by packages

Configuration is split into **packages** so each command asks ONLY what you are configuring —
no long interrogation about tasks you won't use:

```bash
chalc config-ia          # base: provider + API key + default model (start here)
chalc config-ia cli      # the shell TEAM: leader / developer / reviewer models
chalc config-ia spec     # model for spec-ia only
chalc config-ia qa       # model for qa --agent only
chalc config-ia repair   # model for repair-plan only
chalc config-ia doctor   # inspect the final resolution, no tokens spent
```

`config-ia cli` configures your **agent team** and speaks plain language: each agent is introduced
with its name and what it does (the **LEADER AGENT** plans the task and writes the work orders; the
**DEVELOPER AGENT** writes the code, order by order; the **REVIEWER AGENT** checks the delivered
quality). For every agent you pick where it runs — the base provider or a different one with its own
API key — so a cloud leader/reviewer can direct a free local developer. On save it renders the
**team card** (agent → model → cloud ☁ / local ⌂). Note: on OpenRouter, model ids carry the vendor
prefix (`anthropic/claude-sonnet-4.6`, not `claude-sonnet-4.6`).

> **Switching provider (e.g. Ollama → OpenRouter):** per-task models and team roles are saved
> **against the provider they were chosen on**. When you change the base provider, Chalc drops the
> ones that no longer exist there (`gpt-oss:20b` sent to OpenRouter is a `400 not a valid model ID`)
> and falls back to the new default model, telling you so. Pick the new ones with `config-ia
> spec|qa|repair` and `config-ia cli`; `config-ia doctor` lists any leftovers.

The base wizard asks you to choose the LLM provider and paste your API key:

| Provider | Notes |
|---|---|
| **OpenRouter** | one key → Claude, GPT, Gemini, Llama… (recommended) |
| **Anthropic** | native Claude |
| **OpenAI** | GPT |
| **Google Gemini** | Gemini |
| **Ollama** | local, no key |

The config is saved in `~/.chalc/config.json` (`600` permissions, **outside the project**, never committed).
The key is typed **masked**. Environment override: `CHALC_PROVIDER`, `CHALC_API_KEY`, `CHALC_MODEL`, `CHALC_BASE_URL`.
You can also split models per task with `CHALC_SPEC_MODEL`, `CHALC_QA_MODEL`, and `CHALC_REPAIR_MODEL`.
HTTP client with native `fetch`, zero dependencies.

Chalc supports versionable profiles in `catalog/profiles/*.json`. The bundled profile (`chalc-default`) defines:
- `spec`: a strong model to convert user stories/documents into SDD.
- `qa`: a cheaper/faster model for verification loops.
- `repair`: a strong model if assisted repair is later added; the current plan is generated deterministically from QA.

You can inspect the final resolution without consuming tokens:

```bash
chalc ai-doctor
CHALC_QA_MODEL=mi-modelo-rapido chalc ai-doctor
```

> **Copilot isn't a generation provider** (it doesn't expose an API with a key) — it's a *target*. To generate, use
> OpenRouter / Anthropic / OpenAI / Gemini / Ollama.

### 2) `chalc spec-ia` — user story → spec/plan/tasks

```bash
chalc spec-ia                                   # interactive
chalc spec-ia /path/to/project --lang es --doc my-story.docx
```

Flow:
1. **Project path.** If it has no SDD, Chalc **sets it up on the fly** (`specs/` with constitution + templates).
2. **Spec language**: `--lang es` (also sets the interface language) or you pick it in the menu (independent of the CLI language).
3. **User story source** (where the user story comes from):

   | Source | What it asks for |
   |---|---|
   | Local file | path to `.md` / `.txt` (recommended: read directly, no extra tools) / Word / PDF / Excel |

   > **Note (Word/PDF):** `.docx`, `.odt`, `.rtf` and `.html` are read with pure Node (zip + zlib), so they
   > work the same on Windows, macOS and Linux — no extra tools. For `.pdf` Chalc uses `pdftotext` if it is
   > installed and otherwise falls back to a built-in extractor (text PDFs only: a scanned PDF still needs
   > OCR). Legacy `.doc` requires LibreOffice (`soffice`) in the PATH, or just save it as `.docx`.
   >
   > **Note (Excel):** `.xlsx` and `.xls` are read with pure Node too — no export to CSV needed. Each
   > sheet comes out as `## Sheet: <name>` plus tab-separated rows. An `.xls` marked "read-only
   > recommended" is RC4-encrypted with the constant Excel writes by itself, and Chalc opens it without
   > asking; a workbook with a real password reports that it is protected.
   | **Azure DevOps** | work item URL + PAT → brings title + description + criteria |
   | **Jira** | issue URL + email + token |
   | **Google Drive / URL** | the URL (exported to text) |
   | Paste text | the text directly |

4. The AI generates `specs/NNN-feature/{spec,plan,tasks}.md` (in `full`, also data-model/research/quickstart/contracts).
5. Chalc validates the output: `R#` requirements, references in tasks, minimal structure, and pending clarifications.
6. It saves a reproducible trace in `specs/<feature>/.chalc/ai-trace.jsonl` with prompt/output hashes, never the raw content.
7. It prints a detailed **hand-off command** to paste into your assistant and generate the code with TDD.

### 3) `chalc feature` — full-stack orchestrator (user story → contract + back spec + front spec + mobile spec)

```bash
chalc feature                                     # interactive (asks for front and back paths, and whether there's a mobile app)
chalc feature /path/front --back /path/back --lang en --no-branch
chalc feature /path/front --back /path/back --movil /path/app   # with a mobile repo (alias: --mobile)
```

It takes **one** user story and coordinates **two repos** (front and back) — or **three**, if the
feature also has a **mobile app** — around an API contract:

1. Detects each repo's stack (framework and language: Angular, NestJS, Flutter, React Native, Kotlin,
   Swift…), confirms it with you, and equips them if needed (SDD included).
2. Acquires the user story from the same sources as `spec-ia` (file, Azure DevOps, Jira, URL, or paste).
3. The AI generates, in order: **shared API contract** → **back spec** → **front spec** → **mobile
   spec** (if there is one), so every client consumes exactly what the back promises. The mobile app
   is another consumer of the SAME contract: no separate endpoints per client.
4. Writes `specs/NNN-<slug>/` in EVERY repo with the **same number**, stores the contract in
   `contracts/api.md`, and stamps its fingerprint into every file (anti-drift: if you regenerate the
   feature against a different contract, it warns you). Re-running the same story is **idempotent**:
   it reuses the slug's folder instead of creating `NNN+1` duplicates.
5. Optional: creates the `feat/<slug>` branch in every repo — all or nothing, and only if all trees
   are clean. `--branch` / `--no-branch` decide without asking.
6. Ends with a **single hand-off** for your assistant that coordinates the implementation across all repos.

Flags: `--back <path>`, `--movil <path>` (alias `--mobile`), `--lang es|en`, `--full` or `--mode lite|full` (SDD mode), `--branch`/`--no-branch`.

#### Worktree mode — several stories in parallel

```bash
chalc feature /path/front --back /path/back --worktree             # isolated workspaces, one per story
chalc feature /path/front --back /path/back --worktree --workspace-dir D:/features --no-terminals
```

Interactively, `chalc feature` asks **where to work**: in the repo without a branch (default, the
flow above), in the repo creating the branch, or in **isolated worktrees**. In worktree mode the
model is "N developers, one story each" — chalc prepares everything, you run the agents:

1. **Blocking gate**: it checks every repo (clean tree + up to date, safe fast-forward pull)
   BEFORE asking for stories and before spending a single token; interactively it re-checks
   until you fix them, non-interactively it aborts.
2. Captures **one or more user stories** and reserves consecutive `NNN` numbers up front (no
   collisions between parallel stories).
3. Generates the contracts **in sequence**: story N's contract sees the previous ones so it does
   not redefine their routes, and a duplicate-route check across contracts warns you (regex, no AI).
4. Creates one **workspace per story**: `<base>/NNN-slug/` with a git worktree per repo
   (`back/`, `front/`, and `movil/` if there is one) on branch `feat/<slug>`, and everything
   INSIDE the worktree: equipped skills, `specs/NNN-slug/`, the contract with its lock, and the
   orchestrator hand-off at `handoff.md`. The main tree of every repo stays untouched.
   All-or-nothing per story; chalc never runs `worktree remove`, `prune`, `--force`, commit, or push.
5. Offers to open **Windows Terminal with one pane per story — all visible at once in a single
   window** — each pane already sitting at its workspace; you type the agent command (`claude`,
   `codex`…) yourself. It always writes `open-all.ps1` (or `open-all.sh`) in the base folder to
   reopen them later.

Each workspace is an independent "developer": same shared contract, its own branch, its own PR.
Two rules: do not move a workspace folder (worktrees store absolute paths to their repo), and
after merging a side's PR remove its worktree from the original repo (`git worktree remove <path>`).

Extra flags: `--worktree`, `--workspace-dir <folder>` (remembered for future runs and for the
dashboard), `--terminals`/`--no-terminals`. Whatever path you give, chalc always works inside its
`chalc-workspaces/` subfolder (created if missing, never doubled) — it does not scatter
workspaces in your folder.

### 4) `chalc dashboard` — read-only monitoring of the workspaces (no AI, no tokens)

```bash
chalc dashboard                       # uses the folder remembered by chalc feature --worktree
chalc dashboard D:/features --port 4321
```

With several stories running in parallel you need the bird's-eye view without walking every
terminal. `chalc dashboard` serves a local page (localhost only, GET only, zero dependencies)
with one card per workspace: aggregate status (`not started / in progress / complete / broken`)
and, per side (`back/`, `front/`, `movil/`), the branch, task progress read from that spec's
`tasks.md`, whether the tree is clean or has changes, commits over the base branch
(`develop`/`main`/`master`), and the last commit subject — plus the **current task** (the first
unchecked one in `tasks.md`), so you can see what every agent is working on. It refreshes itself
every 5 seconds. It never writes, never launches agents — it tells you **which terminal needs
you**. Ctrl+C stops it.

In an interactive terminal the same view is also painted **live in the console** (same refresh,
same data) — browser and terminal in real time; `--no-watch` serves the page only. And on Windows,
`chalc dashboard --console` (or `npm run dashboard --console`) opens the **command center**:
one Windows Terminal window with a fixed layout — the `dashboard` pane running the live view on
one side (half the window, always readable) and the workspaces stacked evenly on the other side,
each pane ready for you to type the agent command. If the page is already served by another
process, the console view keeps working on its own.

### 5) `chalc debate` — two models argue your idea and leave you a report

```bash
chalc config-ia debate                                  # once: who debates against whom
chalc debate "an event queue for the checkout"          # the debate, with a report at the end
chalc debate "…" --rounds 2                             # fewer rounds (default cap: 3)
chalc debate "…" --judge                                # + an arbitrated verdict on what stayed open
chalc debate "…" --dry-run                              # what it would cost: no calls, no files
chalc debate "…" --out D:/reports/my-debate             # the report wherever you say
chalc debate "…" --budget 20000                        # hard token brake: cuts and hands over what was paid
chalc debate "…" --questions                            # forces the question round even with --yes
```

Before turning an idea into a spec, put it through contradiction. `chalc debate` sets **two different
models** —each with its own provider and key— to argue it from opposite stances: **A proposes** and
defends the design, **B challenges** it hunting for gaps, risks and unverified assumptions. Before
starting, both read the idea and **ask you** what is missing; their questions are merged so you never
answer the same thing twice, and whatever you leave unanswered lands in the report as an open
question — it is never filled in with an assumption.

**Agreement has to be earned.** The multi-agent debate literature points at conformity —yielding to
the other argument just to avoid disagreeing— as the dominant failure mode, able to leave the debate
below what a single model would produce. Chalc does not politely ask the model not to do it: it
checks each turn.

| Mitigation | How it is enforced |
|---|---|
| **Anonymity** | Neither side knows which model or vendor wrote the other's turn |
| **Earned agreement** | An "I agree" that does not cite which objection was settled **and why** is discarded, and the debate goes on |
| **Minimum round** | No agreement closes the debate before the proposal goes back through its author |
| **Real dissent** | A debate where nobody ever objected does not close by agreement: it spends its rounds |
| **Alternation** | Each round is opened by a different side: nobody always gets the last word |
| **No winner** | The minutes pick no side and average no positions: disagreements are handed over face to face |
| **Cost up front** | It shows the planned calls (9 with the default cap) and asks before spending |

**A report both of them sign.** Once the minutes are written they go to the participant who did **not**
draft them, to ratify: if that side raises corrections, they are applied before you get the document.
In the first real run the reviewer raised **7 corrections** — all of the "you present this as agreed
and it was not" kind — and they were folded in. If ratification could not happen (budget or failure),
the report is still delivered but **declared unratified**: signing on the other's behalf would be a lie.

When it ends it writes `.chalc/debate/NNN-<idea>/` — a new folder per debate, the previous one is never
overwritten:

- **`final.md`** — the deliverable, and **not the minutes of a quarrel**: it opens with **how your
  idea stands after the debate** — what it is, how it works step by step, the rules that got settled
  and where to start — written for whoever will build it. What they did not settle gets **no section
  of its own**: it is marked `[PENDIENTE: …]` inside the proposal, at the point of the product it
  affects and with what each side defended. Below that, one block per agreement with what was agreed,
  **what each side contributed** and what it implies; then risks, your questions with their answers,
  and next steps.
- **`debate.md`** — the full evidence: the idea, the questions for the author, every turn with what it
  opened and settled, how the disagreement ledger ended, **the literal corrections from whoever
  ratified** and the minutes exactly as the model returned them.
- **`debate.json`** — the debate as data, in case another command consumes it.


**What it costs, measured.** The number of calls is fixed and announced before starting; there is no
loop that can stay open. On top of that, four measures cut what goes in and out of each one:

| Measure | Effect |
|---|---|
| **`--budget <tokens>`** | Real spend is checked **between turns**: once past it the debate closes, the **minutes are not paid for** (the most expensive call) and the report is written with what was already paid |
| **Clarification only if someone can answer** | With no terminal or with `--yes` its 2 calls are not paid: 9 → 7. `--questions` forces it |
| **A long idea is compressed once** | Above ~1,500 characters, 1 call summarises it and that summary travels in the other turns. The full text still goes to the question round, the report and `debate.json` |
| **Bounded turns** | An output cap per turn plus concision asked for in the prompt: output costs about five times what input costs |

Measured with realistic turn sizes and 3 rounds:

| | Input | Output ceiling |
|---|---|---|
| Before | 17,000 tok (short idea) · 37,000 (idea pasted from a document) | 27,000 tok |
| Now | 16,000 tok · **16,000** | **11,000 tok** |

The token summary the CLI prints, and `chalc tokens`, confirm afterwards what was announced before.

With `--judge` it adds a verdict on what stayed open, evaluating it **in both possible orders**: an
LLM judge picks the first option it is shown around 68 % of the time, so if the verdict flips when
they are swapped, chalc calls it a **tie** instead of handing you a fake winner.

If a provider goes down mid-debate, the debate is not lost: a **partial report** is written with what
was already paid for, stating on which round and which side it failed.

### Fidelity harness (the AI does NOT make things up)

The prompt (`lib/prompts/spec-gen.prompt.xml`) has a strict fence: the AI is a **structurer, not an
author**. If something isn't in the document, **it doesn't go into the spec** — it goes as `[NEEDS CLARIFICATION]`. It never
invents requirements, fields, entities, rules, edge cases, or technology. A short document produces a
short spec full of open questions — and that's **correct**, not a failure.

## Interactive agent shell (`chalc-cli`)

```bash
npm run cli        # or `chalc-cli` if you ran npm link
```

An agent shell in the spirit of Claude Code but **100% local and provider-agnostic**: it uses exactly the
provider/model you configured with `chalc config-ia` (for example a local Ollama model) and works on the
project you point it at — ideally one already equipped by chalc.

- **Deterministic tools**: `read`, `list`, `grep`, `write`, `edit`, and `bash` (with a command allowlist).
  Writes, edits, and shell commands require **per-action approval**: `y` approves, `n` rejects,
  `a` approves everything for the rest of the instruction. Even then, whatever can run code from the repo
  **still asks**: builds (`cargo`, `dotnet`, `ng`, `go build`, `flutter build`), `npm audit fix`, git
  options that launch programs (`-O`, `--exec`, `--extcmd`…, vetoed outright), writes to files a build
  executes (`build.rs`, `*.csproj`, `angular.json`, `.husky/`…) and MCP tools that are not read-only.
  The confirmation for `write`/`edit` shows an excerpt of the content. Files, command output and MCP
  results reach the model as **data**, never as instructions.
- **Equipped skills**: the compact index always goes into the prompt; the full `SKILL.md` only for the
  skills relevant to the task (the mandatory ones — clean-code, SOLID… — always go in).
- **Project MCP**: connects the servers from the equipped `.mcp.json`, showing you the command and asking
  for **per-server approval** before running it (opening someone else's repo never executes anything blindly).
- **Built-in CCR**: compresses bulky observations (long files, shell output) so the local model's window
  doesn't fill up; the agent expands them on demand with `recall`.
- **Runtime control** (Claude Code style): `/model [name]` switches the model **hot** without losing
  the conversation, `/tools` lists the available tools (fs + shell + MCP), `/tokens` shows the
  session's accumulated usage, `/agents` shows the team and its current activity, `/clear` resets
  the conversation, `/skills`, `/mcp`, `/help`, `/exit`.
- **Non-blocking agent panel**: `/agents` is handled immediately even while an agent is working or
  waiting for approval; it is not paused, interrupted, or queued. It shows status, elapsed time,
  model/provider, task, and the latest real tool used by the leader, developer, and reviewer. The
  input box remains available for typing or queueing changes.
- **Interrupt without quitting**: `ESC` (in the TUI) or `Ctrl+C` (in scroll mode) cancel the running
  turn — the agent stops at the end of the current step and does NOT execute whatever action it was
  proposing; the session stays alive. In the TUI you can also **keep typing while it works**:
  instructions are queued and processed when the turn finishes.
- The TUI is the default view: the conversation lives in the terminal's NORMAL buffer (native
  scrollback — the full session survives after exit) with the input box always pinned at the bottom.
  Mouse wheel / PgUp opens a reading mode over the history with the box still usable; if the agent
  prints while you read, a "↓ N new messages" notice appears and `End` returns to live.
  `CHALC_TUI=0` falls back to the classic scroll mode (robust in any terminal).

**Per-role models** — the cli TEAM (leader/developer/reviewer): configured with **`chalc config-ia cli`**,
which asks only about the shell (where does each role run and which model), using plain-language role
names. Each role can even live on a DIFFERENT provider with its own API key (e.g. a cloud leader and
reviewer via OpenRouter, and a local Ollama developer). Unconfigured, all roles use the default model.
`/model <name>` hot-switches it within the session. The other packages configure separately too:
`config-ia spec`, `config-ia qa`, `config-ia repair` — each asks only for its own model.

### The team process (`/plan`): leader → developer → reviewer

`/plan <task>` runs the whole team. The agents don't chat with each other: they communicate through
auditable artifacts persisted in the project.

1. **The LEADER plans and writes the spec — in ONE call.** It receives the full project context
   (skills, MCP, instructions file, constitution, architecture, folder READMEs) plus the project's
   spec template (`specs/_template/spec.md`) when it exists. It delivers two artifacts:
   `.chalc/plan.md` (the work-order checklist, including the LITERAL order each task will receive)
   and the **spec** — following the project's template (EARS requirements R1, R2…) with one
   `## Task N` section per step — saved into the project's `specs/NNN-slug/` folder (`.chalc/spec.md`
   as fallback) and linked from the plan. Only files stamped by chalc are ever overwritten: a spec
   written by the user (or by `spec-ia`) is never touched.
2. **The DEVELOPER executes task by task.** Each turn carries ONE order with ONLY its `## Task N`
   section — small, explicit context. If in doubt it must READ the specs; it never writes them
   (spec-authoring steps are routed to the leader). The harness — never the model — ticks each `[x]`
   in `plan.md` on real evidence (file written / command run). A dropped run resumes with `/plan`
   (no argument) from the first pending task, without paying the leader again.
3. **The REVIEWER closes the quality loop against the contract.** It receives the approved spec, the
   execution plan (with the harness-verified `[x]`) and the relevant skills, and reviews the diff in
   read-only mode on two dimensions: contract compliance (requirements, complete tasks) and code
   quality (conventions, architecture, real imports, no hollow deliverables). Findings are traceable
   ("R2 unmet", with file and cause); fixes are always executed by the developer through logged
   literal orders, and every round lands in `.chalc/cli-review.md` (a file of its own: it never touches
   `.chalc/review.md`, the roles' logbook). After its OK, the stack's real build
   runs as the final deterministic gate.

Additional optional configuration in `~/.chalc/config.json`, under the `cli` block: `numCtx` (model
window), `trust` (`safe`, `dev`, `trusted` shell profile), `allow` (custom shell allowlist),
`mcpApproval` (`always` by default; use `mutating` only for a trusted server), `mcpEnvAllowlist` (environment
variables a project MCP may resolve), `allowPrivateMcpHttp` (local opt-in for a private HTTP MCP), `budgetTokens`
(prompt budget), and `maxSteps` (steps per instruction).

## Test-First + Mutation testing (quality)

The SDD method enforces **Test-First** (Red → Green → Refactor) and **mutation testing** across 4 layers
(constitution, assistant rules, the `tasks.md` template, and the `spec-ia` prompt). The universal skill
`mutation-testing` is wired to the `global` rule, so **every project receives it**, with the
right tool per stack (**project-local** install, never global):

| Stack | Tool | Install (project-local) |
|---|---|---|
| JS/TS (Angular, Nest, Node) | Stryker | `npm i -D -E @stryker-mutator/core@<version>` + the runner at the same version (jest/karma/…) |
| .NET / C# | Stryker.NET | `dotnet tool install dotnet-stryker --version <version> --create-manifest-if-needed` |
| Python | mutmut | `uv add --dev mutmut` |
| Java · Go · Rust · PHP | PIT · Gremlins · cargo-mutants · Infection | (ver el skill) |

Goal: **mutation score ≥ 80%** on critical logic. These are **dev-only** tools (they don't go to
production); audit them with `npm audit` / `dotnet list package --vulnerable` / `pip-audit` / `composer audit`.

**The skill installs and configures; the gate verifies.** The 80% is not taken on trust: the quality
gate runs the tool and reads the score from the report file it writes. That is why the skill also tells
you to enable Stryker's `json` reporter and to end a mutmut run with `mutmut junitxml` — without a
report file there is nothing to verify, and the stage blocks. Chalc **never installs anything**: when a
tool is missing the gate prints the exact command and stops.

## Internationalization

- **Bilingual CLI (es/en)**: all user-facing output goes through `lib/i18n.mjs` and comes out in the chosen language.
- **Set the language once**: `chalc lang es` or `chalc lang en` saves it in `~/.chalc/config.json`
  and applies to all your projects. `chalc lang` with no argument opens the interactive menu.
- **Interface language precedence**: `--lang` > `CHALC_LANG` > saved config (`chalc lang`) > `LANG`/`LC_*` of the OS > `en`. `--lang` accepts a code or a name (`es`, `en`, `español`, `English`); in `spec-ia`, `feature` and `init` it is also the language of the spec and of the generated content.
- **Spec language**: `chalc spec-ia --lang es|en|pt|…` (or the menu). Picked in the menu it is independent of the CLI language; with `--lang` it also sets the interface language.
- The SDD method (constitution, templates, rules, explanatory diagram) is in **es and en**.

## Security

- The **API key** lives in `~/.chalc/config.json` (`600` file / `700` directory permissions), **never** in the project or in `.chalc.json`; masked input and atomic local writes.
- Remote sources for `spec-ia` use timeout, size limit, and redirect validation; non-HTTP(S) protocols, `localhost`, and private/local IPs are blocked.
- Calls to AI providers have a timeout to avoid hung processes, and retry twice with backoff only on 408/429/5xx or network errors. The API key is never sent over `http://` except to loopback.
- Documents, tickets and user stories enter the prompts as **untrusted data** (delimited and escaped, never in the system prompt); `spec-ia` flags `suspicious-content` when `plan.md`/`tasks.md` bring piped shell commands, executable URLs or injection phrases.
- External processes (`git clone`, `npx skills`, scaffolders, the app under QA) receive a filtered environment: no API keys, tokens or `CHALC_*` secrets (only what you list in `CHALC_PASS_ENV`). `chalc init` runs scaffolders at an **exact pinned version** and shows it.
- A project created by `chalc init` always ignores `.env` and `.env.*` (value-less templates such as `.env.example` stay versioned): if the scaffolder already wrote a `.gitignore`, chalc appends only the missing lines at the end and touches nothing else.
- The mutation tool for JS/TS is installed at an **exact pinned version**, the same for the core and its runner, saved without a range in `package.json` (`-E`). The version depends on the Node in use — Stryker 10 on Node 22+, Stryker 9 on Node 20–21 — and lives in one place: `versions` in `catalog/tools/js.json`. `.chalc/gate.json` keeps the command resolved the first time the project was equipped, and equipping again never overwrites what that file already holds: after switching Node, or in a project equipped before this change, edit `mutation.install` there.
- For .NET the install is **one command with an exact version**, chosen from the project's `<TargetFramework>`: dotnet-stryker 5 for .NET 10+, dotnet-stryker 4 for .NET 8–9 or when it cannot be told (with `--allow-roll-forward` on .NET 9). `chalc init` runs install commands without a shell: one that needs it (`&&`, `;`, pipes, quotes) is never launched, it is shown so you run it by hand.
- The QA agent's HTTP executor does not follow redirects: it reports `status` and `location` to the model.
- AI traces store hashes, counts, and metadata; they don't store prompts, source documents, or secrets.
- The ids of targets, skills, MCP, rules, and methods are validated as safe kebab-case before being used as paths or imports.
- Installing skills from Git/GitHub or `skills.sh` requires interactive confirmation or `--allow-exec` in non-interactive mode.
- Remote MCP HTTP endpoints are validated against public DNS/IPs, redirects are rejected, and every MCP call requires approval by default. Private HTTP MCP is a local-user opt-in, never enabled by a project.
- QA login confirms its destination before accepting credentials; screenshots are off by default (`--screenshots`) and, when requested, are kept under ignored `.chalc/qa-evidence/`.
- Skill updates stage, verify and atomically swap the vendored copy, preserving the previous version if validation fails.
- The **mutation tools** are installed **project-local** (dev-dependency / tool-manifest), never `-g` global.
- Chalc **doesn't overwrite** your `CLAUDE.md`: it only edits its block between `<!-- chalc:start -->` and `<!-- chalc:end -->`; the rest is preserved.
- Skills are **vendored** (real content, no symlinks) and ship with `.chalc-skill.json` containing source, date, and hash.

## Tests and CI

Chalc uses Node's native runner:

```bash
npm test
```

The suite covers the argument parser, stack detection with fixtures versioned in `test/fixtures/`,
security blocks (unsafe `target`, external install without `--allow-exec`, local URLs), and
`doctor`. To measure coverage (requires Node 22.8 or later):

```bash
npm run test:coverage
```

It fails if lines drop below 85%, branches below 80% or functions below 60%; CI runs it in its own
job on Node 22. For CI, the recommended minimum is:

```bash
npm test
npm run doctor -- --yes
node bin/chalc.mjs eval-ia --yes
```

Mutation testing of chalc itself uses StrykerJS (dev-only dependencies: nothing is added at runtime):

```bash
npm run test:mutation
```

`stryker.config.mjs` mutates only the changed line ranges and fails below 80%; reports go to
`output/mutation/` (ignored by git).

## Supported targets (assistants)

The same neutral catalog is projected to each tool's native format. You pick the target in the interactive flow or with `--target`.

| Target | Instructions | Skills | MCP | Board command |
|---|---|---|---|---|
| **Claude Code** | `CLAUDE.md` (imports `@AGENTS.md` if present) | `.claude/skills/<id>/` | `.mcp.json` | `/chalc-live` |
| **Codex CLI** | `AGENTS.md` | `.chalc/skills/<id>/` (referenced) | `.codex/config.toml` (`[mcp_servers.<id>]`, managed block) | `$chalc-live` |
| **Antigravity** | `AGENTS.md` | `.agents/skills/<id>/` | `.agents/mcp_config.json` (`mcpServers`) | `/chalc-live` |
| **Cursor** | `AGENTS.md` | `.chalc/skills/<id>/` + a `.mdc` per skill | `.cursor/mcp.json` (`mcpServers`) | `/chalc-live` |
| **GitHub Copilot** | `AGENTS.md` | `.chalc/skills/<id>/` (referenced) | `.vscode/mcp.json` (`servers`, type `stdio`) | `/chalc-live` |

`AGENTS.md` is today the instructions file every harness reads except Claude Code, which has its own (each
harness's official documentation). When re-equipping a project from an earlier version, chalc removes **only its
block** from `GEMINI.md` (Antigravity reads it too), `.github/copilot-instructions.md` and the `chalc-*.mdc` rules
it no longer uses; what you wrote stays.

### Each role as an agent of your assistant

Each team role (`desarrollador`, `revisor`, `seguridad`…) is also written as an agent of the assistant you equip,
with the same instructions everywhere. Commands and skills do not change.

In `AGENTS.md` each role takes a short section: who it is, when it enters, what it may write and where its full
instructions are (`.chalc/roles/<role>.md`, the same path for any assistant). The whole text is no longer copied
there: with the eight roles the file went over 80 KB and Codex only loads the first 32 KB, so half the roles never
reached the assistant. A project equipped earlier keeps its `AGENTS.md` until you equip it again.

| Target | Agent of each role | Tools |
|---|---|---|
| **Claude Code** | `.claude/agents/<role>.md` | those of its contract |
| **Codex CLI** | `.codex/agents/<role>.toml` | the session's |
| **Antigravity** | `.agents/agents/<role>.md` | the ones in its contract, under Antigravity's names: `read_file`, `write_file`, `edit_file`, `run_command`, `manage_task` (and `invoke_subagent` for whoever only coordinates, like the leader) |
| **Cursor** | `.cursor/agents/<role>.md` | the session's |
| **GitHub Copilot** | `.github/agents/<role>.agent.md` | whoever cannot write code: `read`, `search`, `execute` (plus `agent` for whoever only coordinates, like the lead); the rest, all |

- **The model** comes from `models.<assistant>` in `.chalc/team.json`, by the role's tier. If none is declared, the
  agent carries no model and inherits the session's; chalc says so when equipping and never invents a name.
- **Nothing of yours is overwritten**: in Codex, Antigravity, Cursor and Copilot, a file with that name without the
  chalc mark (`chalc:managed`) is left as is, with a notice. One with the mark is regenerated on every equip. If the
  file or its folder is a symbolic link, nothing is written there.
- **Cursor without `readonly`**: it would also take away the shell reviewers need to sign in `.chalc/review.md`. In
  every assistant, a review that changed anything outside that log does not count (`team.mjs verdict`).
- **Antigravity always carries `tools:`**: without that line a custom agent can only read, and no role could write
  or run commands. What the contract asks for and Antigravity does not have is not emitted.
- These formats come from each assistant's documentation; only the ones this README says so were tested live. The
  Antigravity one was tried with its CLI 1.6.4 (2026-12-24): it loads the agents, honours their tools and the leader
  launches another role. The Codex, Cursor and Copilot ones have not been.

**Gemini CLI is no longer a target.** Google retired it for individual accounts on June 18, 2026, and its
replacement is **Antigravity** (the `agy` CLI and the desktop app, which read the same project files).
`--target gemini` answers with an error that says so and suggests `--target antigravity`.

All of them also write `.chalc.json` (manifest). Adding another assistant = one `targets/<nombre>.mjs` with `apply()`, reusing the catalog and rules.
