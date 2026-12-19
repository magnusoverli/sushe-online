# AGENTS.md - Development Guidelines

Core rules for every task. Details and worked examples live in `docs/agents/`;
read the relevant file when a task touches that area.

| When you are…                                                                | Read                               |
| ---------------------------------------------------------------------------- | ---------------------------------- |
| Designing modules, layers or refactoring; code style, security, architecture | `docs/agents/design-principles.md` |
| Adding or changing backend logging                                           | `docs/agents/logging.md`           |
| Writing tests, making code testable (DI), git hooks                          | `docs/agents/testing.md`           |

## Do not create documentation files

Do not create markdown (.md) files (analysis, plans, API docs, notes, guides)
unless the user explicitly asks for that file. Report findings in the
conversation, add code comments where logic is non-obvious, and update existing
docs only when asked.

## Commands

- **Build**: `npm run build` (CSS + JS)
- **Dev**: `npm run dev` (watches server, CSS and JS)
- **Tests**: see [Testing](README.md#testing) for host and container commands
- **Lint**: `npm run lint` (eslint, allows warnings)
- **Lint strict**: `npm run lint:strict` (`format:check:source` + `eslint . --max-warnings 0`). CI's `npm test` runs this; it fails CI on any issue
- **Format**: `npm run format`; **check**: `npm run format:check` (all files) or `npm run format:check:source` (source dirs only, used by `lint:strict`)

### Before committing

Run `docker compose -f docker-compose.local.yml exec app npm run format` in the
bind-mounted development container. Run `npm run lint:strict` on the host, even
if tests fail because of infrastructure. Run the unit, integration and browser
tests as described in the README.

Optional git hooks (`npm run changelog:setup`) run format and lint checks on
staged files before each commit; skip with `--no-verify` only in emergencies.
Details: `docs/agents/testing.md`.

## Design principles (required)

Every change follows DRY, SoC and SOLID. Examples: `docs/agents/design-principles.md`.

- **DRY**: extract logic repeated 2+ times (3+ lines) into a function; replace
  magic numbers/strings with named constants; reuse validators.
- **SoC**: keep each layer to its job.

  | Layer          | Does                                     | Never                           |
  | -------------- | ---------------------------------------- | ------------------------------- |
  | `routes/`      | Endpoints, middleware; thin (< 15 lines) | Business logic, DB queries      |
  | `controllers/` | Parse/validate input, format responses   | Complex logic, direct DB access |
  | `services/`    | Business rules, orchestration            | HTTP concerns (req/res)         |
  | `db/`          | Queries, data access                     | Business logic                  |
  | `utils/`       | Pure functions                           | Side effects, DB, HTTP          |
  | `middleware/`  | Auth, logging, rate limits, errors       | Feature-specific logic          |

- **SOLID**: one responsibility per function/module; extend (e.g. strategy
  maps) rather than modify; consistent behaviour across implementations; small
  interfaces; inject dependencies instead of requiring concrete ones.
- **Refactor when** you see duplication, functions > 50 lines, files > 300
  lines, nesting > 3 levels, or modules reaching into each other's internals.

## Code style

- Prettier, 2-space indent; `const` by default, never `var`
- async/await with try/catch; no callback chains
- ES modules where possible, CommonJS for Node compatibility
- Comments only for complex or non-obvious logic
- Validate and sanitize input on client and server; parameterized queries;
  never commit secrets (use `.env`)

## Database changes

- Run `npm run validate:sql` for backend SQL changes. This and the type
  commands below need a development/test PostgreSQL 19 `DATABASE_URL` with
  `CREATEDB`; they migrate and drop their own temporary databases.
- Exercise dynamic SQL variants in PostgreSQL integration tests. Every dynamic
  query site needs representative scenarios in `scripts/database/sql-variants.js`
  or its helpers. Only SQL forwarding adapters belong in `sql-coverage.js`.
- After schema changes run `npm run db:generate-types`, commit the generated
  declarations, and verify `npm run db:check-types` and `npm run typecheck`.
- Keep internal numeric keys separate from external IDs. List API `groupId`
  uses `list_groups._id`; `groupInternalId` is for database operations.
- Include a PostgreSQL regression test for database bugs whenever feasible.

## Logging

Backend code logs through `utils/logger.js` (Pino) with structured objects,
never string interpolation: `logger.info('User logged in', { userId })`.
Never log passwords, tokens, API keys or CSRF tokens. Frontend code
(`src/js/*`, `browser-extension/*`) uses `console.*`. Levels and event patterns:
`docs/agents/logging.md`.

## Testing

New code ships with tests: utilities, middleware, endpoints, security
features, and a regression test for every bug fix. Templates, config and
one-off scripts may skip them. Make modules testable with the factory pattern
(`createX(deps = {})` returning functions, plus a default instance), and test
behaviour, not implementation. Details: `docs/agents/testing.md`.

## Git Commit Guidelines

- **Commit messages**: Write clear, meaningful commits that describe what changed and why
- **Structure**: Start with a straightforward summary, then use bullet points for detailed changes
- **Tone**: Informal and conversational, but clear and to the point
- **Examples**:
  - "Clean up linting errors - reduced from 500+ to 13 remaining"
  - "Fix authentication bug causing session loss"
  - "Add database migrations for schema versioning"
  - "Fix memory leak in background job processor"
  - "Refactor API endpoints to reduce response payload size"
