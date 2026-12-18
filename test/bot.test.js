'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, waitFor, text, PACK_ID } = require('./helper');

test('logs in once, then rotates and swings', async (t) => {
  const s = await setup(t);
  await s.loggedIn();
  await waitFor(() => new Set(s.seen.looks.map(Math.round)).size >= 3, 'three different view directions');
  await waitFor(() => s.seen.swings >= 1, 'an arm swing');
  assert.equal(s.seen.joins[0].name, 'TestBot');
  assert.deepEqual(s.seen.chat, ['/login secret123']);
  assert.ok(!s.output().includes('secret123'), 'the password must never be printed');
});

test('registers when the server asks for it', async (t) => {
  const s = await setup(t, { LOGIN_DELAY_MS: '3000' });
  await waitFor(() => s.output().includes('Spawned'), 'spawn');
  s.system('Please register using /register <password> <password>');
  await s.loggedIn();
  assert.deepEqual(s.seen.chat, ['/register secret123 secret123']);
});

test('registers with one password when the server shows it that way', async (t) => {
  const s = await setup(t, { LOGIN_DELAY_MS: '3000' });
  await waitFor(() => s.output().includes('Spawned'), 'spawn');
  s.system('Register with: /register <password>');
  await s.loggedIn();
  assert.deepEqual(s.seen.chat, ['/register secret123']);
});

test('registers when the prompt is only a title on the screen', async (t) => {
  const s = await setup(t, { LOGIN_DELAY_MS: '3000' });
  await waitFor(() => s.output().includes('Spawned'), 'spawn');
  s.client().write('set_title_text', { text: text('/register <password> <password>') });
  await s.loggedIn();
  assert.deepEqual(s.seen.chat, ['/register secret123 secret123']);
});

test('types the captcha code, then logs in again', async (t) => {
  const s = await setup(t, { LOGIN_DELAY_MS: '200' });
  await waitFor(() => s.seen.chat.includes('/login secret123'), 'the first login');
  s.system('To log in you have to solve a captcha code, please use the command: /captcha T3RT5');
  await waitFor(() => s.seen.chat.length === 3, 'the captcha and a second login');
  assert.deepEqual(s.seen.chat, ['/login secret123', '/captcha T3RT5', '/login secret123']);
});

test('does not guess when the server wants an email to register', async (t) => {
  const s = await setup(t, { LOGIN_DELAY_MS: '1500' });
  await waitFor(() => s.output().includes('Spawned'), 'spawn');
  s.system('Please register with /register <password> <email>');
  await waitFor(() => s.output().includes('wants an email'), 'the warning');
  await new Promise((r) => setTimeout(r, 2500));
  assert.deepEqual(s.seen.chat, []);
});

test('sends /tpa to the configured player', async (t) => {
  const s = await setup(t, { TPA_PLAYER: 'Steve' });
  await waitFor(() => s.seen.chat.includes('/tpa Steve'), '/tpa');
  s.system('Teleporting...');
  await waitFor(() => s.output().includes('teleport detected'), 'teleport detection');
});

test('accepts teleport requests only from trusted players, by name', async (t) => {
  const s = await setup(t, { TPA_ACCEPT_ENABLED: 'true', TPA_ACCEPT_WHITELIST: 'Alex' });
  await s.loggedIn();
  s.system('Alex has requested to teleport to you.');
  s.system('Stranger has requested to teleport to you.');
  s.system('<Stranger> Alex has requested to teleport to you.');
  await waitFor(() => s.seen.chat.includes('/tpaccept Alex'), '/tpaccept');
  await new Promise((r) => setTimeout(r, 3500));
  assert.deepEqual(s.seen.chat.filter((c) => c.startsWith('/tpaccept')), ['/tpaccept Alex']);
  assert.match(s.output(), /Stranger not in whitelist/);
});

for (const [setting, results] of [['true', [3, 0]], ['false', [1]]]) {
  test(`resource pack with ACCEPT_RESOURCE_PACK=${setting}`, async (t) => {
    const s = await setup(t, { ACCEPT_RESOURCE_PACK: setting });
    await s.loggedIn();
    s.client().write('add_resource_pack', {
      uuid: PACK_ID,
      url: 'http://127.0.0.1/pack.zip',
      hash: '0'.repeat(40),
      forced: true,
      promptMessage: undefined,
    });
    await waitFor(() => s.seen.packs.length >= results.length, 'an answer');
    await new Promise((r) => setTimeout(r, 1500));
    assert.deepEqual(s.seen.packs, results);
    assert.equal(s.seen.joins.length, 1, 'the bot must stay connected');
  });
}

test('eats below the configured food level, not before', async (t) => {
  const s = await setup(t, { EAT_BELOW_FOOD: '10' });
  await s.loggedIn();
  s.give(36, 'bread', 5);
  s.client().write('update_health', { health: 10, food: 12, foodSaturation: 0 });
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(s.seen.uses, 0, 'food level 12 is still above the setting (10)');

  s.client().write('update_health', { health: 10, food: 9, foodSaturation: 0 });
  await waitFor(() => s.seen.uses >= 1, 'eating to start');
  s.client().write('entity_status', { entityId: 1, entityStatus: 9 });
  s.client().write('update_health', { health: 10, food: 14, foodSaturation: 6 });
  await waitFor(() => s.output().includes('Finished eating bread'), 'eating to finish');
});

test('warns when hungry without food, and keeps running', { timeout: 100000 }, async (t) => {
  const s = await setup(t);
  await s.loggedIn();
  s.client().write('update_health', { health: 20, food: 10, foodSaturation: 0 });
  await waitFor(() => s.output().includes('nothing to eat'), 'the hunger warning', 70000);
  assert.equal(s.seen.joins.length, 1);
});

test('reconnects once after a kick and respects the wait time', async (t) => {
  const s = await setup(t);
  await s.loggedIn();
  const kickedAt = Date.now();
  s.client().end('You must wait 2 seconds before logging-in again.');
  await waitFor(() => s.seen.joins.length === 2, 'the bot to come back');
  assert.ok(s.seen.joins[1].at - kickedAt >= 4500, 'it must wait 2 + 3 seconds');
  await waitFor(() => s.seen.chat.filter((c) => c.startsWith('/login')).length === 2, 'a second login');
  await new Promise((r) => setTimeout(r, 2000));
  assert.equal(s.seen.joins.length, 2, 'only one connection');
});
