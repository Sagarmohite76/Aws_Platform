import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleVercelRequest } from '../src/vercelHandler.js';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleVercelRequest(req, res);
}
