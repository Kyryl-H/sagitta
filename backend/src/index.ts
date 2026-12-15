import 'dotenv/config';
import path from 'node:path';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import cookieParser from 'cookie-parser';
import { pool } from './db/pool.js';
import { authRouter } from './auth/auth.routes.js';
import { venueRouter } from './venues/venue.routes.js';
import { adminRouter } from './admin/admin.routes.js';
import { catalogRouter } from './catalog/catalog.routes.js';
import { getCatalogOffer } from './catalog/catalog.service.js';
import { HttpError } from './utils/http-error.js';
import { parseIdParam } from './utils/validation.js';
import { TRUST_PROXY_HOPS } from './config.js';
import fs from 'node:fs/promises';
import { marked } from 'marked';

const app = express();
const PORT = process.env.PORT || 3000;

// Real client IP for rate limiting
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

// EJS pages and static files
app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));
app.use(express.static(path.join(process.cwd(), 'public')));

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Keep-alive for the uptime pinger
app.get('/ping', (req, res) => {
  res.type('text/plain').send('ok');
});

// Health check
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected' });
  }
});

// API routes
app.use('/api/auth', authRouter);
app.use('/api/venues', venueRouter);
app.use('/api/admin', adminRouter);
app.use('/api', catalogRouter);

// Pages

// Product page: get real offer data from database
app.get('/offers/:id', async (req, res, next) => {
  try {
    const offerId = parseIdParam(req.params.id, 'Товар не знайдено');

    const offer = await getCatalogOffer(offerId);

    res.render('product', { offer });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      return res.status(404).render('product', { offer: null });
    }

    next(err);
  }
});

// Old product URL redirects to the new URL
app.get('/products/:id', (req, res) => {
  res.redirect(301, `/offers/${encodeURIComponent(req.params.id)}`);
});

// Authentication pages
app.get(['/login', '/register', '/register/venue'], (req, res) => {
  res.render('authentication');
});

// Old authentication address
app.get('/authentication', (req, res) => {
  res.redirect(301, '/register');
});

// Legal pages
app.get('/terms', async (req, res, next) => {
  try {
    const filePath = path.join(
      process.cwd(),
      '..',
      'docs',
      'legal',
      'terms-of-use.md'
    );

    const markdown = await fs.readFile(filePath, 'utf-8');
    const content = await marked.parse(markdown);

    res.render('terms', { content });
  } catch (error) {
    next(error);
  }
});

app.get('/privacy', async (req, res, next) => {
  try {
    const filePath = path.join(
      process.cwd(),
      '..',
      'docs',
      'legal',
      'privacy-policy.md'
    );

    const markdown = await fs.readFile(filePath, 'utf-8');
    const content = await marked.parse(markdown);

    res.render('privacy', { content });
  } catch (error) {
    next(error);
  }
});

// Error handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: err.message,
      fields: err.fields,
    });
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

  // Other client errors
  if (
    typeof err.status === 'number' &&
    err.status >= 400 &&
    err.status < 500
  ) {
    res.status(err.status).json({ error: 'Некоректний запит' });
    return;
  }

  console.error(err);

  res.status(500).json({
    error: 'Щось пішло не так, спробуйте ще раз',
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});