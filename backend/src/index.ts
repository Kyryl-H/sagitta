
import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import path from 'node:path';

const app = express();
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

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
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
