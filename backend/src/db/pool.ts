import pg from 'pg';

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL не задано в .env');
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL, // Neon pooled URL, already includes ?sslmode=require
  max: 5, // enough for Neon and Render free tiers
});

// Keep the process alive if Neon drops an idle connection
pool.on('error', (err) => {
  console.error('Database connection error:', err.message);
});
