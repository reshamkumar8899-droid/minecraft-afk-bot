'use strict';

// A small fake Minecraft server on this computer, plus the real bot (node index.js) connected to it.
// Nothing here connects to the internet or to a real server.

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
async function setup(t, env = {}, onJoin = () => {}) {
  const server = mc.createServer({ 'online-mode': false, port: 0, host: '127.0.0.1', version: VERSION });
  await once(server, 'listening');

  const seen = { joins: [], chat: [], looks: [], swings: 0, uses: 0, clicks: 0, packs: [], closed: 0, errors: [] };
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
    c.on('window_click', () => (seen.clicks += 1));
    c.on('close_window', () => (seen.closed += 1));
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
    onJoin(c);
    c.write('update_health', { health: 20, food: 20, foodSaturation: 5 });
  });

  let output = '';
  const bot = spawn(process.execPath, [path.join(ROOT, 'index.js')], {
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
      DISCORD_WEBHOOK_URL: '',
      DISCORD_BOT_TOKEN: '',
      DISCORD_ALLOWED_USERS: '',
      SCHEDULED_COMMANDS: '',
      AUTO_ARMOR: 'true',
      AUTO_TOTEM: 'true',
      RESPAWN_COMMANDS: '',
      DANGER_HEALTH: '0',
      DANGER_PLAYER_RADIUS: '0',
      DANGER_TRUSTED_PLAYERS: '',
      DASHBOARD_ENABLED: 'false',
      DASHBOARD_HOST: '127.0.0.1',
      DASHBOARD_PORT: '0',
      DASHBOARD_PASSWORD: '',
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
    port: server.socketServer.address().port,
    output: () => output,
    client: () => client,
    system: (s) => client.write('system_chat', { content: text(s), isActionBar: false }),
    give: (slot, name, count = 1) =>
      client.write('set_slot', {
        windowId: 0,
        stateId: 1,
        slot,
        item: { itemCount: count, itemId: mcData.itemsByName[name].id, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] },
      }),
    loggedIn: () => waitFor(() => output.includes('Logged in.'), 'login to finish'),
  };
}

module.exports = { setup, waitFor, text, mcData, PACK_ID };
