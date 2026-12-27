import { Router } from 'express';
import { route } from '../http/route';
import { getTemporalClient } from '../config/temporal-client';

const router = Router();

/**
 * @openapi
 * /health:
 *   get:
 *     summary: Basic health check
 *     description: Returns the status of the API server.
 *     tags: [System]
 *     responses:
 *       200:
 *         description: Server is online.
 */
route(router, 'get', '/health', { access: 'public' }, (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'mywallet-api'
  });
});

/**
 * @openapi
 * /health/deep:
 *   get:
 *     summary: Deep health check
 *     description: Checks connections to external services like Temporal.
 *     tags: [System]
 *     responses:
 *       200:
 *         description: All services healthy.
 *       503:
 *         description: One or more services are down.
 */
route(router, 'get', '/health/deep', { access: 'public' }, async (_req, res) => {
  const allHealthy = await getTemporalClient().then(() => true, () => false);
  const checks = { api: 'ok', temporal: allHealthy ? 'connected' : 'disconnected' };

  res.status(allHealthy ? 200 : 503).json({
    status: allHealthy ? 'ok' : 'degraded',
    checks,
    timestamp: new Date().toISOString()
  });
});

export default router;
