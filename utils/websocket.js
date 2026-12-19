/**
 * WebSocket service for real-time list synchronization
 * Uses Socket.io for bidirectional communication between clients
 */

const { Server } = require('socket.io');
const { getRealtimeOrigin } = require('./realtime-origin');
const AUTH_RECHECK_INTERVAL_MS = 30 * 1000;
const { resolveSessionIdentity } = require('../services/session-identity');
const {
  incWebsocketConnections,
  decWebsocketConnections,
  incWebsocketEvent,
} = require('./metrics');
const {
  isAllowedOrigin,
  createOriginPolicyFromEnv,
} = require('./origin-policy');

/**
 * Create broadcast helpers that emit to a user's room
 * @param {Function} getIO - () => io (Socket.io server)
 * @param {Object} logger - Logger instance
 * @returns {Object} Broadcast methods
 */
function createBroadcast(getIO, logger) {
  function emitToUser(event, warnMsg, userId, payload, options = {}) {
    const io = getIO();
    if (!io) {
      logger.warn(warnMsg);
      return;
    }
    const userRoom = `user:${userId}`;
    // List/library mutations are acknowledged by the HTTP response. Album
    // enrichment events still reach the origin to reconcile canonical metadata.
    const excludeSocketId =
      options.excludeSocketId ||
      (event.startsWith('list:') || event === 'library:updated'
        ? getRealtimeOrigin()
        : undefined);
    if (excludeSocketId) {
      io.to(userRoom).except(excludeSocketId).emit(event, payload);
    } else {
      io.to(userRoom).emit(event, payload);
    }
    incWebsocketEvent(event);
  }

  return {
    sharedViewsUpdated() {
      getIO()?.emit('shared-views:updated', {});
    },
    yearLocksUpdated() {
      const io = getIO();
      const origin = getRealtimeOrigin();
      (origin ? io?.except(origin) : io)?.emit('year-locks:updated', {});
    },
    libraryUpdated(userId) {
      emitToUser('library:updated', 'WebSocket not initialized', userId, {});
    },
    invalidateUserSessions(userId) {
      const io = getIO();
      if (!io) return;
      io.to(`user:${userId}`).emit('session:invalidated', {
        reason: 'credentials_changed',
      });
      io.in(`user:${userId}`).disconnectSockets(true);
    },
    // NOTE: Events now use listId instead of listName to support duplicate names
    listUpdated(userId, listId, options = {}) {
      emitToUser(
        'list:updated',
        'WebSocket not initialized, cannot broadcast list:updated',
        userId,
        {
          listId,
          updatedAt: new Date().toISOString(),
          ...(options.revision != null ? { revision: options.revision } : {}),
          ...(options.privateEdit && { privateEdit: true }),
        },
        options
      );
      logger.debug('Broadcast list:updated', { userId, listId });
    },
    listCreated(userId, listId, listName, year) {
      emitToUser(
        'list:created',
        'WebSocket not initialized, cannot broadcast list:created',
        userId,
        { listId, listName, year, createdAt: new Date().toISOString() }
      );
      logger.debug('Broadcast list:created', {
        userId,
        listId,
        listName,
        year,
      });
    },
    listDeleted(userId, listId) {
      emitToUser(
        'list:deleted',
        'WebSocket not initialized, cannot broadcast list:deleted',
        userId,
        { listId, deletedAt: new Date().toISOString() }
      );
      logger.debug('Broadcast list:deleted', { userId, listId });
    },
    listRenamed(userId, listId, oldName, newName) {
      emitToUser(
        'list:renamed',
        'WebSocket not initialized, cannot broadcast list:renamed',
        userId,
        { listId, oldName, newName, renamedAt: new Date().toISOString() }
      );
      logger.debug('Broadcast list:renamed', {
        userId,
        listId,
        oldName,
        newName,
      });
    },
    listMainChanged(userId, listId, isMain) {
      emitToUser(
        'list:main-changed',
        'WebSocket not initialized, cannot broadcast list:main-changed',
        userId,
        { listId, isMain, changedAt: new Date().toISOString() }
      );
      logger.debug('Broadcast list:main-changed', { userId, listId, isMain });
    },
    listReordered(userId, listId, order, options = {}) {
      emitToUser(
        'list:reordered',
        'WebSocket not initialized, cannot broadcast list:reordered',
        userId,
        { listId, order, reorderedAt: new Date().toISOString() },
        options
      );
      logger.debug('Broadcast list:reordered', { userId, listId });
    },
    albumSummaryUpdated(userId, albumId) {
      const io = getIO();
      if (!io) {
        logger.warn(
          'WebSocket not initialized, cannot broadcast album:summary-updated',
          { userId, albumId }
        );
        return;
      }
      const userRoom = `user:${userId}`;
      const payload = {
        albumId,
        updatedAt: new Date().toISOString(),
      };
      const room = io.sockets.adapter.rooms.get(userRoom);
      const clientCount = room ? room.size : 0;
      io.to(userRoom).emit('album:summary-updated', payload);
      incWebsocketEvent('album:summary-updated');
      logger.info('Broadcast album:summary-updated', {
        userId,
        albumId,
        clientCount,
        userRoom,
      });
    },
    albumAvailabilityUpdated(userId, albumId, availability, availabilityLinks) {
      emitToUser(
        'album:availability-updated',
        'WebSocket not initialized, cannot broadcast album:availability-updated',
        userId,
        { albumId, availability, availabilityLinks }
      );
      logger.debug('Broadcast album:availability-updated', {
        userId,
        albumId,
      });
    },
    albumMetadataUpdated(userId, albumId, patch, metadataVersion) {
      emitToUser(
        'album:metadata-updated',
        'WebSocket not initialized, cannot broadcast album:metadata-updated',
        userId,
        {
          albumId,
          patch,
          ...(metadataVersion != null && {
            metadataVersion: String(metadataVersion),
          }),
        }
      );
      logger.debug('Broadcast album:metadata-updated', { userId, albumId });
    },
    albumTaxonomyUpdated(userId, albumId, taxonomyUpdatedAt, snapshot) {
      emitToUser(
        'album:taxonomy-updated',
        'WebSocket not initialized, cannot broadcast album:taxonomy-updated',
        userId,
        { albumId, taxonomyUpdatedAt, ...(snapshot && { snapshot }) }
      );
      logger.debug('Broadcast album:taxonomy-updated', { userId, albumId });
    },
    forceLogoutAll(payload = {}) {
      const io = getIO();
      if (!io) {
        logger.warn(
          'WebSocket not initialized, cannot broadcast session:invalidated'
        );
        return;
      }

      io.emit('session:invalidated', {
        reason: payload.reason || 'session_reset',
        message:
          payload.message ||
          'Your session was invalidated. Please sign in again.',
        invalidatedAt: new Date().toISOString(),
      });

      logger.info('Broadcast session:invalidated', {
        reason: payload.reason || 'session_reset',
      });
    },
  };
}

/**
 * Create the WebSocket service with dependency injection
 * @param {Object} [deps] - Dependencies
 * @param {Object} [deps.logger] - Logger instance (defaults to utils/logger)
 * @returns The WebSocket service: setup, broadcast, getIO and shutdown. The
 * shape is inferred from the returned object, because module.exports spreads
 * this instance — annotating it as `Object` hides every one of those members
 * from anything that imports them.
 */
function createWebSocketService(deps = {}) {
  const logger = deps.logger || require('./logger');

  let io = null;

  /**
   * Set up Socket.io server with the HTTP server
   * @param {Object} httpServer - Node.js HTTP server instance
   * @param {Object} sessionMiddleware - Express session middleware
   * @returns {Object} Socket.io server instance
   */
  function setup(httpServer, sessionMiddleware, options = {}) {
    const originPolicy = createOriginPolicyFromEnv(process.env);
    const allowOrigin = (request) => {
      const origin = request.headers.origin;
      if (isAllowedOrigin(origin, originPolicy)) return true;
      try {
        const url = new URL(origin);
        return (
          ['http:', 'https:'].includes(url.protocol) &&
          url.host === request.headers.host
        );
      } catch {
        return false;
      }
    };

    io = new Server(httpServer, {
      // CORS alone does not protect WebSocket upgrades.
      allowRequest: (request, callback) => callback(null, allowOrigin(request)),
      cors: (request, callback) => {
        if (!allowOrigin(request))
          return callback(new Error('Not allowed by CORS'));
        callback(null, { origin: true, credentials: true });
      },
      // Connection settings
      pingTimeout: 60000,
      pingInterval: 25000,
    });

    // Share session with Socket.io
    io.engine.use(sessionMiddleware);
    io.use(async (socket, next) => {
      if (!options.authService) return next();
      try {
        const user = await resolveSessionIdentity(
          socket.request.session?.passport?.user,
          options.authService
        );
        if (!user) return next(new Error('Unauthorized'));
        socket.data.userId = user._id;
        next();
      } catch (_error) {
        next(new Error('Unauthorized'));
      }
    });

    // Handle new connections
    io.on('connection', (socket) => {
      const session = socket.request.session;
      const identity = session?.passport?.user;
      const userId =
        socket.data.userId ||
        (typeof identity === 'string' ? identity : identity?.id);

      if (!userId) {
        logger.debug('WebSocket connection rejected: no authenticated user');
        socket.disconnect(true);
        return;
      }

      // Join user-specific room for targeted broadcasts
      const userRoom = `user:${userId}`;
      socket.join(userRoom);
      const authenticationTimer = options.authService
        ? setInterval(async () => {
            try {
              const expires = session?.cookie?.expires;
              if (
                (expires && Date.parse(expires) <= Date.now()) ||
                !(await resolveSessionIdentity(identity, options.authService))
              )
                socket.disconnect(true);
            } catch (_error) {
              socket.disconnect(true);
            }
          }, AUTH_RECHECK_INTERVAL_MS)
        : null;
      authenticationTimer?.unref();

      // Track connection metrics
      incWebsocketConnections();

      logger.info('WebSocket client connected', {
        socketId: socket.id,
        userId,
        userRoom,
      });

      // Handle client subscribing to a specific list
      socket.on('subscribe:list', (listId) => {
        if (typeof listId !== 'string' || listId.length === 0) {
          logger.warn('Client subscribe:list payload missing listId', {
            socketId: socket.id,
            userId,
            listId,
          });
          return;
        }

        const listRoom = `list:${userId}:${listId}`;
        socket.join(listRoom);
        logger.debug('Client subscribed to list', {
          socketId: socket.id,
          listId,
          listRoom,
        });
      });

      // Handle client unsubscribing from a list
      socket.on('unsubscribe:list', (listId) => {
        if (typeof listId !== 'string' || listId.length === 0) {
          logger.warn('Client unsubscribe:list payload missing listId', {
            socketId: socket.id,
            userId,
            listId,
          });
          return;
        }

        const listRoom = `list:${userId}:${listId}`;
        socket.leave(listRoom);
        logger.debug('Client unsubscribed from list', {
          socketId: socket.id,
          listId,
        });
      });

      // Handle disconnection
      socket.on('disconnect', (reason) => {
        if (authenticationTimer) clearInterval(authenticationTimer);
        // Track connection metrics
        decWebsocketConnections();

        logger.info('WebSocket client disconnected', {
          socketId: socket.id,
          userId,
          reason,
        });
      });

      // Handle errors
      socket.on('error', (error) => {
        logger.error('WebSocket error', {
          socketId: socket.id,
          userId,
          error: error.message,
        });
      });
    });

    logger.info('WebSocket server initialized');
    return io;
  }

  const broadcast = createBroadcast(() => io, logger);

  /**
   * Get the Socket.io server instance
   * @returns {Object|null} Socket.io server instance or null if not initialized
   */
  function getIO() {
    return io;
  }

  /**
   * Shutdown the WebSocket server
   */
  function shutdown() {
    if (!io) return Promise.resolve();
    return new Promise((resolve) =>
      io.close(() => {
        io = null;
        logger.info('WebSocket server shut down');
        resolve(undefined);
      })
    );
  }

  return {
    setup,
    broadcast,
    getIO,
    shutdown,
  };
}

// Create default instance
const defaultInstance = createWebSocketService();

module.exports = {
  createBroadcast,
  createWebSocketService,
  ...defaultInstance,
};
