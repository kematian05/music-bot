import { createServer } from 'node:http';

/** Tiny endpoint for Docker's health check: 200 while connected to Discord, 503 otherwise. */
export function startHealthServer(isHealthy: () => boolean, port = Number(process.env.HEALTH_PORT ?? 3000)): void {
  createServer((_, res) => {
    res.statusCode = isHealthy() ? 200 : 503;
    res.end(res.statusCode === 200 ? 'ok' : 'not ready');
  })
    .on('error', (e) => console.error('health server:', e.message))
    .listen(port, '127.0.0.1');
}
