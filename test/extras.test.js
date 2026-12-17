'use strict';

// Scheduled commands, armor and totem, Discord control

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, waitFor } = require('./helper');

Object.assign(process.env, { HOST: 'h', PASSWORD: 'p', MC_USERNAME: 'TestBot', DISCORD_ALLOWED_USERS: '111, 222', DISCORD_WEBHOOK_URL: '' });
const { Schedule } = require('../src/schedule');
const { nextChange } = require('../src/gear');
const { answer } = require('../src/control');

const at = (day, h, m) => new Date(2026, 11, day, h, m).getTime();

test('daily commands run once a day, also when the bot was offline at that time', () => {
  const s = new Schedule(['09:00 /daily'], at(1, 10, 0));
  assert.equal(s.take(at(1, 23, 0)), null, '09:00 was already over when the bot started');
  assert.equal(s.take(at(2, 8, 59)), null);
  assert.equal(s.take(at(2, 11, 30)), '/daily', 'late, because the bot was offline');
  assert.equal(s.take(at(2, 11, 31)), null);
  assert.equal(s.take(at(3, 9, 0)), '/daily');
});

test('repeating commands do not pile up, and wrong entries are skipped', () => {
  const s = new Schedule(['every 30m /sell all', 'every 1s /spam', '25:00 /no', 'hello'], at(1, 10, 0));
  assert.equal(s.jobs.length, 2);
  assert.equal(s.take(at(1, 10, 0) + 9000), null, 'never faster than every 10 seconds');
  s.jobs.pop();
  assert.equal(s.take(at(1, 14, 0)), '/sell all');
  assert.equal(s.take(at(1, 14, 1)), null, 'missed runs are not repeated');
  assert.equal(s.take(at(1, 14, 30)), '/sell all');
});

test('gear choice: best armor, totem first, elytra stays on', () => {
  const both = { armor: true, totem: true };
  const item = (name) => ({ name });
  const bag = ['iron_helmet', 'diamond_helmet', 'netherite_chestplate', 'bread'].map(item);
  assert.equal(nextChange(bag, {}, both).item.name, 'diamond_helmet');
  assert.equal(nextChange([item('iron_helmet')], { head: item('diamond_helmet') }, both), null);
  assert.equal(nextChange([item('netherite_chestplate')], { torso: item('elytra') }, both), null);
  assert.equal(nextChange([...bag, item('totem_of_undying')], {}, both).place, 'off-hand');
  assert.equal(nextChange([item('totem_of_undying')], {}, { armor: true, totem: false }), null);
});

test('Discord commands work only for allowed people', () => {
  const calls = [];
  const state = { phase: 'online', health: 20, food: 18, position: [1, 2, 3], onlineSince: 1, items: [{ name: 'Bread', count: 3 }, { name: 'Bread', count: 4 }] };
  const bot = {
    getState: () => state,
    say: (text) => void calls.push(`say ${text}`),
    pause: () => void calls.push('stop'),
    resume: () => 'The bot is already running',
  };
  assert.match(answer(bot, '999', 'stop'), /not allowed/);
  assert.match(answer(bot, '999', 'status'), /not allowed/);
  assert.deepEqual(calls, []);
  assert.match(answer(bot, '222', 'status'), /Online and on guard[\s\S]*food 18 of 20/);
  assert.equal(answer(bot, '111', 'bag'), '7 × Bread');
  assert.equal(answer(bot, '111', 'say', 'hi'), 'Sent.');
  assert.match(answer(bot, '111', 'stop'), /Stopped/);
  assert.equal(answer(bot, '111', 'start'), 'The bot is already running.');
  assert.deepEqual(calls, ['say hi', 'stop']);
});

test('sends scheduled commands while online', async (t) => {
  const s = await setup(t, { SCHEDULED_COMMANDS: 'every 10s /sell all' });
  await s.loggedIn();
  await waitFor(() => s.seen.chat.includes('/sell all'), 'the scheduled command', 20000);
});

test('puts on armor and a totem, and reports when the totem is used', async (t) => {
  const s = await setup(t);
  await s.loggedIn();
  s.give(10, 'iron_helmet');
  s.give(11, 'diamond_helmet');
  s.give(12, 'totem_of_undying');
  await waitFor(() => s.output().includes('Put on Totem of Undying'), 'the totem');
  await waitFor(() => s.output().includes('Put on Diamond Helmet'), 'the helmet');
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(s.output().match(/Put on/g).length, 2, 'it must not swap back and forth');
  assert.ok(s.seen.clicks >= 4);
  s.client().write('entity_status', { entityId: 1, entityStatus: 35 });
  await waitFor(() => s.output().includes('A totem saved the bot (0 more in the bag)'), 'the totem report');
  assert.equal(s.seen.joins.length, 1);
});
