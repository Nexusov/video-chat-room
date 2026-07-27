import fileSystem from 'node:fs/promises';
import operatingSystem from 'node:os';
import path from 'node:path';
import { io as createSocketClient } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { SERVER_SHUTDOWN_TIMEOUT_MILLISECONDS } from '../src/constants/appLimits.js';
import { createServer } from '../src/createServer.js';

const TEST_HOST = '127.0.0.1';
const RANDOM_PORT = 0;
const CLIENT_CONNECT_EVENT = 'connect';
const CLIENT_DISCONNECT_EVENT = 'disconnect';

/** Creates complete runtime configuration for an HTTP server test */
const createTestRuntimeConfig = ({ isProduction, clientDistPath }) => ({
    port: 3_001,
    nodeEnvironment: isProduction ? 'production' : 'development',
    isProduction,
    clientDistPath,
    developmentClientOrigin: 'http://localhost:5173',
});

describe('HTTP server', () => {
    let temporaryClientDirectory = null;

    afterEach(async () => {
        if (!temporaryClientDirectory) {
            return;
        }

        await fileSystem.rm(temporaryClientDirectory, {
            recursive: true,
            force: true,
        });
        temporaryClientDirectory = null;
    });

    it('returns a health response without exposing framework headers', async () => {
        const server = createServer();
        const response = await request(server.app).get('/health').expect(200);

        expect(response.body).toEqual({ status: 'ok' });
        expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it('returns a safe not-found response in development', async () => {
        const server = createServer();
        const response = await request(server.app).get('/missing').expect(404);

        expect(response.body).toEqual({ error: 'Ресурс не найден' });
    });

    it('serves the production application for a direct room URL', async () => {
        temporaryClientDirectory = await fileSystem.mkdtemp(
            path.join(operatingSystem.tmpdir(), 'video-chat-client-'),
        );
        const indexMarkup = '<!doctype html><html><body>Video Chat Room</body></html>';
        await fileSystem.writeFile(
            path.join(temporaryClientDirectory, 'index.html'),
            indexMarkup,
            'utf8',
        );
        const server = createServer({
            runtimeConfig: createTestRuntimeConfig({
                isProduction: true,
                clientDistPath: temporaryClientDirectory,
            }),
        });
        const response = await request(server.app).get('/room/direct-room').expect(200);

        expect(response.text).toBe(indexMarkup);
        expect(response.type).toBe('text/html');
    });

    it('fails fast when the production client directory is missing', async () => {
        temporaryClientDirectory = await fileSystem.mkdtemp(
            path.join(operatingSystem.tmpdir(), 'video-chat-client-parent-'),
        );
        const missingClientDirectory = path.join(temporaryClientDirectory, 'missing-dist');

        expect(() =>
            createServer({
                runtimeConfig: createTestRuntimeConfig({
                    isProduction: true,
                    clientDistPath: missingClientDirectory,
                }),
            }),
        ).toThrow(
            `Production client build was not found at ${missingClientDirectory}. Run npm run build first.`,
        );
    });

    it('fails fast when the production client directory has no index file', async () => {
        temporaryClientDirectory = await fileSystem.mkdtemp(
            path.join(operatingSystem.tmpdir(), 'video-chat-client-empty-'),
        );

        expect(() =>
            createServer({
                runtimeConfig: createTestRuntimeConfig({
                    isProduction: true,
                    clientDistPath: temporaryClientDirectory,
                }),
            }),
        ).toThrow(
            `Production client build was not found at ${temporaryClientDirectory}. Run npm run build first.`,
        );
    });

    it('does not require a client build in development', async () => {
        temporaryClientDirectory = await fileSystem.mkdtemp(
            path.join(operatingSystem.tmpdir(), 'video-chat-development-'),
        );
        const missingClientDirectory = path.join(temporaryClientDirectory, 'missing-dist');
        const server = createServer({
            runtimeConfig: createTestRuntimeConfig({
                isProduction: false,
                clientDistPath: missingClientDirectory,
            }),
        });

        await request(server.app).get('/health').expect(200);
    });
});

describe('server shutdown', () => {
    let runningServer = null;
    let connectedSocket = null;

    /** Starts a real HTTP server on an available local port */
    const startServer = async () => {
        runningServer = createServer();
        const address = await runningServer.start({
            port: RANDOM_PORT,
            host: TEST_HOST,
        });

        return `http://${TEST_HOST}:${address.port}`;
    };

    /** Waits for one Socket.io client event */
    const waitForSocketEvent = ({ socket, eventName }) =>
        new Promise((resolve) => {
            socket.once(eventName, resolve);
        });

    afterEach(async () => {
        connectedSocket?.disconnect();
        await runningServer?.stop();
        runningServer = null;
        connectedSocket = null;
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('stops safely before the HTTP server has started', async () => {
        runningServer = createServer();

        await expect(runningServer.stop()).resolves.toBeUndefined();
        await expect(runningServer.start({ port: RANDOM_PORT, host: TEST_HOST })).rejects.toThrow(
            'Server cannot be started after it is running or shutdown has begun.',
        );
    });

    it('returns one promise for concurrent start and rejects repeated start', async () => {
        runningServer = createServer();

        const firstStartPromise = runningServer.start({
            port: RANDOM_PORT,
            host: TEST_HOST,
        });
        const concurrentStartPromise = runningServer.start({
            port: RANDOM_PORT,
            host: TEST_HOST,
        });

        expect(concurrentStartPromise).toBe(firstStartPromise);
        await firstStartPromise;
        await expect(runningServer.start({ port: RANDOM_PORT, host: TEST_HOST })).rejects.toThrow(
            'Server cannot be started after it is running or shutdown has begun.',
        );
    });

    it('stops safely after a failed start attempt', async () => {
        runningServer = createServer();

        await expect(runningServer.start({ port: -1, host: TEST_HOST })).rejects.toThrow();
        await expect(runningServer.stop()).resolves.toBeUndefined();
    });

    it('stops a listening server without connected clients', async () => {
        await startServer();

        await expect(runningServer.stop()).resolves.toBeUndefined();
        expect(runningServer.httpServer.listening).toBe(false);
    });

    it('disconnects an active Socket.io client during shutdown', async () => {
        const serverUrl = await startServer();
        connectedSocket = createSocketClient(serverUrl, {
            transports: ['websocket'],
            forceNew: true,
            reconnection: false,
        });
        await waitForSocketEvent({
            socket: connectedSocket,
            eventName: CLIENT_CONNECT_EVENT,
        });
        const disconnectPromise = waitForSocketEvent({
            socket: connectedSocket,
            eventName: CLIENT_DISCONNECT_EVENT,
        });

        await runningServer.stop();
        await disconnectPromise;

        expect(connectedSocket.connected).toBe(false);
    });

    it('returns one promise for concurrent and repeated stop calls', async () => {
        await startServer();

        const firstStopPromise = runningServer.stop();
        const concurrentStopPromise = runningServer.stop();

        expect(concurrentStopPromise).toBe(firstStopPromise);
        await firstStopPromise;
        expect(runningServer.stop()).toBe(firstStopPromise);
    });

    it('does not accept HTTP connections after shutdown', async () => {
        const serverUrl = await startServer();
        await runningServer.stop();

        await expect(fetch(`${serverUrl}/health`)).rejects.toThrow();
    });

    it('forces remaining connections closed after the shutdown timeout', async () => {
        vi.useFakeTimers();
        runningServer = createServer();
        const closeAllConnectionsSpy = vi.spyOn(runningServer.httpServer, 'closeAllConnections');
        vi.spyOn(runningServer.socketServer, 'close').mockReturnValue(new Promise(() => {}));

        const stopPromise = runningServer.stop();
        await vi.advanceTimersByTimeAsync(SERVER_SHUTDOWN_TIMEOUT_MILLISECONDS);
        await stopPromise;

        expect(closeAllConnectionsSpy).toHaveBeenCalledOnce();
    });

    it('bounds shutdown while a start attempt is still pending', async () => {
        vi.useFakeTimers();
        runningServer = createServer();
        vi.spyOn(runningServer.httpServer, 'listen').mockImplementation(
            () => runningServer.httpServer,
        );
        const closeAllConnectionsSpy = vi.spyOn(runningServer.httpServer, 'closeAllConnections');
        runningServer.start({ port: RANDOM_PORT, host: TEST_HOST });

        const stopPromise = runningServer.stop();
        await vi.advanceTimersByTimeAsync(SERVER_SHUTDOWN_TIMEOUT_MILLISECONDS);
        await stopPromise;

        expect(closeAllConnectionsSpy).toHaveBeenCalledOnce();
    });
});

