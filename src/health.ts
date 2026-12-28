import { createServer } from 'node:http';

/** Event counters, shown at /metrics. */
export const metrics: Record<string, number> = { lookupFailures: 0, playbackFailures: 0, tracksPlayed: 0 };
export const count = (k: keyof typeof metrics): void => void metrics[k]++;

/** Tiny endpoint for Docker's health check: 200 while connected to Discord, 503 otherwise. /metrics returns the counters. */
export function startHealthServer(isHealthy: () => boolean, port = Number(process.env.HEALTH_PORT ?? 3000)): void {
  createServer((req, res) => {
    if (req.url === '/metrics') {
      res.setHeader('content-type', 'application/json');
      return void res.end(JSON.stringify({ uptime: Math.floor(process.uptime()), ...metrics }));
    }
    res.statusCode = isHealthy() ? 200 : 503;
    res.end(res.statusCode === 200 ? 'ok' : 'not ready');
  })
    .on('error', (e) => console.error('health server:', e.message))
    .listen(port, '127.0.0.1');
}
