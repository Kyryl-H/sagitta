import 'dotenv/config';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { pool } from './db/pool.js';
import { authRouter } from './auth/auth.routes.js';
import { venueRouter } from './venues/venue.routes.js';
import { adminRouter } from './admin/admin.routes.js';
import { catalogRouter } from './catalog/catalog.routes.js';
import { favoritesRouter } from './favorites/favorites.routes.js';
import { profileRouter } from './profile/profile.routes.js';
import { pagesRouter } from './pages/pages.routes.js';
import { reservationRouter } from './reservations/reservation.routes.js';
import { paymentApiRouter, paymentReturnRouter } from './payments/payment.routes.js';
import { startExpiryJob } from './reservations/expiry.js';
import { HttpError } from './utils/http-error.js';
import { GOOGLE_AUTH_ENABLED, SITE_URL, TRUST_PROXY_HOPS } from './config.js';

const app = express();
const PORT = process.env.PORT || 3000;

// Real client IP for rate limiting: trust X-Forwarded-For only from our own proxies (0 = none)
app.set('trust proxy', TRUST_PROXY_HOPS);
// Don't advertise the framework
app.disable('x-powered-by');

// Basic security headers for every response
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});

// EJS pages and static files (css, js, images). Paths are relative to backend/,
// npm scripts are run from there
app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));
// Available in every template, e.g. <%= siteUrl %>/images/og-image.png
app.locals.siteUrl = SITE_URL;
// The auth page shows "Continue with Google" only when the Google keys are set
app.locals.googleAuthEnabled = GOOGLE_AUTH_ENABLED;
app.use(express.static(path.join(process.cwd(), 'public')));

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Keep-alive for the uptime pinger: no DB query, so Neon can still scale to zero
app.get('/ping', (req, res) => {
  res.type('text/plain').send('ok');
});

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected' });
  }
});

// JSON API
app.use('/api/auth', authRouter);
app.use('/api/venues', venueRouter);
app.use('/api/admin', adminRouter);
app.use('/api/profile', profileRouter);
app.use('/api/favorites', favoritesRouter);
app.use('/api/reservations', reservationRouter);
app.use('/api/payments', paymentApiRouter);
app.use('/api', catalogRouter);

// The buyer's browser comes back from the payment page
app.use('/payments', paymentReturnRouter);

// HTML pages (src/pages/pages.routes.ts)
app.use(pagesRouter);

// Express 5 passes errors from async handlers here automatically
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, fields: err.fields });
    return;
  }
  // Broken JSON in request body
  if (err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Некоректний JSON' });
    return;
  }
  // Body over the size limit
  if (err.type === 'entity.too.large') {
    res.status(413).json({ error: 'Запит занадто великий' });
    return;
  }
  // Other client errors from body-parser (bad charset, encoding...): their status, no stack in logs
  if (typeof err.status === 'number' && err.status >= 400 && err.status < 500) {
    res.status(err.status).json({ error: 'Некоректний запит' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Щось пішло не так, спробуйте ще раз' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  // Releases unpaid bookings, marks no-shows, retries refunds (once a minute)
  startExpiryJob();
});
