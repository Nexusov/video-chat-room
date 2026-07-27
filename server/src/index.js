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
    console.info(`Получен ${signal}. Сервер завершает работу.`);

    try {
        await server.stop();
    } catch (error) {
        console.error('Не удалось корректно остановить сервер', {
            message: error instanceof Error ? error.message : 'Неизвестная ошибка',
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
        console.info(`Сервер запущен на порту ${listeningPort}`);
    } catch (error) {
        console.error('Не удалось запустить сервер', {
            message: error instanceof Error ? error.message : 'Неизвестная ошибка',
        });
        process.exitCode = EXIT_FAILURE_CODE;
    }
};

process.once('SIGINT', () => {
    void shutdown('SIGINT');
});
process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
});

await startApplication();

