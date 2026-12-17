'use strict';

// What real servers do to a bot: menus, misleading messages, lag, locked armor, proxies

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setup, waitFor, text, mcData } = require('./helper');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const count = (s, what) => s.output().split(what).length - 1;
const health = (s, hp, food = 20) => s.client().write('update_health', { health: hp, food, foodSaturation: 0 });
const system = (c, message) => c.write('system_chat', { content: text(message), isActionBar: false });

test('old sessions are really gone after a reconnect', async (t) => {
  const file = path.join(os.tmpdir(), `afk-timers-${process.pid}.cjs`);
  fs.writeFileSync(file, "if (process.argv[1].endsWith('main.js')) setInterval(() => console.log('TIMERS ' + process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length), 250).unref();");
  t.after(() => fs.rmSync(file, { force: true }));
  const s = await setup(t, { PASSWORD: '', NODE_OPTIONS: `--require "${file.replace(/\\/g, '/')}"` });
  const timers = () => Number(s.output().match(/TIMERS \d+/g).pop().slice(7));
  await s.loggedIn();
  await sleep(1000);
  const before = timers();
  for (let i = 2; i <= 4; i++) {
    s.client().end('bye');
    await waitFor(() => count(s, 'Logged in.') === i, `login ${i}`, 20000);
  }
  await sleep(2000);
  assert.ok(timers() <= before + 1, `${before} timers at first, ${timers()} after 3 kicks`);
});

test('never clicks in a menu, closes it, and eats afterwards', async (t) => {
  const s = await setup(t);
  await s.loggedIn();
  s.give(12, 'bread', 5);
  await sleep(300);
  s.client().write('open_window', { windowId: 3, inventoryType: 2, windowTitle: text('Daily reward') });
  await sleep(300);
  const clicks = s.seen.clicks;
  health(s, 20, 9);
  await sleep(500);
  // The contents come a moment later: 27 menu slots, then the bag with the bread
  const items = Array.from({ length: 63 }, () => ({ itemCount: 0 }));
  items[30] = { itemCount: 5, itemId: mcData.itemsByName.bread.id, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] };
  s.client().write('window_items', { windowId: 3, stateId: 1, items, carriedItem: { itemCount: 0 } });
  await sleep(2500);
  assert.equal(s.seen.clicks, clicks, 'no clicks while the menu is open');
  await waitFor(() => s.seen.closed === 1, 'the menu to be closed');
  await waitFor(() => s.output().includes('Eating bread'), 'eating');
});

test('links and players that mention /register do not replace the login', async (t) => {
  const s = await setup(t, { LOGIN_DELAY_MS: '1500' }, (c) => {
    setTimeout(() => {
      system(c, 'Forum: www.example.com/register');
      c.write('profileless_chat', { message: text('type /register now'), type: { registryIndex: 1 }, name: text('Steve') });
    }, 500);
  });
  await s.loggedIn();
  assert.deepEqual(s.seen.chat, ['/login secret123']);
});

test('logs in on a prompt even after a wrong register, and registers when asked late', async (t) => {
  const s = await setup(t, { LOGIN_DELAY_MS: '1500' }, (c) => setTimeout(() => system(c, 'Please use /register <password> <password>'), 300));
  await waitFor(() => s.seen.chat.includes('/register secret123 secret123'), 'the register command');
  s.system('You are already registered, please use /login <password>');
  await waitFor(() => s.seen.chat.includes('/login secret123'), 'the login command');
  s.system('Wrong password!');
  await waitFor(() => s.output().includes('the password is wrong'), 'the warning');
  assert.equal(s.seen.chat.length, 2);
});

test('teleport requests work when the login happens before the bot is in the world', async (t) => {
  const s = await setup(t, { TPA_PLAYER: 'Steve' }, (c) => {
    const write = c.write;
    let held = null;
    c.write = function (name, data) {
      if (name === 'update_health' && !held) {
        held = data;
        system(c, 'Please use /login <password>');
        setTimeout(() => system(c, 'Successfully logged in!'), 400);
        setTimeout(() => write.call(c, name, data), 900);
      } else write.call(c, name, data);
    };
  });
  await waitFor(() => s.seen.chat.includes('/tpa Steve'), 'the teleport request');
});

test('food that never finishes and locked armor do not cause endless tries', async (t) => {
  const s = await setup(t);
  await s.loggedIn();
  // This server puts the armor back every time
  s.client().on('window_click', () => setTimeout(() => {
    s.client().write('set_slot', { windowId: 0, stateId: 1, slot: 5, item: { itemCount: 0 } });
    s.give(10, 'iron_helmet');
  }, 100));
  s.give(10, 'iron_helmet');
  await waitFor(() => s.output().includes('Not trying it again'), 'the bot to give up', 20000);
  const clicks = s.seen.clicks;
  await sleep(3000);
  assert.equal(s.seen.clicks, clicks);
  assert.equal(count(s, 'Put on'), 0);

  s.client().removeAllListeners('window_click');
  s.give(36, 'bread', 5);
  health(s, 20, 9);
  await waitFor(() => s.output().includes('trying again in a minute'), 'the pause', 30000);
  const started = count(s, 'Eating bread');
  await sleep(6000);
  assert.equal(count(s, 'Eating bread'), started);
});

test('respawn commands run once when it dies twice, and also when it joins dead', async (t) => {
  const s = await setup(t, { RESPAWN_COMMANDS: '/home afk; /sit', RESPAWN_DELAY_MS: '1500', LOGIN_DELAY_MS: '3000' });
  await waitFor(() => s.output().includes('Spawned'), 'the spawn');
  health(s, 0);
  await sleep(200);
  health(s, 20);
  await s.loggedIn();
  await waitFor(() => s.seen.chat.includes('/sit'), 'the commands after the login');
  health(s, 0);
  await sleep(200);
  health(s, 20);
  await sleep(500);
  s.seen.chat.length = 0;
  await waitFor(() => s.seen.chat.includes('/sit'), 'the commands');
  await sleep(2500);
  assert.deepEqual(s.seen.chat, ['/home afk', '/sit']);
});

test('sends nothing from the old world while a proxy moves it to another server', async (t) => {
  const s = await setup(t, { ROTATE_INTERVAL_MS: '500' });
  await s.loggedIn();
  const c = s.client();
  const raw = [];
  c.socket.on('data', (d) => raw.push(d.toString('hex')));
  c.write('start_configuration', {});
  await sleep(2500);
  assert.ok(raw.length > 0, 'the bot answers');
  assert.deepEqual(raw.filter((d) => d.endsWith('020000')), [], 'no empty packets');
  assert.equal(s.seen.joins.length, 1);
});
