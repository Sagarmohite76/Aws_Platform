import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildApp } from './app.js';

let appPromise: ReturnType<typeof buildApp> | null = null;

export async function handleVercelRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (!appPromise) {
    appPromise = buildApp({ logger: false }).then(async (app) => {
      await app.ready();
      return app;
    });
  }
  const app = await appPromise;
  app.server.emit('request', req, res);
}
