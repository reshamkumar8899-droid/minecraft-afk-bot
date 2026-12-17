'use strict';

// Things that go wrong: repeated kicks, extreme settings, Discord that is down

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once, EventEmitter } = require('node:events');
const { setup, waitFor, text } = require('./helper');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('a server that kicks after every login gives few alerts and longer waits', async (t) => {
  const alerts = [];
  const discord = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      alerts.push(JSON.parse(body).embeds[0]);
      res.writeHead(204).end();
    });
  });
  discord.listen(0, '127.0.0.1');
  await once(discord, 'listening');
  t.after(() => discord.close());

  const s = await setup(t, { DISCORD_WEBHOOK_URL: `http://127.0.0.1:${discord.address().port}/x` });
  for (let i = 1; i <= 4; i++) {
    await waitFor(() => (s.output().match(/Logged in\./g) || []).length === i, `login ${i}`, 20000);
    s.client().write('kick_disconnect', { reason: text('\u00a7cYou have been idle\nfor too long!') });
    s.client().socket.end();
    await waitFor(() => (s.output().match(/Reconnecting in/g) || []).length === i, `disconnect ${i}`);
  }
  assert.match(s.output(), /kicked: You have been idle for too long!/);
  assert.deepEqual(s.output().match(/Reconnecting in \d+s/g), ['Reconnecting in 1s', 'Reconnecting in 2s', 'Reconnecting in 4s', 'Reconnecting in 8s']);
  await sleep(500);
  const titles = alerts.map((a) => a.title);
  assert.deepEqual(titles.filter((x) => /online|disconnected/.test(x)), ['The bot is online', 'The bot was disconnected', 'The bot is online', 'The bot was disconnected']);
});

test('extreme time settings never turn into spam', async (t) => {
  const s = await setup(t, {
    ANTI_AFK_COMMAND: '/ping',
    ANTI_AFK_COMMAND_INTERVAL_MIN: '99999',
    ANTI_AFK_SWING_MIN_MS: '0',
    ANTI_AFK_SWING_MAX_MS: '0',
    ROTATE_INTERVAL_MS: '9999999999',
    TPA_PLAYER: 'Steve',
    TPA_RETRY: 'true',
    TPA_RETRY_INTERVAL_SEC: '9999999',
  });
  await s.loggedIn();
  await sleep(3000);
  assert.ok(!s.seen.chat.includes('/ping'));
  assert.equal(s.seen.chat.filter((c) => c.startsWith('/tpa')).length, 1);
  assert.ok(s.seen.swings <= 5, `${s.seen.swings} swings`);
  assert.ok(s.seen.looks.length <= 5, `${s.seen.looks.length} looks`);
});

test('Discord control tries again when Discord cannot be reached, but not with a wrong token', async (t) => {
  const real = require('discord.js');
  const results = [];
  let logins = 0;
  class FakeClient extends EventEmitter {
    async login() {
      logins += 1;
      const problem = results.shift();
      if (problem) throw problem;
    }
    async destroy() {}
  }
  const path = require.resolve('discord.js');
  const before = require.cache[path].exports;
  require.cache[path].exports = { Client: FakeClient, Events: real.Events, GatewayIntentBits: real.GatewayIntentBits, MessageFlags: real.MessageFlags };
  t.after(() => (require.cache[path].exports = before));
  Object.assign(process.env, { HOST: 'h', MC_USERNAME: 'TestBot', DISCORD_BOT_TOKEN: 'token', DISCORD_ALLOWED_USERS: '111 222, Steve', DISCORD_WEBHOOK_URL: '' });
  const cfg = require('../src/config');
  assert.deepEqual(cfg.discordAllowedUsers, ['111', '222']);
  const control = require('../src/control');

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  results.push(new Error('getaddrinfo ENOTFOUND discord.com'), new Error('Internal Server Error'));
  control.start({});
  await settle();
  assert.equal(logins, 1);
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(logins, 2);
  t.mock.timers.tick(10000);
  await settle();
  assert.equal(logins, 3, 'third time lucky');
  t.mock.timers.tick(1000000);
  await settle();
  assert.equal(logins, 3);

  results.push(Object.assign(new Error('An invalid token was provided.'), { code: 'TokenInvalid' }));
  control.start({});
  await settle();
  t.mock.timers.tick(1000000);
  await settle();
  assert.equal(logins, 4);
});
