'use strict';

/**
 * Web dashboard. By default only this computer can open it (127.0.0.1).
 * Opening it to other devices needs DASHBOARD_HOST and a DASHBOARD_PASSWORD.
 */

const http = require('node:http');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cfg = require('./config');
const hub = require('./hub');
const { log, warn } = require('./log');
const { check } = require('./serverCheck');
const settings = require('./settings');

const PUBLIC = path.resolve(__dirname, '..', 'public');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/jelly.js': ['jelly.js', 'text/javascript; charset=utf-8'],
  '/shared.js': ['shared.js', 'text/javascript; charset=utf-8'],
  '/setup': ['setup.html', 'text/html; charset=utf-8'],
  '/setup.js': ['setup.js', 'text/javascript; charset=utf-8'],
  '/settings': ['settings.html', 'text/html; charset=utf-8'],
  '/settings.js': ['settings.js', 'text/javascript; charset=utf-8'],
  '/fonts/bagel-fat-one.woff2': ['fonts/bagel-fat-one.woff2', 'font/woff2'],
  '/fonts/figtree.woff2': ['fonts/figtree.woff2', 'font/woff2'],
};
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const isLocalHost = (h) => h === '127.0.0.1' || h === '::1' || h === 'localhost';

const sha = (s) => crypto.createHash('sha256').update(s).digest();

// Tells a second start that this bot, from this folder, is already running
const FOLDER_ID = sha(process.cwd()).toString('hex').slice(0, 16);

const HEADERS = {
  'x-afk-bot': FOLDER_ID,
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

const RUN_ID = crypto.randomUUID(); // lets the page see that the bot was started again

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
    const parts = [];
    let size = 0;
    req.on('data', (d) => {
      parts.push(d);
      size += d.length;
      if (size > 16384) {
        reject(new Error('too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(parts).toString());
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
        resolve(body);
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

/** Settings hold passwords, so they can only be changed on the computer the bot runs on. */
const canEdit = () => cfg.dashboardEnabled && isLocalHost(cfg.dashboardHost);

function openBrowser(url) {
  const [command, args] = {
    win32: ['rundll32', ['url.dll,FileProtocolHandler', url]],
    darwin: ['open', [url]],
  }[process.platform] || ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true })
    .on('error', () => {}) // no browser here, the address is in the window
    .unref();
}

/** True when the program at this address is this bot, started a second time. */
async function alreadyRunning(url) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
    return res.headers.get('x-afk-bot') === FOLDER_ID;
  } catch (_) {
    return false;
  }
}

/**
 * Resolves to true once the page can be opened. Without a bot only the settings page works.
 * options.restart starts the bot again, options.open opens the browser.
 */
async function start(bot, { restart, open }) {
  if (!cfg.dashboardEnabled) return false;
  if (!isLocalHost(cfg.dashboardHost) && cfg.dashboardPassword.length < 8) {
    warn('Dashboard not started: DASHBOARD_HOST opens it to other devices, so set a DASHBOARD_PASSWORD of 8+ characters');
    return false;
  }

  const clients = new Set();
  const push = (event, data) => {
    for (const res of clients) {
      // A page that does not read any more must not fill the memory. A working one connects again.
      if (res.writableLength > 1e6) res.destroy();
      else res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };
  hub.on('log', (line) => push('log', line));
  hub.on('chat', (line) => push('chat', line));

  const getState = () => ({
    app: 'minecraft-afk-bot',
    run: RUN_ID,
    canEdit: canEdit(),
    ...(bot ? bot.getState() : { phase: 'setup' }),
  });

  let lastState = '';
  setInterval(() => {
    if (clients.size === 0) return;
    const state = JSON.stringify(getState());
    if (state === lastState) return;
    lastState = state;
    push('state', JSON.parse(state));
  }, 500).unref();
  setInterval(() => {
    for (const res of clients) res.write(': ping\n\n');
  }, 25000).unref();

  const actions = {};
  if (bot) {
    actions['/api/start'] = () => bot.resume();
    actions['/api/stop'] = () => bot.pause();
    actions['/api/chat'] = (body) => bot.say(body.text);
  }
  if (canEdit()) {
    actions['/api/check'] = check;
    actions['/api/settings'] = (body) => {
      const problem = settings.save(body, cfg);
      if (!problem) setTimeout(restart, 300); // after the answer was sent
      return problem;
    };
  }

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

      const [pathname] = req.url.split('?');

      if (req.method === 'POST' && Object.hasOwn(actions, pathname)) {
        // A JSON body cannot be sent by a plain form on another website
        if (!/^application\/json\b/.test(String(req.headers['content-type']))) return reply(415, { error: 'JSON only' });
        let body;
        try {
          body = await readJson(req);
        } catch (_) {
          return reply(400, { error: 'Bad request' });
        }
        // A text is what went wrong, anything else is the answer
        const result = await actions[pathname](body);
        return typeof result === 'string' ? reply(409, { error: result }) : reply(200, result || { ok: true });
      }
      if (req.method !== 'GET') return reply(405, { error: 'Method not allowed' });

      if (pathname === '/api/state') return reply(200, getState());
      if (pathname === '/api/settings' && canEdit()) return reply(200, settings.read(cfg));
      if (pathname === '/api/events') {
        res.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream' });
        res.write(`event: hello\ndata: ${JSON.stringify({ state: getState(), ...hub.history })}\n\n`);
        clients.add(res);
        res.on('close', () => clients.delete(res));
        return undefined;
      }
      if (pathname === '/' && !bot) {
        res.writeHead(302, { ...HEADERS, location: '/setup' });
        return res.end();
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

  const shownHost = isLocalHost(cfg.dashboardHost) || cfg.dashboardHost === '0.0.0.0' ? 'localhost' : cfg.dashboardHost;
  const listen = (port) =>
    new Promise((resolve) => {
      server.once('error', resolve);
      server.listen(port, cfg.dashboardHost, () => {
        server.removeListener('error', resolve);
        resolve(null);
      });
    });

  // Someone who double-clicked the start file cannot be asked to pick another port
  const tries = open || !bot ? 10 : 1;
  let problem;
  for (let port = cfg.dashboardPort; port < cfg.dashboardPort + tries && port <= 65535; port++) {
    problem = await listen(port);
    const url = `http://${shownHost}:${problem ? port : server.address().port}`;
    if (!problem) {
      server.on('error', (e) => warn(`Dashboard error: ${e.message}`));
      log(`Dashboard: ${url}`);
      if (open) openBrowser(url);
      return true;
    }
    if (!['EADDRINUSE', 'EACCES'].includes(problem.code)) break;
    if (open && (await alreadyRunning(url))) {
      // Two bots with one name would kick each other off the server
      log('The bot is already running in another window. Opening its page.');
      openBrowser(url);
      await new Promise((r) => setTimeout(r, 1000));
      process.exit(0);
    }
  }
  // The bot is more important than its dashboard, so it goes on without it
  warn(`Dashboard not started: ${problem.code === 'EADDRINUSE' ? `port ${cfg.dashboardPort} is already in use. Set another DASHBOARD_PORT.` : problem.message}`);
  return false;
}

module.exports = { start, canEdit };
