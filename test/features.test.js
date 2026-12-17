'use strict';

// Discord alerts, respawn actions, danger logout and the dashboard

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { setup, waitFor, mcData } = require('./helper');

const health = (s, hp, food = 20) => s.client().write('update_health', { health: hp, food, foodSaturation: 5 });

/** Fake Discord. The first request is answered with "too many requests". */
async function fakeDiscord(t) {
  const alerts = [];
  let requests = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      requests += 1;
      if (requests === 1) return res.writeHead(429, { 'retry-after': '1' }).end();
      alerts.push(JSON.parse(body));
      return res.writeHead(204).end();
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { alerts, titles: () => alerts.map((a) => a.embeds[0].title), url: `http://127.0.0.1:${server.address().port}/secret-hook` };
}

async function dashboard(t, env = {}) {
  const s = await setup(t, { DASHBOARD_ENABLED: 'true', ...env });
  const [, url] = await waitFor(() => /Dashboard: (http:\S+)/.exec(s.output()), 'the dashboard address');
  const post = (path, body = {}, headers = {}) =>
    fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const state = async () => (await fetch(`${url}/api/state`)).json();
  const phase = async (wanted) => {
    let last;
    for (let i = 0; i < 400; i++) {
      last = (await state()).phase;
      if (last === wanted) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`phase is ${last}, expected ${wanted}`);
  };
  return { s, url, post, state, phase };
}

test('dying sends an alert and runs the respawn commands in order', async (t) => {
  const discord = await fakeDiscord(t);
  const s = await setup(t, { DISCORD_WEBHOOK_URL: discord.url, RESPAWN_COMMANDS: '/home afk; /sit', RESPAWN_DELAY_MS: '200' });
  await s.loggedIn();
  health(s, 0);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!s.seen.chat.includes('/home afk'), 'not before the respawn');
  health(s, 20);
  await waitFor(() => s.seen.chat.includes('/sit'), 'both commands');
  assert.deepEqual(s.seen.chat, ['/login secret123', '/home afk', '/sit']);
  await waitFor(() => discord.titles().includes('The bot died'), 'the alert');
  assert.deepEqual(discord.titles(), ['The bot is online', 'The bot died']);
  assert.ok(!s.output().includes('secret-hook'), 'the webhook link must never be printed');
});

test('stops running the respawn commands when it keeps dying', async (t) => {
  const s = await setup(t, { RESPAWN_COMMANDS: '/home afk', RESPAWN_DELAY_MS: '50' });
  await s.loggedIn();
  for (let i = 0; i < 4; i++) {
    health(s, 0);
    await new Promise((r) => setTimeout(r, 100));
    health(s, 20);
    await new Promise((r) => setTimeout(r, 300));
  }
  assert.equal(s.seen.chat.filter((c) => c === '/home afk').length, 2);
  assert.match(s.output(), /not running the respawn commands again/);
});

test('one alert for a lost connection, one when it is back, and no pings', async (t) => {
  const discord = await fakeDiscord(t);
  const s = await setup(t, { DISCORD_WEBHOOK_URL: discord.url });
  await s.loggedIn();
  s.client().end('@everyone secret123');
  await waitFor(() => discord.alerts.length === 3, 'three alerts', 20000);
  assert.deepEqual(discord.titles(), ['The bot is online', 'The bot was disconnected', 'The bot is online']);
  assert.deepEqual(discord.alerts[1].allowed_mentions, { parse: [] });
  assert.ok(!JSON.stringify(discord.alerts).includes('secret123'), 'the password is hidden');
});

test('leaves when health drops low, comes back, and does not leave again without new damage', async (t) => {
  const s = await setup(t, { DANGER_HEALTH: '6', DANGER_REJOIN_MIN: '0.03' });
  await s.loggedIn();
  health(s, 12);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!s.output().includes('Danger'), '12 is still fine');
  health(s, 5);
  await waitFor(() => s.output().includes('Danger: Health dropped to 5'), 'the danger logout');
  await waitFor(() => s.seen.joins.length === 2, 'the bot to come back');
  health(s, 5);
  await new Promise((r) => setTimeout(r, 4500));
  health(s, 5);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(s.output().match(/Danger:/g).length, 1);
});

function showPlayer(s, id, name, uuid, x) {
  s.client().write('player_info', {
    action: { add_player: true, update_listed: true },
    data: [{ uuid, player: { name, properties: [] }, listed: 1 }],
  });
  s.client().write('spawn_entity', {
    entityId: id, objectUUID: uuid, type: mcData.entitiesByName.player.id, x, y: 64, z: 8,
    velocity: { x: 0, y: 0, z: 0 }, pitch: 0, yaw: 0, headPitch: 0, objectData: 0,
  });
}

test('leaves when an unknown player comes close, but not for friends, NPCs or far players', async (t) => {
  const s = await setup(t, { DANGER_PLAYER_RADIUS: '10', DANGER_TRUSTED_PLAYERS: 'Friend', DANGER_REJOIN_MIN: '0' });
  await s.loggedIn();
  showPlayer(s, 50, 'Friend', '00000000-0000-4000-8000-000000000001', 10);
  showPlayer(s, 51, 'Shopkeeper', '00000000-0000-2000-8000-000000000002', 10);
  showPlayer(s, 52, 'FarAway', '00000000-0000-4000-8000-000000000003', 40);
  await new Promise((r) => setTimeout(r, 2500));
  assert.ok(!s.output().includes('Danger'), s.output());
  showPlayer(s, 53, 'Stranger', '00000000-0000-4000-8000-000000000004', 12);
  await waitFor(() => s.output().includes('Danger: Stranger came within 4 blocks'), 'the danger logout');
  await new Promise((r) => setTimeout(r, 2000));
  assert.equal(s.seen.joins.length, 1, 'DANGER_REJOIN_MIN=0 means it stays offline');
});

test('dashboard shows the state, sends chat, stops and starts the bot', async (t) => {
  const { s, url, post, state, phase } = await dashboard(t);
  await s.loggedIn();
  await phase('online');
  health(s, 18.5, 9);
  await phase('hungry');
  const now = await state();
  assert.equal(now.health, 18.5);
  assert.deepEqual(now.position, [8, 64, 8]);

  assert.equal((await post('/api/chat', { text: 'hello\n/op me' })).status, 200);
  await waitFor(() => s.seen.chat.includes('hello /op me'), 'the chat line, kept on one line');
  assert.equal((await post('/api/chat', { text: '  ' })).status, 409);

  assert.equal((await post('/api/stop')).status, 200);
  await phase('stopped');
  await new Promise((r) => setTimeout(r, 2000));
  assert.equal(s.seen.joins.length, 1, 'a stopped bot must not reconnect');
  assert.equal((await post('/api/chat', { text: 'hi' })).status, 409);
  assert.equal((await post('/api/start')).status, 200);
  await waitFor(() => s.seen.joins.length === 2, 'the bot to come back');

  for (const path of ['/', '/style.css', '/app.js', '/fonts/figtree.woff2']) assert.equal((await fetch(url + path)).status, 200);
  for (const path of ['/.env', '/../.env', '/%2e%2e/.env', '/src/config.js']) assert.equal((await fetch(url + path)).status, 404);
});

test('other websites cannot use the dashboard, and secrets stay hidden', async (t) => {
  const { s, url, post } = await dashboard(t);
  await s.loggedIn();
  assert.equal((await post('/api/stop', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${url}/api/stop`, { method: 'POST', body: 'x' })).status, 415);
  const { port } = new URL(url);
  const status = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { host: 'evil.example' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
  });
  assert.equal(status, 403);

  s.system('Your password is secret123');
  await new Promise((r) => setTimeout(r, 300));
  const stream = await fetch(`${url}/api/events`);
  const first = new TextDecoder().decode((await stream.body.getReader().read()).value);
  assert.ok(first.includes('Your password is ********'));
  assert.ok(!first.includes('secret123'));
});

test('opening the dashboard to other devices needs a password', async (t) => {
  const open = await setup(t, { DASHBOARD_ENABLED: 'true', DASHBOARD_HOST: '0.0.0.0' });
  await waitFor(() => open.output().includes('Dashboard not started'), 'the refusal');

  const { url } = await dashboard(t, { DASHBOARD_PASSWORD: 'open-sesame' });
  const login = (password) => fetch(url, { headers: { authorization: `Basic ${btoa(`:${password}`)}` } });
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await login('wrong')).status, 401);
  assert.equal((await login('open-sesame')).status, 200);
});
