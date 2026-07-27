import { createServer } from './createServer.js';

const EXIT_FAILURE_CODE = 1;
const server = createServer();
let shutdownStarted = false;

/** Stops the HTTP and Socket.io servers exactly once */
const shutdown = async (signal) => {
    if (shutdownStarted) {
        return;
    }

    shutdownStarted = true;
    console.info(`Received ${signal}. Server is shutting down.`);

    try {
        await server.stop();
    } catch (error) {
        console.error('Failed to stop server gracefully', {
            message: error instanceof Error ? error.message : 'Unknown error',
        });
        process.exitCode = EXIT_FAILURE_CODE;
    }
};

/** Starts the application server and installs graceful-shutdown handlers */
const startApplication = async () => {
    try {
        const address = await server.start();
        const listeningPort =
            typeof address === 'object' && address ? address.port : server.runtimeConfig.port;
        console.info(`Server started on port ${listeningPort}`);
    } catch (error) {
        console.error('Failed to start server', {
            message: error instanceof Error ? error.message : 'Unknown error',
        });
        process.exitCode = EXIT_FAILURE_CODE;
    }
};

process.once('SIGINT', () => {
    shutdown('SIGINT');
});
process.once('SIGTERM', () => {
    shutdown('SIGTERM');
});

await startApplication();

