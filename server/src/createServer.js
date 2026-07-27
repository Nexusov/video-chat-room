import fileSystem from 'node:fs';
import path from 'node:path';
import httpModule from 'node:http';
import express from 'express';
import { Server as SocketServer } from 'socket.io';
import { createRuntimeConfig } from './config/runtimeConfig.js';
import {
    SERVER_SHUTDOWN_TIMEOUT_MILLISECONDS,
    SOCKET_MAX_HTTP_BUFFER_SIZE_BYTES,
} from './constants/appLimits.js';
import { SocketEvents } from './constants/socketEvents.js';
import { createRoomService } from './services/roomService.js';
import { registerRoomHandlers } from './socket/registerRoomHandlers.js';

const HEALTH_ROUTE = '/health';
const SERVER_NOT_RUNNING_ERROR_CODE = 'ERR_SERVER_NOT_RUNNING';
const SERVER_START_INVALID_STATE_MESSAGE =
    'Server cannot be started after it is running or shutdown has begun.';
const ServerLifecycleState = Object.freeze({
    IDLE: 'idle',
    STARTING: 'starting',
    RUNNING: 'running',
    STOPPING: 'stopping',
    STOPPED: 'stopped',
});

/** Resolves and validates the production client entry point once during startup */
const getProductionIndexFilePath = (runtimeConfig) => {
    if (!runtimeConfig.isProduction) {
        return null;
    }

    const indexFilePath = path.join(runtimeConfig.clientDistPath, 'index.html');

    try {
        const clientDirectoryStats = fileSystem.statSync(runtimeConfig.clientDistPath);
        const indexFileStats = fileSystem.statSync(indexFilePath);
        const hasValidBuildFiles =
            clientDirectoryStats.isDirectory() && indexFileStats.isFile();

        if (!hasValidBuildFiles) {
            throw new Error('Invalid production client build structure');
        }

        fileSystem.accessSync(indexFilePath, fileSystem.constants.R_OK);
    } catch {
        throw new Error(
            `Production client build was not found at ${runtimeConfig.clientDistPath}. Run npm run build first.`,
        );
    }

    return indexFilePath;
};

/** Creates Socket.io options for development and same-origin production */
const createSocketOptions = (runtimeConfig) => {
    if (runtimeConfig.isProduction) {
        return {};
    }

    return {
        cors: {
            origin: runtimeConfig.developmentClientOrigin,
            methods: ['GET', 'POST'],
        },
    };
};

/** Registers production static serving and direct SPA route fallback */
const registerProductionRoutes = ({ expressApplication, runtimeConfig, indexFilePath }) => {
    if (!runtimeConfig.isProduction) {
        return;
    }

    expressApplication.use(express.static(runtimeConfig.clientDistPath));
    expressApplication.use((request, response, next) => {
        const acceptsHtml = request.accepts('html');

        if (!acceptsHtml) {
            next();

            return;
        }

        response.sendFile(indexFilePath, (error) => {
            if (error) {
                next(error);
            }
        });
    });
};

/** Creates an Express, HTTP and Socket.io server without binding a port */
export const createServer = ({
    runtimeConfig = createRuntimeConfig(),
    roomService = createRoomService(),
    logger = console,
    shutdownTimeoutMilliseconds = SERVER_SHUTDOWN_TIMEOUT_MILLISECONDS,
} = {}) => {
    const indexFilePath = getProductionIndexFilePath(runtimeConfig);
    const expressApplication = express();
    const httpServer = httpModule.createServer(expressApplication);
    const socketServer = new SocketServer(httpServer, {
        ...createSocketOptions(runtimeConfig),
        maxHttpBufferSize: SOCKET_MAX_HTTP_BUFFER_SIZE_BYTES,
    });
    let serverLifecycleState = ServerLifecycleState.IDLE;
    let startPromise = null;
    let stopPromise = null;

    expressApplication.disable('x-powered-by');
    expressApplication.get(HEALTH_ROUTE, (request, response) => {
        response.status(200).json({ status: 'ok' });
    });
    registerProductionRoutes({ expressApplication, runtimeConfig, indexFilePath });
    expressApplication.use((request, response) => {
        response.status(404).json({ error: 'Ресурс не найден' });
    });
    expressApplication.use((error, request, response, next) => {
        logger.error('Ошибка HTTP-сервера', {
            message: error instanceof Error ? error.message : 'Неизвестная ошибка',
        });

        if (response.headersSent) {
            next(error);

            return;
        }

        response.status(500).json({ error: 'Внутренняя ошибка сервера' });
    });

    socketServer.on(SocketEvents.CONNECTION, (socket) => {
        registerRoomHandlers({ socketServer, socket, roomService, logger });
    });

    /** Starts the server on the requested interface */
    const start = ({ port = runtimeConfig.port, host = '0.0.0.0' } = {}) => {
        if (serverLifecycleState === ServerLifecycleState.STARTING) {
            return startPromise;
        }

        if (serverLifecycleState !== ServerLifecycleState.IDLE) {
            return Promise.reject(new Error(SERVER_START_INVALID_STATE_MESSAGE));
        }

        serverLifecycleState = ServerLifecycleState.STARTING;
        let resolveStart;
        let rejectStart;
        startPromise = new Promise((resolve, reject) => {
            resolveStart = resolve;
            rejectStart = reject;
        });
        const currentStartPromise = startPromise;

        /** Restores an idle lifecycle after a failed listen attempt */
        const handleStartError = (error) => {
            httpServer.off('error', handleStartError);

            if (serverLifecycleState === ServerLifecycleState.STARTING) {
                serverLifecycleState = ServerLifecycleState.IDLE;
            }

            startPromise = null;
            rejectStart(error);
        };

        httpServer.once('error', handleStartError);

        try {
            httpServer.listen(port, host, () => {
                httpServer.off('error', handleStartError);
                const shutdownStarted = [
                    ServerLifecycleState.STOPPING,
                    ServerLifecycleState.STOPPED,
                ].includes(serverLifecycleState);

                if (serverLifecycleState === ServerLifecycleState.STARTING) {
                    serverLifecycleState = ServerLifecycleState.RUNNING;
                }

                if (shutdownStarted) {
                    httpServer.closeAllConnections();
                    httpServer.close();
                }

                resolveStart(httpServer.address());
            });
        } catch (error) {
            handleStartError(error);
        }

        return currentStartPromise;
    };

    /** Stops the HTTP listener while tolerating a server that was never started */
    const closeHttpServer = () => {
        if (!httpServer.listening) {
            return Promise.resolve();
        }

        return new Promise((resolve, reject) => {
            httpServer.close((error) => {
                if (!error || error.code === SERVER_NOT_RUNNING_ERROR_CODE) {
                    resolve();

                    return;
                }

                reject(error);
            });
            httpServer.closeIdleConnections();
        });
    };

    /** Forces remaining Socket.io and HTTP connections to close after the deadline */
    const forceCloseConnections = () => {
        socketServer.disconnectSockets(true);
        socketServer.engine.close();
        httpServer.closeAllConnections();
    };

    /** Performs one bounded graceful shutdown attempt */
    const stopServer = async ({ pendingStartPromise = null } = {}) => {
        let shutdownTimeoutId;
        const startSettlementPromise = pendingStartPromise
            ? pendingStartPromise.catch(() => null)
            : Promise.resolve();
        const gracefulShutdownPromise = startSettlementPromise.then(() =>
            Promise.all([socketServer.close(), closeHttpServer()]),
        );
        const forcedShutdownPromise = new Promise((resolve) => {
            shutdownTimeoutId = setTimeout(() => {
                forceCloseConnections();
                resolve();
            }, shutdownTimeoutMilliseconds);
        });

        try {
            await Promise.race([gracefulShutdownPromise, forcedShutdownPromise]);
        } finally {
            clearTimeout(shutdownTimeoutId);
        }
    };

    /** Returns the same shutdown promise for concurrent and repeated calls */
    const stop = () => {
        if (!stopPromise) {
            const pendingStartPromise =
                serverLifecycleState === ServerLifecycleState.STARTING
                    ? startPromise
                    : null;
            serverLifecycleState = ServerLifecycleState.STOPPING;
            stopPromise = (async () => {
                try {
                    await stopServer({ pendingStartPromise });
                } finally {
                    serverLifecycleState = ServerLifecycleState.STOPPED;
                }
            })();
        }

        return stopPromise;
    };

    return {
        app: expressApplication,
        httpServer,
        socketServer,
        roomService,
        runtimeConfig,
        start,
        stop,
    };
};
