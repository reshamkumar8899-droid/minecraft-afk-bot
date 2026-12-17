'use strict';

// Runs the real bot (node index.js) against a small fake Minecraft server on this computer.
// Nothing here connects to the internet or to a real server.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const mc = require('minecraft-protocol');
const nbt = require('prismarine-nbt');

const ROOT = path.resolve(__dirname, '..');
const VERSION = process.env.TEST_MC_VERSION || '1.21.11';
const mcData = require('minecraft-data')(VERSION);
const Chunk = require('prismarine-chunk')(VERSION);
const { Vec3 } = require('vec3');
const PACK_ID = '11111111-2222-3333-4444-555555555555';

const text = (s) =>
  mcData.supportFeature('chatPacketsUseNbtComponents') ? nbt.comp({ text: nbt.string(s) }) : JSON.stringify({ text: s });

/** One chunk with a stone floor. mineflayer stands still (and cannot look around) without terrain. */
function floorChunk() {
  const chunk = new Chunk({ minY: -64, worldHeight: 384 });
  for (let x = 0; x < 16; x++) {
    for (let z = 0; z < 16; z++) chunk.setBlockType(new Vec3(x, 63, z), mcData.blocksByName.stone.id);
  }
  const light = chunk.dumpLight();
  return { x: 0, z: 0, heightmaps: [], chunkData: chunk.dump(), blockEntities: [], ...light };
}

async function waitFor(check, what, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for: ${what}`);
}

/** Starts the fake server and the bot. Everything the bot sends is collected in `seen`. */
async function setup(t, env = {}) {
  const server = mc.createServer({ 'online-mode': false, port: 0, host: '127.0.0.1', version: VERSION });
  await once(server, 'listening');

  const seen = { joins: [], chat: [], looks: [], swings: 0, uses: 0, packs: [], errors: [] };
  let client = null;

  server.on('playerJoin', (c) => {
    client = c;
    seen.joins.push({ name: c.username, at: Date.now() });
    c.on('error', (e) => seen.errors.push(e.message));
    c.on('chat_command', (p) => seen.chat.push(`/${p.command}`));
    c.on('chat_command_signed', (p) => seen.chat.push(`/${p.command}`));
    c.on('chat_message', (p) => seen.chat.push(p.message));
    c.on('chat', (p) => seen.chat.push(p.message));
    c.on('look', (p) => seen.looks.push(p.yaw));
    c.on('position_look', (p) => seen.looks.push(p.yaw));
    c.on('arm_animation', () => (seen.swings += 1));
    c.on('use_item', () => (seen.uses += 1));
    c.on('resource_pack_receive', (p) => seen.packs.push(p.result));

    c.write('login', {
      ...mcData.loginPacket,
      entityId: 1,
      enforceSecureChat: false,
      isHardcore: false,
      gameMode: 0,
      previousGameMode: 1,
      hashedSeed: [0, 0],
      maxPlayers: 20,
      viewDistance: 4,
      reducedDebugInfo: false,
      enableRespawnScreen: true,
      isDebug: false,
      isFlat: false,
    });
    c.write('map_chunk', floorChunk());
    c.write('position', { teleportId: 1, x: 8, y: 64, z: 8, dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, flags: 0 });
    c.write('update_health', { health: 20, food: 20, foodSaturation: 5 });
  });

  let output = '';
  const bot = spawn(process.execPath, ['index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      MC_PORT: String(server.socketServer.address().port),
      MC_USERNAME: 'TestBot',
      VERSION,
      AUTH: 'offline',
      PASSWORD: 'secret123',
      LOGIN_DELAY_MS: '200',
      EAT_BELOW_FOOD: '14',
      ROTATE_INTERVAL_MS: '500',
      RECONNECT_DELAY_MS: '1000',
      ACCEPT_RESOURCE_PACK: 'true',
      ANTI_AFK_ENABLED: 'true',
      ANTI_AFK_SWING_MIN_MS: '300',
      ANTI_AFK_SWING_MAX_MS: '500',
      ANTI_AFK_COMMAND: '',
      TPA_PLAYER: '',
      TPA_DELAY_MS: '100',
      TPA_RETRY: 'false',
      TPA_ACCEPT_ENABLED: 'false',
      TPA_ACCEPT_WHITELIST: '',
      TPA_PATTERNS_FILE: './tpa-patterns.json',
      ...env,
    },
  });
  bot.stdout.on('data', (d) => (output += d));
  bot.stderr.on('data', (d) => (output += d));

  t.after(async () => {
    if (bot.exitCode === null) {
      bot.kill('SIGKILL');
      await once(bot, 'exit');
    }
    server.close();
    if (!t.passed) t.diagnostic(`bot output:\n${output}\nserver errors: ${seen.errors.join('; ')}`);
  });

  return {
    seen,
    output: () => output,
    client: () => client,
    system: (s) => client.write('system_chat', { content: text(s), isActionBar: false }),
    loggedIn: () => waitFor(() => output.includes('Logged in.'), 'login to finish'),
  };
}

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
  const slot = { itemCount: 5, itemId: mcData.itemsByName.bread.id, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] };
  s.client().write('set_slot', { windowId: 0, stateId: 1, slot: 36, item: slot });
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
