/**
 * Authentication Service
 *
 * Encapsulates business logic for user registration, password management,
 * and admin code validation. Follows the factory/DI pattern established
 * by list-service.js.
 *
 * @module services/auth-service
 */

const logger = require('../utils/logger');
const { DEFAULT_ACCENT } = require('../utils/color-utils');
const { ensureDb } = require('../db/postgres');
const {
  createUsersRepository,
} = require('../db/repositories/users-repository');
const {
  hashExtensionToken,
  extensionTokenLookup,
} = require('./auth-utils-service');

// ── Constants ────────────────────────────────────────────────────────────────

const BCRYPT_SALT_ROUNDS = 12;

const SESSION_DEFAULT_MS = 24 * 60 * 60 * 1000; // 1 day
const SESSION_REMEMBER_MS = 30 * SESSION_DEFAULT_MS; // 30 days

const EXTENSION_TOKEN_EXPIRY_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

/** Default values for newly-registered users. */
const USER_DEFAULTS = {
  spotifyAuth: null,
  tidalAuth: null,
  tidalCountry: null,
  accentColor: DEFAULT_ACCENT,
  timeFormat: '24h',
  dateFormat: 'MM/DD/YYYY',
  approvalStatus: 'pending',
};

// ── Factory ──────────────────────────────────────────────────────────────────

/**
 * Create an auth service instance with injected dependencies.
 *
 * @param {Object} [deps]
 * @param {import('../db/types').DbFacade} [deps.db] - Canonical datastore.
 *   Required at runtime: ensureDb() throws when it is absent.
 * @param {Object} [deps.usersRepository] - Users repository (built from db when omitted)
 * @param {Object} [deps.bcrypt]     - bcrypt/bcryptjs library
 * @param {Object} [deps.crypto]     - Node crypto module
 * @param {Object} [deps.logger]     - Logger instance
 * @returns {Object} Auth service methods
 */
// eslint-disable-next-line max-lines-per-function -- Auth service intentionally groups registration, password, session, and extension-token flows
function createAuthService(deps = {}) {
  const db = ensureDb(deps.db, 'AuthService');
  const usersRepository = deps.usersRepository || createUsersRepository({ db });

  const bcryptDep = deps.bcrypt || require('bcryptjs');
  const log = deps.logger || logger;
  const crypto = deps.crypto || require('crypto');

  async function getUserById(userId) {
    return usersRepository.findById(userId);
  }

  async function getUserByEmail(email) {
    return usersRepository.findByEmail(email);
  }

  async function getUserByResetToken(token, nowMs = Date.now()) {
    return usersRepository.findByResetToken(token, nowMs);
  }

  async function issuePasswordResetToken(userId, token, expiresMs) {
    return usersRepository.setResetToken(userId, token, expiresMs);
  }

  async function acquirePasswordResetCooldown(email) {
    return require('../db/repositories/password-reset-cooldowns').acquirePasswordResetCooldown(
      deps.db,
      email
    );
  }

  async function resetPasswordByToken(token, nowMs, newHash) {
    const user = await usersRepository.findByResetToken(token, nowMs);
    const updated = await usersRepository.resetPasswordByToken(
      token,
      nowMs,
      newHash
    );
    if (updated && user)
      require('../utils/websocket').broadcast.invalidateUserSessions(user._id);
    return updated;
  }

  // ── Registration ─────────────────────────────────────────────────────────

  /**
   * Validate registration inputs.
   * @returns {{ valid: boolean, error?: string }}
   */
  function validateRegistration(
    { email, username, password, confirmPassword },
    validators
  ) {
    const { isValidEmail, isValidUsername, isValidPassword } = validators;

    if (!email || !username || !password || !confirmPassword) {
      return { valid: false, error: 'All fields are required' };
    }
    if (password !== confirmPassword) {
      return { valid: false, error: 'Passwords do not match' };
    }
    if (!isValidEmail(email)) {
      return { valid: false, error: 'Please enter a valid email address' };
    }
    if (!isValidUsername(username)) {
      return {
        valid: false,
        error:
          'Username can only contain letters, numbers, and underscores and must be 3-30 characters',
      };
    }
    if (!isValidPassword(password)) {
      return {
        valid: false,
        error: 'Password must be at least 8 characters',
      };
    }
    return { valid: true };
  }

  /**
   * Register a new user.
   *
   * @param {Object} input - { email, username, password, confirmPassword }
   * @param {Object} validators - { isValidEmail, isValidUsername, isValidPassword }
   * @returns {Promise<{ user: Object, validation?: Object }>}
   * @throws {Error} on database / hashing errors
   */
  async function registerUser(input, validators) {
    const validation = validateRegistration(input, validators);
    if (!validation.valid) {
      return { user: null, validation };
    }

    const { email, username, password } = input;

    // Hash password
    const hash = await bcryptDep.hash(password, BCRYPT_SALT_ROUNDS);
    if (!hash) {
      throw new Error('Password hashing failed');
    }

    const existingResult = await db.raw(
      `SELECT email, username
       FROM users
       WHERE email = $1 OR username = $2`,
      [email, username],
      { name: 'auth-service-registration-duplicates', retryable: true }
    );

    if (existingResult.rows.some((row) => row.email === email)) {
      return {
        user: null,
        validation: { valid: false, error: 'Email already registered' },
      };
    }

    if (existingResult.rows.some((row) => row.username === username)) {
      return {
        user: null,
        validation: { valid: false, error: 'Username already taken' },
      };
    }

    const timestamp = new Date();
    const userId = crypto.randomBytes(12).toString('hex');
    const insertResult = await db.raw(
      `INSERT INTO users (
         _id, email, username, hash, spotify_auth, tidal_auth, tidal_country,
         accent_color, time_format, date_format, approval_status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING _id, email, username, hash,
                 accent_color, time_format, date_format,
                 spotify_auth, tidal_auth, tidal_country,
                 approval_status, created_at, updated_at`,
      [
        userId,
        email,
        username,
        hash,
        USER_DEFAULTS.spotifyAuth,
        USER_DEFAULTS.tidalAuth,
        USER_DEFAULTS.tidalCountry,
        USER_DEFAULTS.accentColor,
        USER_DEFAULTS.timeFormat,
        USER_DEFAULTS.dateFormat,
        USER_DEFAULTS.approvalStatus,
        timestamp,
        timestamp,
      ],
      { name: 'auth-service-register-user' }
    );

    const row = insertResult.rows[0];
    const newUser = {
      _id: row._id,
      email: row.email,
      username: row.username,
      hash: row.hash,
      accentColor: row.accent_color,
      timeFormat: row.time_format,
      dateFormat: row.date_format,
      spotifyAuth: row.spotify_auth,
      tidalAuth: row.tidal_auth,
      tidalCountry: row.tidal_country,
      approvalStatus: row.approval_status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

    log.info('New user registered (pending approval)', { email, username });
    return { user: newUser, validation: { valid: true } };
  }

  // ── Admin approval event ─────────────────────────────────────────────────

  /**
   * Create an admin event for new-user approval.
   * Silently logs errors — registration should not fail if this does.
   */
  async function createApprovalEvent(adminEventService, user) {
    if (!adminEventService) {
      log.warn('Admin event service not available, skipping approval event');
      return;
    }

    try {
      await adminEventService.createEvent({
        type: 'account_approval',
        title: 'New User Registration',
        description: `User "${user.username}" (${user.email}) has registered and needs approval.`,
        data: {
          userId: user._id,
          username: user.username,
          email: user.email,
        },
        priority: 'normal',
        actions: [
          { id: 'approve', label: '✅ Approve' },
          { id: 'reject', label: '❌ Reject' },
        ],
      });
      log.info('Admin event created for registration approval', {
        username: user.username,
      });
    } catch (eventError) {
      log.error('Failed to create admin event for registration', {
        error: eventError.message,
      });
    }
  }

  // ── Password change ──────────────────────────────────────────────────────

  /**
   * Change a user's password.
   *
   * @param {string} userId
   * @param {string} currentHash  - The user's current bcrypt hash
   * @param {Object} input        - { currentPassword, newPassword, confirmPassword }
   * @param {Function} isValidPassword
   * @returns {Promise<{ success: boolean, error?: string, newHash?: string }>}
   */
  async function changePassword(userId, currentHash, input, isValidPassword) {
    const { currentPassword, newPassword, confirmPassword } = input;

    if (!currentPassword || !newPassword || !confirmPassword) {
      return { success: false, error: 'All fields are required' };
    }
    if (newPassword !== confirmPassword) {
      return { success: false, error: 'New passwords do not match' };
    }
    if (!isValidPassword(newPassword)) {
      return {
        success: false,
        error: 'New password must be at least 8 characters',
      };
    }

    const isMatch = await bcryptDep.compare(currentPassword, currentHash);
    if (!isMatch) {
      return { success: false, error: 'Current password is incorrect' };
    }

    const newHash = await bcryptDep.hash(newPassword, BCRYPT_SALT_ROUNDS);
    return { success: true, newHash };
  }

  // ── Admin code validation ────────────────────────────────────────────────

  /**
   * Validate an admin code and grant admin role.
   *
   * @param {string} code          - Submitted admin code
   * @param {string} userId        - Requesting user's ID
   * @param {Object} adminCodeState - Global admin code state
   * @returns {{ valid: boolean, error?: string }}
   */
  function validateAdminCode(code, userId, adminCodeState) {
    const submittedCode = code ? code.toUpperCase().trim() : null;
    const isExpired = new Date() > adminCodeState.adminCodeExpiry;

    log.info('Admin code validation', {
      userId,
      hasSubmittedCode: !!submittedCode,
      codeLength: submittedCode ? submittedCode.length : 0,
      isExpired,
      expiresAt: adminCodeState.adminCodeExpiry.toISOString(),
    });

    if (!code || submittedCode !== adminCodeState.adminCode || isExpired) {
      return { valid: false, error: 'Invalid or expired admin code' };
    }

    return { valid: true };
  }

  /**
   * Finalize admin code usage after the DB role update succeeds.
   * Tracks who used the code and regenerates it.
   */
  function finalizeAdminCodeUsage(adminCodeState, userEmail) {
    adminCodeState.lastCodeUsedBy = userEmail;
    adminCodeState.lastCodeUsedAt = Date.now();
    log.info('🔄 Regenerating admin code after successful use...');
    adminCodeState.generateAdminCode();
  }

  // ── Session helpers ──────────────────────────────────────────────────────

  /**
   * Compute session cookie maxAge based on "remember me" flag.
   * @param {*} rememberValue - Form value: 'on', 'true', or true
   * @returns {number} maxAge in milliseconds
   */
  function getSessionMaxAge(rememberValue) {
    const remember =
      rememberValue === 'on' ||
      rememberValue === 'true' ||
      rememberValue === true;
    return remember ? SESSION_REMEMBER_MS : SESSION_DEFAULT_MS;
  }

  // ── Extension token management ────────────────────────────────────────────

  /**
   * Generate and store a new extension token for a user.
   *
   * @param {Object|null} _unused - Ignored positional slot kept for call-site arity
   * @param {string} userId
   * @param {string} userAgent - Request User-Agent string
   * @param {Function} generateToken - Token generation function
   * @returns {Promise<{ token: string, expiresAt: string }>}
   */
  async function createExtensionToken(
    _unused,
    userId,
    userAgent,
    generateToken,
    authVersion = '0'
  ) {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + EXTENSION_TOKEN_EXPIRY_MS);

    // Store only the hash + a short non-secret lookup prefix. The raw token is
    // returned to the caller once and is never recoverable from the database.
    await db.raw(
      `INSERT INTO extension_tokens (user_id, token_hash, token_lookup, expires_at, user_agent, auth_version)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        userId,
        hashExtensionToken(token),
        extensionTokenLookup(token),
        expiresAt,
        userAgent,
        String(authVersion),
      ],
      { name: 'extension-tokens-insert' }
    );

    return { token, expiresAt: expiresAt.toISOString() };
  }

  /**
   * Slide a live extension token's expiry forward to a full term, so an
   * extension in regular use never has to authorize again. Revoked, expired
   * or password-invalidated tokens are left alone.
   *
   * @param {string} token
   * @param {string} userId
   * @returns {Promise<{ expiresAt: string }|null>} null when not extendable
   */
  async function extendExtensionToken(token, userId) {
    const expiresAt = new Date(Date.now() + EXTENSION_TOKEN_EXPIRY_MS);
    const result = await db.raw(
      `UPDATE extension_tokens t
       SET expires_at = GREATEST(t.expires_at, $4)
       FROM users u
       WHERE t.token_lookup = $1 AND t.token_hash = $2 AND t.user_id = $3
         AND t.is_revoked = FALSE AND t.expires_at > NOW()
         AND u._id = t.user_id AND u.auth_version = t.auth_version
       RETURNING t.expires_at`,
      [
        extensionTokenLookup(token),
        hashExtensionToken(token),
        userId,
        expiresAt,
      ],
      { name: 'extension-tokens-extend' }
    );
    const row = result.rows?.[0];
    return row ? { expiresAt: new Date(row.expires_at).toISOString() } : null;
  }

  /**
   * Revoke an extension token owned by a specific user.
   *
   * @param {Object|null} _unusedPoolArg - Ignored positional slot kept for call-site arity
   * @param {string} token
   * @param {string} userId
   * @returns {Promise<{ revoked: boolean }>}
   */
  async function revokeExtensionToken(_unusedPoolArg, token, userId) {
    const result = await db.raw(
      `UPDATE extension_tokens
       SET is_revoked = TRUE
       WHERE token_lookup = $1 AND token_hash = $2 AND user_id = $3`,
      [extensionTokenLookup(token), hashExtensionToken(token), userId],
      { name: 'extension-tokens-revoke' }
    );
    return { revoked: result.rowCount > 0 };
  }

  /**
   * Revoke every active extension token for a user.
   * Called when the password changes so stolen tokens die with it.
   *
   * @param {string} userId
   * @returns {Promise<{ revokedCount: number }>}
   */
  async function revokeAllExtensionTokens(userId) {
    const result = await db.raw(
      `UPDATE extension_tokens
       SET is_revoked = TRUE
       WHERE user_id = $1 AND is_revoked = FALSE`,
      [userId],
      { name: 'extension-tokens-revoke-all' }
    );
    return { revokedCount: result.rowCount };
  }

  /**
   * List all extension tokens for a user.
   *
   * @param {Object|null} _unusedPoolArg - Ignored positional slot kept for call-site arity
   * @param {string} userId
   * @returns {Promise<Array>}
   */
  async function listExtensionTokens(_unusedPoolArg, userId) {
    const result = await db.raw(
      `SELECT id, created_at, last_used_at, expires_at, user_agent, is_revoked
       FROM extension_tokens
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [userId],
      { name: 'extension-tokens-list', retryable: true }
    );
    return result.rows;
  }

  // ── Public API ───────────────────────────────────────────────────────────

  return {
    registerUser,
    createApprovalEvent,
    changePassword,
    validateAdminCode,
    finalizeAdminCodeUsage,
    getSessionMaxAge,
    createExtensionToken,
    extendExtensionToken,
    revokeExtensionToken,
    revokeAllExtensionTokens,
    listExtensionTokens,
    getUserById,
    getUserByEmail,
    getUserByResetToken,
    issuePasswordResetToken,
    acquirePasswordResetCooldown,
    resetPasswordByToken,
  };
}

module.exports = {
  createAuthService,
  // Export constants for use in routes and tests
  BCRYPT_SALT_ROUNDS,
  SESSION_DEFAULT_MS,
  SESSION_REMEMBER_MS,
  EXTENSION_TOKEN_EXPIRY_MS,
  USER_DEFAULTS,
};
