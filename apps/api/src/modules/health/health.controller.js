import { getDatabaseState } from '../../config/database.js';
import packageJson from '../../../package.json' with { type: 'json' };

/**
 * Health check. Returns 200 when every dependency is healthy, 503 otherwise,
 * so load balancers and uptime monitors can act on the status code alone.
 */
export function getHealth(_req, res) {
  const database = getDatabaseState();
  const healthy = database === 'connected';
  res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? 'ok' : 'degraded',
      version: packageJson.version,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      services: { database },
    },
  });
}
