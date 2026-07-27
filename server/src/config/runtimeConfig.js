import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = 3_001;
const DEFAULT_DEVELOPMENT_CLIENT_ORIGIN = 'http://localhost:5173';
const SERVER_SOURCE_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLIENT_DIST_PATH = path.resolve(SERVER_SOURCE_DIRECTORY, '../../../client/dist');

/** Parses the server port and rejects invalid runtime configuration */
const parsePort = (portValue) => {
    const parsedPort = Number(portValue ?? DEFAULT_PORT);
    const isValidPort = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65_535;

    if (!isValidPort) {
        throw new Error('PORT должен быть целым числом от 0 до 65535');
    }

    return parsedPort;
};

/** Creates normalized runtime configuration from environment variables */
export const createRuntimeConfig = ({ environment = process.env } = {}) => {
    const nodeEnvironment = environment.NODE_ENV ?? 'development';

    return {
        port: parsePort(environment.PORT),
        nodeEnvironment,
        isProduction: nodeEnvironment === 'production',
        clientDistPath: environment.CLIENT_DIST_PATH
            ? path.resolve(environment.CLIENT_DIST_PATH)
            : DEFAULT_CLIENT_DIST_PATH,
        developmentClientOrigin: environment.CLIENT_ORIGIN ?? DEFAULT_DEVELOPMENT_CLIENT_ORIGIN,
    };
};

