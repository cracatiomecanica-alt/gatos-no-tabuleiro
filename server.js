// Rodas no tabuleiro — servidor Node.js (sem dependências obrigatórias)
// Armazena o ranking em data/scores.json, ou em MySQL se DB_HOST estiver definido e o pacote mysql2 instalado.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const LEVELS = require('./levels.json');
const TOP = 9;
// não expõe o id de outros jogadores: só marca qual linha é a de quem pediu
const pub = (top, me) => top.map(e => ({ name: e.name, t: e.t, me: e.id === me }));

/* ---------- armazenamento ---------- */
function jsonStore() {
  const file = process.env.SCORES_FILE || path.join(__dirname, 'data', 'scores.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // formato: { "<nivel>": { "<playerId>": { name, t, at } } }
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { data = {}; }
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const tmp = file + '.tmp';
      fs.writeFile(tmp, JSON.stringify(data), err => { if (!err) fs.rename(tmp, file, () => {}); });
    }, 300);
  };
  return {
    kind: 'arquivo JSON',
    async top(level) {
      const m = data[level] || {};
      return Object.entries(m).map(([id, v]) => ({ id, name: v.name, t: v.t }))
        .sort((a, b) => a.t - b.t || 0).slice(0, TOP);
    },
    async records() {
      const out = {};
      for (const lv in data) {
        let best = null;
        for (const id in data[lv]) if (best === null || data[lv][id].t < best) best = data[lv][id].t;
        if (best !== null) out[lv] = best;
      }
      return out;
    },
    async upsert(level, id, name, t) {
      data[level] = data[level] || {};
      const old = data[level][id];
      if (!old || t < old.t) data[level][id] = { name, t, at: Date.now() };
      else old.name = name;
      save();
    },
  };
}

async function mysqlStore() {
  const mysql = require('mysql2/promise');
  const pool = mysql.createPool({
    host: process.env.DB_HOST, port: +process.env.DB_PORT || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    connectionLimit: 5,
  });
  await pool.query(`CREATE TABLE IF NOT EXISTS rodas_scores (
    player_id VARCHAR(40) NOT NULL, level INT NOT NULL, name VARCHAR(24) NOT NULL,
    time_s INT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (player_id, level), INDEX idx_level_time (level, time_s))`);
  return {
    kind: 'MySQL',
    async top(level) {
      const [rows] = await pool.query(
        'SELECT player_id id, name, time_s t FROM rodas_scores WHERE level=? ORDER BY time_s, updated_at LIMIT ?', [level, TOP]);
      return rows;
    },
    async records() {
      const [rows] = await pool.query('SELECT level, MIN(time_s) t FROM rodas_scores GROUP BY level');
      const out = {}; rows.forEach(r => { out[r.level] = r.t; }); return out;
    },
    async upsert(level, id, name, t) {
      await pool.query(`INSERT INTO rodas_scores (player_id, level, name, time_s) VALUES (?,?,?,?)
        ON DUPLICATE KEY UPDATE name=VALUES(name), time_s=LEAST(time_s, VALUES(time_s))`, [id, level, name, t]);
    },
  };
}

/* ---------- validação ---------- */
// Confere se as posições enviadas são realmente a solução do nível
function validSolution(level, cats) {
  const L = LEVELS[level];
  if (!L || !Array.isArray(cats) || cats.length !== L.n) return false;
  const sol = [...L.s].map(Number).map((c, r) => r * L.n + c).sort((a, b) => a - b);
  const got = cats.map(Number).sort((a, b) => a - b);
  return sol.every((v, i) => v === got[i]);
}
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) || 'Jogador';
const cleanId = s => /^[a-zA-Z0-9_-]{8,40}$/.test(String(s)) ? String(s) : null;

/* ---------- http ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const lastPost = new Map(); // limite simples por IP

function readBody(req) {
  return new Promise((ok, fail) => {
    let b = ''; req.on('data', c => { b += c; if (b.length > 10000) { fail(new Error('grande')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { fail(e); } });
  });
}

function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

async function main() {
  let store;
  if (process.env.DB_HOST) {
    try { store = await mysqlStore(); } catch (e) { console.error('MySQL indisponível, usando arquivo JSON:', e.message); }
  }
  store = store || jsonStore();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (req.method === 'GET' && url.pathname === '/api/records') return send(res, 200, await store.records());
      const m = url.pathname.match(/^\/api\/ranking\/(\d+)$/);
      if (req.method === 'GET' && m) {
        const lv = +m[1]; if (!LEVELS[lv]) return send(res, 404, { erro: 'nível inválido' });
        return send(res, 200, { top: pub(await store.top(lv), url.searchParams.get('player')) });
      }
      if (req.method === 'POST' && url.pathname === '/api/score') {
        const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
        const now = Date.now(); if (now - (lastPost.get(ip) || 0) < 1500) return send(res, 429, { erro: 'aguarde' });
        lastPost.set(ip, now);
        const b = await readBody(req);
        const lv = Number(b.level), t = Math.round(Number(b.time)), id = cleanId(b.player);
        if (!LEVELS[lv] || !id || !(t >= 1 && t < 86400)) return send(res, 400, { erro: 'dados inválidos' });
        if (!validSolution(lv, b.cats)) return send(res, 400, { erro: 'solução inválida' });
        const before = await store.top(lv);
        const prevRecord = before.length ? before[0].t : null;
        await store.upsert(lv, id, cleanName(b.name), t);
        return send(res, 200, { prevRecord, top: pub(await store.top(lv), id) });
      }
      if (url.pathname.startsWith('/api/')) return send(res, 404, { erro: 'rota não encontrada' });
      if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
      res.writeHead(405); res.end();
    } catch (e) {
      console.error(e); send(res, 500, { erro: 'erro interno' });
    }
  });
  server.listen(PORT, () => console.log(`Rodas no tabuleiro em http://localhost:${PORT} (ranking: ${store.kind})`));
}
main();
