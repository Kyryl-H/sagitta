import express from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';
import path from 'node:path';

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));

app.use(express.static(path.join(process.cwd(), 'public')));
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));


app.get('/', (req, res) => {
  res.render('home');
});

app.get('/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'err', db: 'disconnected' });
  }
});


app.get(['/login', '/register', '/register/venue'], (req, res) => {
  res.render('authentication');
});

app.get('/authentication', (req, res) => {
  res.redirect(301, '/register');
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});