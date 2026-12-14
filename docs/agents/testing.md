# Testing guidelines

Moved from `AGENTS.md`, which keeps the short rules and points here.

## Quality Assurance

### Test Suite Overview

We focus on testing what matters: security, authentication, and critical paths.

#### Core Tests (`npm test`)

- **Security Middleware**: CSRF, XSS prevention, rate limiting, security headers
- **Session Management**: Authentication flows, session persistence, security
- **Auth Utilities**: Password hashing, token validation, auth helpers
- **Basic Smoke Tests**: Server initialization, core routes, database connectivity

#### End-to-End Tests (Headless Browser Tests)

- **Critical User Journeys**: Registration, login/logout, basic operations, security validation
- **Run on host**: Connects to containerized app at http://localhost:3000
- **Headless execution**: Tests run without UI for speed and CI compatibility

### Test Quality Standards

- **Security first**: All security tests must pass before deployment
- **Aim for good coverage**: Increase test coverage where practical
- **Manual testing**: Always verify UI/UX changes in browser

### Writing Tests for New Code

**When introducing new code, ALWAYS write corresponding tests.**

#### What Requires Tests

- **New utilities/helpers**: Any new function in `utils/`, `validators.js`, `auth-utils.js`, etc.
- **New middleware**: Request handlers, error handlers, security features
- **New API endpoints**: Routes that handle user data or business logic
- **Bug fixes**: Add a test that would have caught the bug before fixing it
- **Security features**: Authentication, authorization, input validation, sanitization

#### What May Skip Tests

- **Trivial changes**: Typo fixes, comment updates, formatting
- **View templates**: EJS files (test the data they receive, not the HTML)
- **Build scripts**: One-off utility scripts in `scripts/`
- **Configuration**: Package.json, docker-compose, etc.

#### Test-Writing Workflow

1. **Design for testability**: Use dependency injection pattern (see below)
2. **Write the test first** (or immediately after): Don't wait until "later"
3. **Follow existing patterns**: Look at similar tests in `test/` for structure
4. **Test the behavior**: Focus on inputs/outputs and edge cases, not implementation
5. **Run tests locally**: `npm test` before committing
6. **Verify coverage**: Check that tests exercise the affected critical paths

#### Example: Adding a New Utility

```javascript
// ✅ GOOD: Write the utility with dependency injection
// utils/email-sender.js
function createEmailSender(deps = {}) {
  const logger = deps.logger || require('./logger');
  const fetch = deps.fetch || require('node-fetch');

  async function sendEmail(to, subject, body) {
    logger.info(`Sending email to ${to}`);
    // ... implementation
    return { success: true };
  }

  return { sendEmail };
}

const defaultInstance = createEmailSender();
module.exports = { createEmailSender, ...defaultInstance };
```

```javascript
// ✅ GOOD: Write the test immediately
// test/email-sender.test.js
const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const { createEmailSender } = require('../utils/email-sender.js');

describe('email-sender', () => {
  it('should send email with correct parameters', async () => {
    const mockLogger = { info: mock.fn(), error: mock.fn() };
    const mockFetch = mock.fn(() => Promise.resolve({ ok: true }));

    const { sendEmail } = createEmailSender({
      logger: mockLogger,
      fetch: mockFetch,
    });

    const result = await sendEmail('test@example.com', 'Hello', 'World');

    assert.strictEqual(result.success, true);
    assert.strictEqual(mockLogger.info.mock.calls.length, 1);
  });
});
```

#### Why This Matters

- **Prevents regressions**: Tests catch breaking changes before deployment
- **Documents behavior**: Tests show how code is meant to be used
- **Enables refactoring**: Confident changes when tests pass
- **Maintains quality**: Keeps codebase reliable and maintainable

### Writing Testable Code (Dependency Injection Pattern)

Modules should use **dependency injection** to allow tests to mock external dependencies without creating duplicate files.

#### Pattern for Modules

```javascript
// utils/example.js
function createExample(deps = {}) {
  // Inject dependencies with defaults for production use
  const logger = deps.logger || require('./logger');
  const db = deps.db || require('../db');

  function doSomething() {
    logger.info('Doing something');
    return db.query('SELECT * FROM things');
  }

  return { doSomething };
}

// Create default instance for app to use unchanged
const defaultInstance = createExample();

// Export both factory (for tests) and default functions (for app)
module.exports = { createExample, ...defaultInstance };
```

#### Pattern for Tests

```javascript
// test/example.test.js
const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const { createExample } = require('../utils/example.js');

describe('example', () => {
  it('should log and query database', async () => {
    // Create mocks
    const mockLogger = { info: mock.fn(), error: mock.fn() };
    const mockDb = { query: mock.fn(() => Promise.resolve([{ id: 1 }])) };

    // Inject mocks via factory
    const { doSomething } = createExample({
      logger: mockLogger,
      db: mockDb,
    });

    const result = await doSomething();

    assert.strictEqual(mockLogger.info.mock.calls.length, 1);
    assert.strictEqual(mockDb.query.mock.calls.length, 1);
    assert.deepStrictEqual(result, [{ id: 1 }]);
  });
});
```

#### Existing Modules Using This Pattern

| Module                         | Factory Function             | Injectable Dependencies |
| ------------------------------ | ---------------------------- | ----------------------- |
| `utils/spotify-auth.js`        | `createSpotifyAuth(deps)`    | `fetch`                 |
| `utils/logger.js`              | `Logger` class               | `console`, `fs`         |
| `middleware/response-cache.js` | `ResponseCache` class        | None (self-contained)   |
| `middleware/error-handler.js`  | `createErrorHandler(logger)` | `logger`                |

#### Benefits

- **No duplicate files**: Tests import from the same file as production code
- **Full control**: Tests can inject mocks for any dependency
- **Zero app changes**: Default exports work exactly as before
- **Isolated tests**: Each test gets fresh mocks, no shared state

### CI/CD Integration

- **Essential coverage**: Tests security, auth, and critical functionality
- **Clear reporting**: Quick feedback on what matters
- **Docker-ready**: Tests designed for containerized deployment

## Pre-commit Hooks (Recommended)

**Install git hooks to catch issues before commit:**

```bash
npm run changelog:setup
# or manually:
bash scripts/setup-git-hooks.sh
```

This installs:

- **pre-commit**: Runs `format:check` + `eslint --max-warnings 0` on staged JavaScript files only (catches formatting and linting issues before CI)
- **post-commit**: Prompts to update changelog for user-facing changes

**Benefits:**

- Catches prettier/eslint errors immediately
- Prevents CI failures from formatting issues
- Faster feedback loop (seconds vs minutes waiting for CI)

**Skip hooks if needed:**

```bash
git commit --no-verify  # Skip for emergency commits only
```
