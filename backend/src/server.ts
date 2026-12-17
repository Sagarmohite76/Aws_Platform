import { buildApp } from './app.js';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? '0.0.0.0';

buildApp()
  .then(async (app) => {
    await app.listen({ port: PORT, host: HOST });
    app.log.info(`Backend running at http://localhost:${PORT}`);
  })
  .catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
