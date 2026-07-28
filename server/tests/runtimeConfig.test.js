import { describe, expect, it } from 'vitest';

import { createRuntimeConfig } from '../src/config/runtimeConfig.js';

describe('createRuntimeConfig', () => {
    it('reads the Render port and Vercel client origin from the environment', () => {
        const runtimeConfig = createRuntimeConfig({
            environment: {
                NODE_ENV: 'production',
                PORT: '10000',
                CLIENT_ORIGIN: 'https://frontend.example.com',
            },
        });

        expect(runtimeConfig).toMatchObject({
            port: 10_000,
            nodeEnvironment: 'production',
            isProduction: true,
            clientOrigin: 'https://frontend.example.com',
        });
    });

    it('keeps the local Vite origin when CLIENT_ORIGIN is absent', () => {
        const runtimeConfig = createRuntimeConfig({ environment: {} });

        expect(runtimeConfig.clientOrigin).toBe('http://localhost:5173');
    });
});
