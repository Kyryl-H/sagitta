import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { marked } from 'marked';
import {
  optionalAuth,
  requirePageRole,
  safeNextPath,
  type PageUser,
} from '../auth/auth.middleware.js';
import { getCatalogOffer } from '../catalog/catalog.service.js';
import { HttpError } from '../utils/http-error.js';
import { parseIdParam } from '../utils/validation.js';
import { getPublicVenue } from '../catalog/catalog.service.js';
// HTML pages (EJS). Public pages run optionalAuth, private ones requirePageRole,
// so every template gets `user` (the logged-in user or null) for the shared header.
// `activeNav` tells the shared header which tab to highlight: find | how | partners | about.
// Each route has its own auth middleware on purpose: running both on one request
// would rotate the refresh token twice.
export const pagesRouter = Router();

// Where a logged-in user lands instead of the login form
function homeFor(user: PageUser): string {
  return user.role === 'venue' ? '/venue' : '/';
}

// Legal texts live in docs/legal as markdown: parsed on first request and kept in memory
const legalCache = new Map<string, string>();

async function legalHtml(file: string): Promise<string> {
  let html = legalCache.get(file);
  if (!html) {
    const filePath = path.join(process.cwd(), '..', 'docs', 'legal', file);
    html = await marked.parse(await fs.readFile(filePath, 'utf-8'));
    legalCache.set(file, html);
  }
  return html;
}

// ---------- Public pages ----------

pagesRouter.get('/', optionalAuth, (req, res) => {
  res.render('home', { activeNav: 'find' });
});

// Marketing pages
pagesRouter.get('/about', optionalAuth, (req, res) => {
  res.render('about', { activeNav: 'about' });
});

pagesRouter.get('/partners', optionalAuth, (req, res) => {
  res.render('partners', { activeNav: 'partners' });
});

// Offer page: a 404 page (not JSON) if the offer is missing or its venue is not public
pagesRouter.get('/offers/:id', optionalAuth, async (req, res) => {
  try {
    const offer = await getCatalogOffer(parseIdParam(req.params.id, 'Товар не знайдено'));
    res.render('product', { offer });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      res.status(404).render('product', { offer: null });
      return;
    }
    throw err;
  }
});
// Public venue page
pagesRouter.get('/venues/:venueId', optionalAuth, async (req, res) => {
  try {
    const venueId = parseIdParam(req.params.venueId, 'Заклад не знайдено');

    await getPublicVenue(venueId);

    res.render('venue-public', {
      venueId,
      activeNav: 'find',
    });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      res.status(404).render('venue-public', {
        venueId: null,
        activeNav: 'find',
      });
      return;
    }

    throw err;
  }
});

pagesRouter.get('/terms', optionalAuth, async (req, res) => {
  res.render('terms', { content: await legalHtml('terms-of-use.md') });
});

pagesRouter.get('/privacy', optionalAuth, async (req, res) => {
  res.render('privacy', { content: await legalHtml('privacy-policy.md') });
});

// ---------- Login and registration ----------

// A logged-in user doesn't see the forms: back to where they were heading (?next=) or home
pagesRouter.get(['/login', '/register', '/register/venue'], optionalAuth, (req, res) => {
  const user = res.locals.user as PageUser | null;
  if (user) {
    res.redirect(req.query.next ? safeNextPath(req.query.next) : homeFor(user));
    return;
  }
  res.render('authentication');
});

// Old address from the first version of the page
pagesRouter.get('/authentication', (req, res) => {
  res.redirect(301, '/register');
});

// ---------- Venue dashboard ----------

// Venues of the current owner
pagesRouter.get('/venue', requirePageRole('venue'), (req, res) => {
  res.render('venue-list');
});

// Create the first venue after registration
pagesRouter.get('/venue/onboarding', requirePageRole('venue'), (req, res) => {
  res.render('venue-onboarding');
});

// One venue: the page loads its data from /api/venues/:venueId (access is checked there)
pagesRouter.get('/venue/:venueId', requirePageRole('venue'), (req, res) => {
  res.render('venue-dashboard', { venueId: req.params.venueId });
});
