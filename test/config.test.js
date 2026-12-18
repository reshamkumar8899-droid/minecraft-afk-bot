'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CONFIG = path.resolve(__dirname, '..', 'src', 'config.js');

/** Loads the config in a folder with the given .env file and environment. */
function load(t, envFile, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afk-bot-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '.env'), envFile);
  const code = `console.log('CFG' + JSON.stringify(require(${JSON.stringify(CONFIG)})))`;
  const out = execFileSync(process.execPath, ['-e', code], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, ...env },
  });
  return JSON.parse(out.split('CFG')[1]);
}

test('the name in .env beats the Windows account name', (t) => {
  assert.equal(load(t, 'HOST=h\nPASSWORD=p\nUSERNAME=MyBot\n', { USERNAME: 'WindowsUser' }).username, 'MyBot');
});

test('without a .env name the host variable is used', { skip: process.platform === 'win32' }, (t) => {
  assert.equal(load(t, 'HOST=h\nPASSWORD=p\n', { USERNAME: 'HostedBot' }).username, 'HostedBot');
});

test('MC_USERNAME wins over everything', (t) => {
  assert.equal(load(t, 'HOST=h\nPASSWORD=p\nUSERNAME=A\n', { MC_USERNAME: 'B' }).username, 'B');
});

test('missing required settings are reported', (t) => {
  assert.deepEqual(load(t, 'PASSWORD=p\n').missing, ['HOST', 'USERNAME']);
  assert.deepEqual(load(t, 'HOST=h\nUSERNAME=A\n').missing, []);
});

test('"false" really means false and bad numbers use the default', (t) => {
  const cfg = load(t, 'HOST=h\nPASSWORD=p\nUSERNAME=A\nACCEPT_RESOURCE_PACK=false\nEAT_BELOW_FOOD=abc\n');
  assert.equal(cfg.acceptResourcePack, false);
  assert.equal(cfg.eatBelowFood, 14);
});

test('the port a hosting site sets for itself is not the Minecraft port', (t) => {
  const code = Buffer.from(JSON.stringify({ HOST: 'h', MC_USERNAME: 'B', PASSWORD: 'p' })).toString('base64url');
  assert.equal(load(t, '', { BOT_SETUP: code, PORT: '8080' }).port, 25565);
  assert.equal(load(t, 'HOST=h\nPASSWORD=p\nUSERNAME=A\n', { RAILWAY_ENVIRONMENT: 'production', PORT: '8080' }).port, 25565);
  assert.equal(load(t, 'HOST=h\nPASSWORD=p\nUSERNAME=A\nPORT=25570\n').port, 25570, 'PORT still works at home');
  assert.equal(load(t, '', { BOT_SETUP: code, PORT: '8080', MC_PORT: '25580' }).port, 25580);
});
