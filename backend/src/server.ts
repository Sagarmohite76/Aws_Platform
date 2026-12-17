import { buildApp } from './createApp.js';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? '0.0.0.0';

const app = await buildApp();

await app.listen({ port: PORT, host: HOST });

export default app;
