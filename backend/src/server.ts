import Fastify from 'fastify';
import { configureApp } from './createApp.js';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? '0.0.0.0';

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
  },
});

await configureApp(app);

if (!process.env.VERCEL) {
  await app.listen({ port: PORT, host: HOST });
}

export default app;
