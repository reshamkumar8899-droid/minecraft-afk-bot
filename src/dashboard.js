'use strict';

/**
 * Web dashboard. By default only this computer can open it (127.0.0.1).
 * Opening it to other devices needs DASHBOARD_HOST and a DASHBOARD_PASSWORD.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cfg = require('./config');
const hub = require('./hub');
const { log, warn } = require('./log');

const PUBLIC = path.resolve(__dirname, '..', 'public');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/fonts/bagel-fat-one.woff2': ['fonts/bagel-fat-one.woff2', 'font/woff2'],
  '/fonts/figtree.woff2': ['fonts/figtree.woff2', 'font/woff2'],
};
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const isLocalHost = (h) => h === '127.0.0.1' || h === '::1' || h === 'localhost';

const HEADERS = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

const sha = (s) => crypto.createHash('sha256').update(s).digest();

function passwordOk(req) {
  if (!cfg.dashboardPassword) return true;
  const [type, value] = String(req.headers.authorization || '').split(' ');
  if (type !== 'Basic' || !value) return false;
  const given = Buffer.from(value, 'base64').toString('utf8').replace(/^[^:]*:/, '');
  return crypto.timingSafeEqual(sha(given), sha(cfg.dashboardPassword));
}

/** Stops other websites from talking to the dashboard through the visitor's browser. */
function sameSite(req) {
  const host = String(req.headers.host || '');
  if (isLocalHost(cfg.dashboardHost) && !LOCAL_NAMES.has(host.replace(/:\d+$/, ''))) return false;
  const { origin } = req.headers;
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch (_) {
    return false;
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (d) => {
      body += d;
      if (body.length > 4096) {
        reject(new Error('too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}') || {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function start(bot) {
  if (!cfg.dashboardEnabled) return;
  if (!isLocalHost(cfg.dashboardHost) && cfg.dashboardPassword.length < 8) {
    warn('Dashboard not started: DASHBOARD_HOST opens it to other devices, so set a DASHBOARD_PASSWORD of 8+ characters');
    return;
  }

  const clients = new Set();
  const push = (event, data) => {
    for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  hub.on('log', (line) => push('log', line));
  hub.on('chat', (line) => push('chat', line));

  let lastState = '';
  setInterval(() => {
    if (clients.size === 0) return;
    const state = JSON.stringify(bot.getState());
    if (state === lastState) return;
    lastState = state;
    push('state', JSON.parse(state));
  }, 500).unref();
  setInterval(() => {
    for (const res of clients) res.write(': ping\n\n');
  }, 25000).unref();

  const actions = {
    '/api/start': () => bot.resume(),
    '/api/stop': () => bot.pause(),
    '/api/chat': (body) => bot.say(body.text),
  };

  const server = http.createServer(async (req, res) => {
    const reply = (status, data) => {
      res.writeHead(status, { ...HEADERS, 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    try {
      if (!sameSite(req)) return reply(403, { error: 'Forbidden' });
      if (!passwordOk(req)) {
        if (req.headers.authorization) await new Promise((r) => setTimeout(r, 1000)); // slows down guessing
        res.writeHead(401, { ...HEADERS, 'www-authenticate': 'Basic realm="AFK bot", charset="UTF-8"' });
        return res.end('Password required. Leave the user name empty.');
      }

      const { pathname } = new URL(req.url, 'http://localhost');

      if (req.method === 'POST' && Object.hasOwn(actions, pathname)) {
        // A JSON body cannot be sent by a plain form on another website
        if (!/^application\/json\b/.test(String(req.headers['content-type']))) return reply(415, { error: 'JSON only' });
        let body;
        try {
          body = await readJson(req);
        } catch (_) {
          return reply(400, { error: 'Bad request' });
        }
        const problem = actions[pathname](body);
        return problem ? reply(409, { error: problem }) : reply(200, { ok: true });
      }
      if (req.method !== 'GET') return reply(405, { error: 'Method not allowed' });

      if (pathname === '/api/state') return reply(200, bot.getState());
      if (pathname === '/api/events') {
        res.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream' });
        res.write(`event: hello\ndata: ${JSON.stringify({ state: bot.getState(), ...hub.history })}\n\n`);
        clients.add(res);
        res.on('close', () => clients.delete(res));
        return undefined;
      }
      if (Object.hasOwn(FILES, pathname)) {
        const [file, type] = FILES[pathname];
        const data = await fs.promises.readFile(path.join(PUBLIC, file));
        res.writeHead(200, { ...HEADERS, 'content-type': type });
        return res.end(data);
      }
      return reply(404, { error: 'Not found' });
    } catch (e) {
      warn(`Dashboard error: ${e.message}`);
      if (!res.headersSent) return reply(500, { error: 'Something went wrong' });
      return res.end();
    }
  });

  // The bot is more important than its dashboard: a busy port must not stop it
  server.on('error', (e) => {
    warn(e.code === 'EADDRINUSE'
      ? `Dashboard not started: port ${cfg.dashboardPort} is already in use. Set another DASHBOARD_PORT.`
      : `Dashboard error: ${e.message}`);
  });
  server.listen(cfg.dashboardPort, cfg.dashboardHost, () => {
    const shown = isLocalHost(cfg.dashboardHost) || cfg.dashboardHost === '0.0.0.0' ? 'localhost' : cfg.dashboardHost;
    log(`Dashboard: http://${shown}:${server.address().port}`);
  });
}

module.exports = { start };
