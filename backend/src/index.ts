import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { pool } from './db/pool.js';
import { authRouter } from './auth/auth.routes.js';
import { HttpError } from './utils/http-error.js';

const app = express();
const PORT = process.env.PORT || 3000;

// Render puts a proxy in front of the app; needed for real client IP in rate limiting
app.set('trust proxy', 1);

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected' });
  }
});

app.use('/api/auth', authRouter);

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
  console.error(err);
  res.status(500).json({ error: 'Щось пішло не так, спробуйте ще раз' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
