import fileSystem from 'node:fs';
import path from 'node:path';
import httpModule from 'node:http';
import express from 'express';
import { Server as SocketServer } from 'socket.io';
import { createRuntimeConfig } from './config/runtimeConfig.js';
import { SocketEvents } from './constants/socketEvents.js';
import { createRoomService } from './services/roomService.js';
import { registerRoomHandlers } from './socket/registerRoomHandlers.js';

const HEALTH_ROUTE = '/health';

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
const registerProductionRoutes = ({ expressApplication, runtimeConfig }) => {
    if (!runtimeConfig.isProduction) {
        return;
    }

    const indexFilePath = path.join(runtimeConfig.clientDistPath, 'index.html');
    expressApplication.use(express.static(runtimeConfig.clientDistPath));
    expressApplication.use((request, response, next) => {
        const acceptsHtml = request.accepts('html');

        if (!acceptsHtml || !fileSystem.existsSync(indexFilePath)) {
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
} = {}) => {
    const expressApplication = express();
    const httpServer = httpModule.createServer(expressApplication);
    const socketServer = new SocketServer(httpServer, createSocketOptions(runtimeConfig));

    expressApplication.disable('x-powered-by');
    expressApplication.get(HEALTH_ROUTE, (request, response) => {
        response.status(200).json({ status: 'ok' });
    });
    registerProductionRoutes({ expressApplication, runtimeConfig });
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
        return new Promise((resolve, reject) => {
            httpServer.once('error', reject);
            httpServer.listen(port, host, () => {
                httpServer.off('error', reject);
                resolve(httpServer.address());
            });
        });
    };

    /** Stops Socket.io and the underlying HTTP server */
    const stop = () => {
        return new Promise((resolve, reject) => {
            socketServer.close(() => {
                if (!httpServer.listening) {
                    resolve();

                    return;
                }

                httpServer.close((error) => {
                    if (error) {
                        reject(error);

                        return;
                    }

                    resolve();
                });
            });
        });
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

