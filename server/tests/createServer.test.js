import fileSystem from 'node:fs/promises';
import operatingSystem from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createServer } from '../src/createServer.js';

describe('HTTP server', () => {
  let temporaryClientDirectory = null;

  afterEach(async () => {
    if (!temporaryClientDirectory) {
      return;
    }

    await fileSystem.rm(temporaryClientDirectory, { recursive: true, force: true });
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
      runtimeConfig: {
        port: 3_001,
        nodeEnvironment: 'production',
        isProduction: true,
        clientDistPath: temporaryClientDirectory,
        developmentClientOrigin: 'http://localhost:5173',
      },
    });
    const response = await request(server.app).get('/room/direct-room').expect(200);

    expect(response.text).toBe(indexMarkup);
    expect(response.type).toBe('text/html');
  });
});
