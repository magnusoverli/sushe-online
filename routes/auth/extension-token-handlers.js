const BEARER_PREFIX = 'Bearer ';

/** The raw extension token from an `Authorization: Bearer` header, or null. */
function bearerToken(req) {
  const header = req.get('Authorization');
  return header && header.startsWith(BEARER_PREFIX)
    ? header.substring(BEARER_PREFIX.length)
    : null;
}

function createExtensionTokenHandlers(deps = {}) {
  const {
    asyncHandler,
    authService,
    db,
    generateExtensionToken,
    validateExtensionToken,
    cleanupExpiredTokens,
    sanitizeUser,
    saveSessionAsync,
    logger,
  } = deps;

  async function showExtensionAuthPage(req, res) {
    if (!req.isAuthenticated()) {
      req.session.extensionAuth = true;
      try {
        await saveSessionAsync(req);
      } catch (err) {
        logger.error('Session save error:', err);
      }
      return res.redirect('/login');
    }

    res.send(deps.extensionAuthTemplate(req.csrfToken(), req.user));
  }

  const createExtensionToken = asyncHandler(async (req, res) => {
    const userAgent = req.get('User-Agent') || 'Unknown';
    const result = await authService.createExtensionToken(
      db,
      req.user._id,
      userAgent,
      generateExtensionToken,
      req.user.authVersion
    );

    logger.info('Extension token generated', {
      userId: req.user._id,
      email: req.user.email,
    });

    res.json(result);
  }, 'generating extension token');

  const validateToken = asyncHandler(async (req, res) => {
    const token = bearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const userId = await validateExtensionToken(token, db);

    if (!userId) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    const user = await authService.getUserById(userId);
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    res.json({ valid: true, user: sanitizeUser(user) });
  }, 'validating extension token');

  // Bearer-only: a website session must not mint or extend extension access.
  const extendExtensionToken = asyncHandler(async (req, res) => {
    const token = bearerToken(req);
    const userId = token ? await validateExtensionToken(token, db) : null;
    const result = userId
      ? await authService.extendExtensionToken(token, userId)
      : null;
    if (!result) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    logger.info('Extension token extended', { userId });
    res.json(result);
  }, 'extending extension token');

  const revokeExtensionToken = asyncHandler(async (req, res) => {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({ error: 'Token required' });
    }

    const { revoked } = await authService.revokeExtensionToken(
      db,
      token,
      req.user._id
    );

    if (!revoked) {
      return res.status(404).json({ error: 'Token not found' });
    }

    logger.info('Extension token revoked', {
      userId: req.user._id,
      email: req.user.email,
    });

    res.json({ success: true });
  }, 'revoking extension token');

  const listExtensionTokens = asyncHandler(async (req, res) => {
    const tokens = await authService.listExtensionTokens(db, req.user._id);
    res.json({ tokens });
  }, 'listing extension tokens');

  const cleanupTokens = asyncHandler(async (req, res) => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const deletedCount = await cleanupExpiredTokens(db);
    logger.info('Cleaned up expired tokens', { count: deletedCount });
    res.json({ deletedCount });
  }, 'cleaning up expired tokens');

  return {
    cleanupTokens,
    createExtensionToken,
    extendExtensionToken,
    listExtensionTokens,
    revokeExtensionToken,
    showExtensionAuthPage,
    validateToken,
  };
}

module.exports = {
  createExtensionTokenHandlers,
};
