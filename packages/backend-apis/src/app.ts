import cors, { type CorsOptions } from 'cors';
import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import { authenticate, walletContext, type AuthVerifierInterface } from './auth';
import { config } from './config/environment';
import { swaggerSpec } from './config/swagger';
import { NotFoundError } from './http/errors';
import { docsAuth } from './middleware/docs-auth';
import { errorHandler } from './middleware/error-handler';
import { API_LIMIT, limitPerMinute } from './middleware/rate-limit';
import { requestLog } from './middleware/request-log';
import routes from './routes';

// Helper to bypass TypeScript's transpilation of dynamic import() to require()
// This ensures we can load ESM-only modules in a CommonJS environment
// eslint-disable-next-line @typescript-eslint/no-implied-eval -- a fixed text, no input reaches it
const loadScalar = new Function("return import('@scalar/express-api-reference')") as () => Promise<{
  apiReference: (options: object) => RequestHandler;
}>;

const securityHeaders = helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // Essential for loading assets like Redoc/Scalar from CDNs
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'script-src': ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'cdn.jsdelivr.net', 'https://cdn.redoc.ly', 'https://unpkg.com'],
      'style-src': ["'self'", "'unsafe-inline'", 'fonts.googleapis.com', 'cdn.jsdelivr.net', 'https://cdn.redoc.ly'],
      'img-src': ["'self'", 'data:', 'https://cdn.redoc.ly', 'https://scalar.com', 'https://avatars.githubusercontent.com'],
      'font-src': ["'self'", 'fonts.gstatic.com', 'https://cdn.redoc.ly', 'data:'],
      'connect-src': ["'self'", 'https://cdn.redoc.ly', 'https://unpkg.com'],
      'worker-src': ["'self'", 'blob:'],
    },
  },
});

// CORS is restricted to an explicit allowlist. Requests with no Origin
// (server-to-server, curl, Pub/Sub) always pass; browser requests from
// unlisted origins receive no allow-origin header. An empty allowlist denies
// cross-origin in production but allows all in development for convenience.
const corsOptions: CorsOptions = {
  credentials: true,
  exposedHeaders: ['X-Request-Id', 'Retry-After'],
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (config.cors.allowedOrigins.includes(origin)) return callback(null, true);
    if (config.cors.allowedOrigins.length === 0 && !config.isProduction) {
      return callback(null, true);
    }
    return callback(null, false);
  },
};

// cors() answers (204) preflights from allowed origins, but for a disallowed
// origin it calls next() instead of terminating — which would let the OPTIONS
// fall through to the routes. Answer any remaining preflight here with a clean
// 204 (no allow-origin header, so the browser still blocks the actual request).
const endPreflight: RequestHandler = (req, res, next) => {
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
};

const playground: RequestHandler = (req, res, next) => {
  const show = async () => {
    const { apiReference } = await loadScalar();
    return apiReference({
      spec: { content: swaggerSpec },
      theme: 'deepSpace',
      showSidebar: true,
      customCss: `
        :root {
          --scalar-font-header: 'Outfit', sans-serif;
          --scalar-font-body: 'Outfit', sans-serif;
          --scalar-font-code: 'Fira Code', monospace;
          --scalar-primary: #6B46C1;
        }
      `,
    })(req, res, next);
  };
  show().catch(next);
};

/** The API without its connections, so a test can run it with a verifier of its own. */
export function createApp({ verifier }: { verifier: AuthVerifierInterface }): Express {
  const app = express();
  app.set('trust proxy', config.trustProxyHops);

  app.use(requestLog);
  app.use(securityHeaders);
  app.use(cors(corsOptions));
  app.use(endPreflight);

  // The caller is known before anything is counted or read: limits are per user, and
  // the body of a rejected request is never parsed. Each route declares who may call it.
  app.use('/api', authenticate(verifier));
  // The Gmail webhook has a higher limit of its own.
  app.use(limitPerMinute(API_LIMIT, (req) => req.path === '/api/gmail/webhook'));
  app.use(express.json({ limit: config.maxJsonBytes }));
  app.use('/api', (req, res, next) => void walletContext(req, res, next), routes);

  app.get('/docs/openapi.json', docsAuth, (_req, res) => {
    res.json(swaggerSpec);
  });
  app.use('/docs/playground', docsAuth, playground);

  app.use((_req, _res, next) => next(new NotFoundError('Endpoint')));
  app.use(errorHandler);
  return app;
}
