import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import compression from 'compression';
import hpp from 'hpp';
import pinoHttp from 'pino-http';
import session from 'express-session';
import MongoStore from 'connect-mongo';

import { config } from './utils/configLoader.js';
import { logger } from './utils/logger.js';

import { notFoundHandler } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { apiKeyAuth } from './middlewares/apiKeyAuth.js';
import { mcpAuth } from './middlewares/mcpAuth.js';
import { checkOriginAllowed } from './middlewares/checkOriginAllowed.js';
import { adminAuth } from './middlewares/adminAuth.js';
import { playerAuth } from './middlewares/playerAuth.js';
import { adminCookieName, adminCookieOptions } from './utils/adminSession.js';

import healthRouter from './routes/health/health.route.js';
import homeRouter from './routes/home/home.route.js';
import dashboardRouter from './routes/dashboard/dashboard.route.js';
import totpRouter from './routes/totp/totp.route.js';
import passkeyRouter from './routes/passkey/passkey.route.js';
import visitRouter from './routes/visit/visit.route.js';
import analyticsRouter from './routes/analytics/analytics.route.js';
import rankRouter from './routes/rank/rank.route.js';
import adminRankRouter from './routes/rank/admin-rank.route.js';

import {
  viewAtlasMaps,
  deleteAtlasMap,
} from './routes/luxatlasmap/dashboard-luxatlasmap.controller.js';
import luxAtlasMapRouter from './routes/luxatlasmap/luxatlasmap.route.js';
import luxAtlasMapMcpRouter from './routes/mcp/luxatlasmap-mcp.route.js';

import cloudSaveAuthRouter from './routes/cloud-save/auth.route.js';
import cloudSaveRouter from './routes/cloud-save/saves.route.js';
import adminSavesRouter from './routes/cloud-save/admin-saves.route.js';
import dashboardSavesRouter from './routes/cloud-save/dashboard-saves.route.js';

import featureInterruptorRouter from './routes/feature-interruptor/feature-interruptor.route.js';
import adminFeatureInterruptorRouter from './routes/feature-interruptor/admin-feature-interruptor.route.js';
import dashboardFeatureInterruptorRouter from './routes/feature-interruptor/dashboard-feature-interruptor.route.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.locals.env = config.env;

app.use(express.static(path.join(__dirname, 'public')));
app.set('view engine', 'ejs');
app.set('views', [
  path.join(__dirname, 'routes/home'),
  path.join(__dirname, 'routes/dashboard'),
  path.join(__dirname, 'routes/totp'),
  path.join(__dirname, 'routes/passkey'),
  path.join(__dirname, 'routes/cloud-save'),
  path.join(__dirname, 'routes/feature-interruptor'),
]);

/**
 * Logging (must be first so we see all requests, even ones that 4xx/5xx early)
 */ /*
app.use(
  pinoHttp({
    logger,
    customSuccessMessage: function (req, res) {
      return `${req.method} ${req.url} -> ${res.statusCode}`;
    },
    customErrorMessage: function (req, res, err) {
      return `request errored: ${req.method} ${req.url} -> ${res.statusCode} (${err.message})`;
    },
    serializers: {
      req: (req) => ({
        method: req.method + " " + req.url,
        headers:{
          "user-agent": req.headers['user-agent'],
          "x-real-ip": req.headers['x-real-ip']
        }
      }),
      res: (res) => ({
        statusCode: res.statusCode,
      }),
    },
  })
);*/

/**
 * Security headers
 */
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"], // inline <script> blocks used by dashboard templates
        styleSrc: ["'self'", "'unsafe-inline'"], // inline styles used by dashboard templates
        imgSrc: ["'self'", 'data:'], // data: required for TOTP QR code rendering
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
  }),
);

/**
 * CORS policy
 *
 * Only allow known origins. In prod, this should be your frontend domain(s).
 */
app.use(
  cors({
    origin: function (origin, callback) {
      // allow non-browser tools like curl / Postman (no origin header)
      if (!origin) return callback(null, true);

      if (
        config.corsAllowedOrigins.includes(origin) ||
        config.corsAllowedOrigins.includes('*')
      ) {
        return callback(null, true);
      }

      // Don't set CORS headers for unlisted origins.
      // The browser will block cross-origin JS reads (no Access-Control-Allow-Origin),
      // but same-origin and form submissions still work normally.
      return callback(null, false);
    },
    credentials: true,
  }),
);

/**
 * Rate limiting
 *
 * Helps against brute force and basic abuse.
 */
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

/**
 * Gzip/deflate responses
 */
app.use(compression());

/**
 * Cloud Save player routes — mounted BEFORE the global 10 kb body parser
 * so save payloads up to 256 KB are accepted.
 *
 * Auth routes keep the standard 10 kb limit.
 * Save routes get a 256 kb limit for game payloads.
 * Both require an API key + allowed origin; save routes also require a JWT.
 */
app.use(
  '/v1/auth',
  express.json({ limit: '10kb' }),
  apiKeyAuth,
  checkOriginAllowed,
  cloudSaveAuthRouter,
);
app.use(
  '/v1/games',
  express.json({ limit: '256kb' }),
  apiKeyAuth,
  checkOriginAllowed,
  playerAuth,
  cloudSaveRouter,
);

/**
 * Lux Atlas Map — story maps can be large, so this route gets a 10 MB parser.
 * Mounted BEFORE the global 10 kb parser. The API key is checked first so
 * unauthenticated callers never get their body parsed.
 */
app.use(
  '/luxatlasmap',
  apiKeyAuth,
  checkOriginAllowed,
  express.json({ limit: '10mb' }),
  luxAtlasMapRouter,
);

/**
 * Lux Atlas Map MCP server — exposes list/get/create/update as MCP tools
 * for AI agents (Claude, Codex, ...).
 *
 * Auth is a dedicated bearer token (MCP_API_KEYS/mcpAuth), separate from the
 * REST API's x-api-key, so agent credentials can be rotated independently.
 * Checked before the body is parsed, same reasoning as the REST route above.
 */
app.use(
  '/mcp/luxatlasmap',
  mcpAuth,
  checkOriginAllowed,
  express.json({ limit: '10mb' }),
  luxAtlasMapMcpRouter,
);

/**
 * Body parsers
 *
 * Limit body size to reduce DoS risk.
 * (Cloud save routes above have their own larger parser.)
 */
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

/**
 * Prevent HTTP Parameter Pollution
 *
 * Must run after the body parsers above so it can actually dedupe polluted
 * `req.body`/`req.query` values (e.g. urlencoded form fields repeated as
 * `code=1&code=2`) instead of running against an unparsed body.
 */
app.use(hpp());

/**
 * Session (TOTP challenge, passkey challenge, and the admin flag)
 */
app.use(
  session({
    name: adminCookieName,
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
      mongoUrl: process.env.MONGO_URI,
      collectionName: 'sessions',
      ttl: 24 * 60 * 60,
      touchAfter: 24 * 60 * 60,
    }),
    cookie: adminCookieOptions,
  }),
);

/**
 * Routes
 */

// Ceremony pages are public — they handle their own access logic.
// Passkey is only the back-office login step, same role as TOTP.
app.use('/totp', totpRouter);
app.use('/passkey', passkeyRouter);

// Health check (JSON, no view) — no TOTP gate
app.use('/health', healthRouter);

// API routes are protected by API key/origin checks and must not require TOTP
app.use('/visit', apiKeyAuth, checkOriginAllowed, visitRouter);
app.use('/analytics', apiKeyAuth, checkOriginAllowed, analyticsRouter);
app.use('/rank', apiKeyAuth, checkOriginAllowed, rankRouter);
app.use('/feature-interruptor', apiKeyAuth, checkOriginAllowed, featureInterruptorRouter);

// Admin JSON API (TOTP + passkey session)
app.delete('/admin/luxatlasmap/:mapId', adminAuth, deleteAtlasMap);
app.use('/admin', adminAuth, adminSavesRouter);
app.use('/admin', adminAuth, adminFeatureInterruptorRouter);
app.use('/admin', adminAuth, adminRankRouter);

// View routes require both factors. API-key routes above stay without it.
app.get('/', adminAuth, homeRouter);
app.get('/api', adminAuth, homeRouter);
app.get('/dashboard/luxatlasmap', adminAuth, viewAtlasMaps);
app.use('/dashboard/saves', adminAuth, dashboardSavesRouter);
app.use('/dashboard/feature-interruptors', adminAuth, dashboardFeatureInterruptorRouter);
app.use('/dashboard', adminAuth, dashboardRouter);

/**
 * 404 handler (for unmatched routes)
 */
app.use(notFoundHandler);

/**
 * Central error handler (must be last)
 */
app.use(errorHandler);

export default app;
