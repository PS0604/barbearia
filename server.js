const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3000;

// Middleware
app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname))); // serve os ficheiros estáticos (html, css, js, etc.)

// Inicializar base de dados SQLite
const db = new sqlite3.Database('./barbearia.db', (err) => {
  if (err) return console.error(err.message);
  console.log('Ligado à base de dados SQLite.');
});

// Cria tabelas se não existirem
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    service TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id)
  )`);
});

// ROTAS API

// Registar utilizador
app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body;
  db.run(`INSERT INTO users (name, email, password) VALUES (?, ?, ?)`, [name, email, password], function(err) {
    if (err) return res.status(400).json({ error: "Email já registado." });
    return res.json({ id: this.lastID, name, email });
  });
});

// Login utilizador
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  db.get(`SELECT * FROM users WHERE email = ? AND password = ?`, [email, password], (err, row) => {
    if (err || !row) return res.status(401).json({ error: "Email ou password incorretos." });
    return res.json({ id: row.id, name: row.name, email: row.email });
  });
});

// Criar agendamento
app.post('/api/book', (req, res) => {
  const { user_id, service, date, time } = req.body;
  db.run(`INSERT INTO bookings (user_id, service, date, time) VALUES (?, ?, ?, ?)`, [user_id, service, date, time], function(err) {
    if (err) return res.status(400).json({ error: "Erro ao marcar." });
    return res.json({ success: true });
  });
});

// Listar agendamentos do utilizador
app.get('/api/bookings/:user_id', (req, res) => {
  db.all(`SELECT * FROM bookings WHERE user_id = ?`, [req.params.user_id], (err, rows) => {
    if (err) return res.status(400).json({ error: "Erro ao obter reservas." });
    return res.json(rows);
  });
});

// Listar TODOS agendamentos (para admin)
app.get('/api/bookings', (req, res) => {
  db.all(`SELECT bookings.*, users.name, users.email FROM bookings LEFT JOIN users ON bookings.user_id = users.id`, [], (err, rows) => {
    if (err) return res.status(400).json({ error: "Erro ao obter reservas." });
    return res.json(rows);
  });
});

// Arranque do servidor
app.listen(PORT, () => {
  console.log(`Servidor a correr em http://localhost:${PORT}`);
});
