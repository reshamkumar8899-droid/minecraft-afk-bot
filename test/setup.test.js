'use strict';

// First start, the settings page, and saving the .env file

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dotenv = require('dotenv');
const { setup, waitFor } = require('./helper');
const { change } = require('../src/settings');

const INDEX = path.resolve(__dirname, '..', 'index.js');

/** Starts the bot in an empty folder, so there is no .env file. */
function startIn(t, dir, args, port) {
  const env = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, DASHBOARD_PORT: String(port) };
  const bot = spawn(process.execPath, [INDEX, ...args], { cwd: dir, env });
  let output = '';
  bot.stdout.on('data', (d) => (output += d));
  bot.stderr.on('data', (d) => (output += d));
  t.after(async () => {
    if (bot.exitCode === null) {
      bot.kill('SIGKILL');
      await once(bot, 'exit');
    }
    await new Promise((r) => setTimeout(r, 500)); // its child process stops by itself
    fs.rmSync(dir, { recursive: true, force: true });
    if (!t.passed) t.diagnostic(output);
  });
  return { bot, output: () => output };
}
const emptyFolder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'afk-setup-'));

const post = (url, body, headers = {}) =>
  fetch(`${url}/api/settings`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('first start: set up on the page, then the bot joins by itself', async (t) => {
  const s = await setup(t); // only used for its fake server
  const port = 38000 + Math.floor(Math.random() * 2000);
  const url = `http://localhost:${port}`;
  const dir = emptyFolder();
  const { output } = startIn(t, dir, ['--setup'], port);
  await waitFor(() => output().includes('Open the page above'), 'the setup page');

  const page = await fetch(url);
  assert.ok(page.url.endsWith('/setup'), 'the address leads to the setup page');
  const first = await (await fetch(`${url}/api/settings`)).json();
  assert.equal(first.values.USERNAME, '', 'the Windows account name is not suggested');

  const good = { HOST: '127.0.0.1', MC_PORT: String(s.port), USERNAME: 'NewBot', AUTH: 'offline', PASSWORD: "it's # \"hard\"" };
  assert.match((await (await post(url, { ...good, HOST: 'not a host' })).json()).error, /Server address/);
  assert.equal((await post(url, good, { origin: 'https://evil.example' })).status, 403);
  assert.ok(!fs.existsSync(path.join(dir, '.env')), 'nothing is saved when something is wrong');
  assert.equal((await post(url, good)).status, 200);

  await waitFor(() => s.seen.joins.some((j) => j.name === 'NewBot'), 'the new bot to join');
  await waitFor(() => s.seen.chat.includes(`/login ${good.PASSWORD}`), 'the login with the exact password');
  const after = await (await fetch(`${url}/api/settings`)).text();
  assert.ok(!after.includes('hard'), 'a saved password is never sent to the page');
  assert.equal(JSON.parse(after).secrets.PASSWORD, true);

  // Change something later: the bot restarts and keeps the password
  assert.equal((await post(url, { RESPAWN_COMMANDS: '/home afk' })).status, 200);
  await waitFor(() => s.seen.joins.filter((j) => j.name === 'NewBot').length === 2, 'the bot to come back');
  const saved = dotenv.parse(fs.readFileSync(path.join(dir, '.env')));
  assert.equal(saved.RESPAWN_COMMANDS, '/home afk');
  assert.equal(saved.PASSWORD, good.PASSWORD);
});

test('without settings on a server (no page wanted) it stops with a message', async (t) => {
  const { bot, output } = startIn(t, emptyFolder(), [], 0);
  const [code] = await once(bot, 'exit');
  assert.equal(code, 1);
  assert.match(output(), /Missing required setting\(s\): HOST, USERNAME/);
});

test('a server without /login needs no password', async (t) => {
  const s = await setup(t, { PASSWORD: '' });
  await s.loggedIn();
  await new Promise((r) => setTimeout(r, 1000));
  assert.deepEqual(s.seen.chat, []);
});

test('the settings cannot be opened from other devices', async (t) => {
  const s = await setup(t, { DASHBOARD_ENABLED: 'true', DASHBOARD_HOST: '0.0.0.0', DASHBOARD_PASSWORD: 'open-sesame' });
  const [, url] = await waitFor(() => /Dashboard: (http:\S+)/.exec(s.output()), 'the dashboard address');
  const headers = { authorization: `Basic ${btoa(':open-sesame')}` };
  assert.equal((await fetch(`${url}/api/state`, { headers })).status, 200);
  assert.equal((await fetch(`${url}/api/settings`, { headers })).status, 404);
  assert.equal((await post(url, { HOST: 'evil.example' }, headers)).status, 405);
});

test('changing .env keeps comments, other lines and line endings', () => {
  const old = '# mine\r\nHOST=a\r\nVERSION=1.21.11\r\nHOST=b\r\nOTHER="x # y"\r\n';
  const now = change(old, { HOST: 'c', RESPAWN_COMMANDS: '/home afk; /sit' });
  assert.equal(now, "# mine\r\nHOST=c\r\nVERSION=1.21.11\r\nOTHER=\"x # y\"\r\nRESPAWN_COMMANDS='/home afk; /sit'\r\n");
  assert.throws(() => change(old, { PASSWORD: '\'`" # x' }), /cannot be saved/);
});

test('saving without changes changes nothing, and lists are cleaned up', async (t) => {
  const s = await setup(t);
  const port = 38000 + Math.floor(Math.random() * 2000);
  const url = `http://localhost:${port}`;
  const dir = emptyFolder();
  const file = path.join(dir, '.env');
  const content = `HOST=127.0.0.1\nMC_PORT=${s.port}\nUSERNAME=NewBot\nEAT_BELOW_FOOD=25\nDANGER_REJOIN_MIN=2000\nTPA_ACCEPT_ENABLED=false\nTPA_ACCEPT_WHITELIST=Steve,Alex\n`;
  fs.writeFileSync(file, content);
  const { output } = startIn(t, dir, [], port);
  await waitFor(() => output().includes('Dashboard:'), 'the dashboard');
  const state = async () => (await (await fetch(`${url}/api/state`)).json()).run;
  const run = await state();
  const { values } = await (await fetch(`${url}/api/settings`)).json();

  for (const body of ['5', '[]', 'null', '']) {
    const res = await fetch(`${url}/api/settings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(res.status, 400, `body ${body}`);
  }
  assert.equal((await post(url, values)).status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), content);

  await waitFor(() => output().match(/Dashboard:/g).length === 2, 'the restart');
  assert.notEqual(await state(), run);
  assert.equal((await post(url, { ...values, DISCORD_ALLOWED_USERS: '111 222, 333', DANGER_TRUSTED_PLAYERS: 'Steve, ' })).status, 200);
  const saved = dotenv.parse(fs.readFileSync(file));
  assert.equal(saved.DISCORD_ALLOWED_USERS, '111,222,333');
  assert.equal(saved.DANGER_TRUSTED_PLAYERS, 'Steve');
});

test('a busy port does not stop the first setup, and a second start finds the first', async (t) => {
  const http = require('node:http');
  const other = http.createServer((req, res) => res.end('something else')).listen(0, '127.0.0.1');
  await once(other, 'listening');
  t.after(() => other.close());
  const { port } = other.address();
  const dir = emptyFolder();
  const { output } = startIn(t, dir, ['--setup'], port);
  await waitFor(() => /Dashboard: http:\/\/localhost:\d+/.test(output()), 'another port');
  assert.ok(!output().includes(`localhost:${port}\n`));
  const used = /Dashboard: (\S+)/.exec(output())[1];
  assert.match((await fetch(used)).headers.get('x-afk-bot'), /^[\da-f]{16}$/);
});

test('a port that is too high does not stop the bot', async (t) => {
  const s = await setup(t, { DASHBOARD_ENABLED: 'true', DASHBOARD_PORT: '70000' });
  await s.loggedIn();
  assert.match(s.output(), /too high for a port/);
});

test('on a hosting site one code holds all settings', async (t) => {
  const s = await setup(t); // only used for its fake server
  const settings = { HOST: '127.0.0.1', MC_PORT: String(s.port), MC_USERNAME: 'CloudBot', PASSWORD: 'p\u00e4ss "1"', DASHBOARD_PORT: '1' };
  const env = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, DASHBOARD_PORT: '0', BOT_SETUP: Buffer.from(JSON.stringify(settings)).toString('base64url') };
  const dir = emptyFolder();
  const bot = spawn(process.execPath, [INDEX], { cwd: dir, env });
  let output = '';
  bot.stdout.on('data', (d) => (output += d));
  bot.stderr.on('data', (d) => (output += d));
  t.after(async () => {
    bot.kill('SIGKILL');
    await once(bot, 'exit');
    fs.rmSync(dir, { recursive: true, force: true });
    if (!t.passed) t.diagnostic(output);
  });
  await waitFor(() => s.seen.joins.some((j) => j.name === 'CloudBot'), 'the bot to join');
  await waitFor(() => s.seen.chat.includes(`/login ${settings.PASSWORD}`), 'the login');
  assert.ok(!output.includes('port 1 '), 'a setting given on its own wins');
});

test('a broken code stops with a clear message', async (t) => {
  const dir = emptyFolder();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bot = spawn(process.execPath, [INDEX], { cwd: dir, env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, BOT_SETUP: 'not-a-code' } });
  let output = '';
  bot.stdout.on('data', (d) => (output += d));
  bot.stderr.on('data', (d) => (output += d));
  const [code] = await once(bot, 'exit');
  assert.equal(code, 1);
  assert.match(output, /BOT_SETUP cannot be read[\s\S]*Missing required/);
});

test('tells if a server is awake, asleep or not valid', async (t) => {
  const s = await setup(t, { DASHBOARD_ENABLED: 'true' });
  const [, url] = await waitFor(() => /Dashboard: (http:\S+)/.exec(s.output()), 'the dashboard address');
  const ask = async (body) => (await fetch(`${url}/api/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  assert.equal((await ask({ HOST: '127.0.0.1', MC_PORT: String(s.port) })).state, 'awake');
  assert.equal((await ask({ HOST: '127.0.0.1', MC_PORT: '1' })).state, 'asleep');
  assert.match((await ask({ HOST: 'two words' })).error, /Server address/);
  assert.match((await ask({})).error, /Server address/);
});
