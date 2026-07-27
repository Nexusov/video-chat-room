import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLIENT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(CLIENT_DIRECTORY, '..');
const DEFAULT_SERVER_PORT = '3001';

/** Vite and Vitest configuration for the browser application */
export default defineConfig(({ mode }) => {
    const rootEnvironment = loadEnv(mode, WORKSPACE_ROOT, '');
    const serverPort = rootEnvironment.PORT || DEFAULT_SERVER_PORT;
    const serverUrl = `http://localhost:${serverPort}`;

    return {
        envDir: WORKSPACE_ROOT,
        plugins: [react()],
        build: {
            target: ['chrome100', 'firefox100', 'edge100'],
            cssTarget: ['chrome100', 'firefox100', 'edge100'],
        },
        css: {
            preprocessorOptions: {
                scss: {
                    loadPaths: ['./src/shared/styles'],
                    additionalData: `
          @use "variables" as *;
          @use "mixins" as *;
        `,
                },
            },
        },
        server: {
            port: 5173,
            proxy: {
                '/health': serverUrl,
                '/socket.io': {
                    target: serverUrl,
                    ws: true,
                },
            },
        },
        test: {
            environment: 'jsdom',
            setupFiles: './src/test/setup.js',
            css: true,
        },
    };
});

