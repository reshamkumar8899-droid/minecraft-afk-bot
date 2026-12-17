'use strict';

const mineflayer = require('mineflayer');
const { loader: autoEatLoader } = require('mineflayer-auto-eat');
const cfg = require('./config');
const { log, warn, error } = require('./log');
const { rand, jitter, Timers } = require('./util');
const antiAfk = require('./antiAfk');
const tpa = require('./tpa');

const MAX_DELAY_MS = 60000;
const LOGIN_DONE_DELAY_MS = 3000;
const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;
const ROTATE_STEP = 60 * DEG;

const LOGIN_PROMPT = /(\/login|please\s+log\s?in|you must (?:log ?in|login)|login (?:to|with)|please authenticate)/i;
const REGISTER_PROMPT = /(\/register|please\s+register|you must register|register (?:to|with))/i;
const LOGIN_SUCCESS = /(successful login|successfully (?:logged in|authenticated|registered)|logged in successfully|registered successfully|you(?:'ve| have) been logged in)/i;

let current = null; // the active session
let reconnecting = false;
let stopped = false;
let delayMs = cfg.reconnectDelayMs;
let reconnectTimer = null;

const fmtReason = (r) => {
  if (r === undefined || r === null) return 'unknown';
  if (typeof r === 'string') return r.slice(0, 300);
  try {
    return JSON.stringify(r).slice(0, 300);
  } catch (_) {
    return String(r);
  }
};

// ------------------------------------------------------------- auto eat

function setupAutoEat(session) {
  const b = session.bot;
  b.loadPlugin(autoEatLoader);

  b.once('spawn', () => {
    try {
      const opts = {
        priority: 'saturation',
        minHunger: cfg.eatBelowFood, // eats while the food level is below this
        minHealth: 0, // food level only: low health with a full food bar cannot be fixed by eating
        strictErrors: false, // report problems through eatFail instead of hiding them
        bannedFood: [
          'rotten_flesh',
          'spider_eye',
          'pufferfish',
          'poisonous_potato',
          'chorus_fruit',
          'golden_apple',
          'enchanted_golden_apple',
        ],
      };
      b.autoEat.setOpts(opts);

      let failed = false;
      b.autoEat.on('eatStart', (o) => {
        failed = false;
        log(`Eating ${o.food.name}`);
      });
      b.autoEat.on('eatFail', (err) => {
        failed = true;
        warn(`Auto-eat: ${err && err.message ? err.message : 'could not eat'}`);
      });
      // The plugin emits eatFinish after failures too
      b.autoEat.on('eatFinish', (o) => {
        if (!failed) log(`Finished eating ${o.food.name}`);
      });
      b.autoEat.enableAuto();
      watchHunger(session);
      log(`Auto-eat enabled (eats below food level ${cfg.eatBelowFood})`);
    } catch (e) {
      warn(`Auto-eat setup failed: ${e.message}. Check that mineflayer-auto-eat is version 5.x.`);
    }
  });
}

/**
 * The plugin stays silent when there is nothing to eat, and stays "eating" forever if it fails to
 * equip the food (which would also pause anti-AFK). Check once a minute and handle both.
 */
function watchHunger(session) {
  const b = session.bot;
  let wasEating = false;
  session.timers.loop(
    () => {
      const eating = b.autoEat.isEating;
      if (eating && wasEating) {
        warn('Auto-eat was stuck, resetting it');
        b.autoEat._eating = false;
      } else if (!eating && b.food < cfg.eatBelowFood) {
        const { bannedFood, priority } = b.autoEat.opts;
        const edible = b.autoEat.findBestChoices(b.inventory.items(), priority);
        if (edible.length === 0) {
          warn(`Hungry (food level ${b.food}) but there is nothing to eat (never eaten: ${bannedFood.join(', ')})`);
        }
      }
      wasEating = b.autoEat.isEating;
    },
    () => 60000,
    'hunger check'
  );
}

// -------------------------------------------------------- resource pack

/**
 * Many servers kick a client that never answers the resource pack request. Nothing is downloaded:
 * the bot only tells the server that the pack was loaded (or declined).
 */
function setupResourcePack(session) {
  const b = session.bot;
  b.on('resourcePack', (first, second) => {
    // The event is (url, id) or (id, url) depending on the version; the url is always a string
    const id = typeof first === 'string' ? second : first;
    // Before the bot is in the world (1.20.2+), mineflayer already accepts the pack by itself.
    // A second answer can upset the server.
    if (b._client.state === 'configuration') {
      log('Resource pack accepted (while joining)');
      return;
    }
    // mineflayer stores the pack id only after this event on older versions, so answer a moment later
    session.timers.after(() => {
      try {
        if (cfg.acceptResourcePack) {
          b.acceptResourcePack();
          log('Resource pack accepted');
        } else {
          // Not b.denyResourcePack(): on 1.20.3+ it also sends a broken packet that drops the connection
          b._client.write('resource_pack_receive', { uuid: id, hash: id, result: 1 });
          log('Resource pack declined (ACCEPT_RESOURCE_PACK=false)');
        }
      } catch (e) {
        warn(`Could not answer the resource pack request: ${e.message}`);
      }
    }, 50);
  });
}

// ------------------------------------------------------------- rotation

function startRotation(session) {
  const b = session.bot;
  let yaw = b.entity && typeof b.entity.yaw === 'number' ? b.entity.yaw : 0;
  session.timers.loop(
    () => {
      yaw = (((yaw + ROTATE_STEP) % TAU) + TAU) % TAU; // +60 degrees, wrapped to 0..2pi
      const pitch = rand(-10, 10) * DEG; // small random pitch, stays within +/-10 degrees
      return b.look(yaw, pitch, true);
    },
    () => jitter(cfg.rotateIntervalMs),
    'rotation'
  );
  log(`Rotation started (60 degrees every ~${cfg.rotateIntervalMs} ms)`);
}

// ---------------------------------------------------------------- login

function markLoggedIn(session) {
  if (session !== current || session.loggedIn) return;
  session.loggedIn = true;
  log('Logged in. Starting rotation, anti-AFK and TPA features');
  startRotation(session);
  antiAfk.start(session.bot);
  tpa.onLogin();
}

function sendLogin(session) {
  if (session !== current || session.loginSent) return;
  session.loginSent = true;
  session.bot.chat(`/login ${cfg.password}`);
  log('Login command sent');
  session.timers.after(() => markLoggedIn(session), LOGIN_DONE_DELAY_MS);
}

function sendRegister(session) {
  if (session !== current || session.registerSent) return;
  session.registerSent = true;
  session.loginSent = true; // do not also send /login afterwards
  session.bot.chat(`/register ${cfg.password} ${cfg.password}`);
  log('Register command sent (the server asked to register)');
  session.timers.after(() => markLoggedIn(session), LOGIN_DONE_DELAY_MS);
}

function onLoginMessage(session, text) {
  if (session.loggedIn) return;
  if (session.loginSent && LOGIN_SUCCESS.test(text)) {
    markLoggedIn(session);
    return;
  }
  if (session.loginSent) return; // only one login/register per session, never spam
  if (LOGIN_PROMPT.test(text)) sendLogin(session);
  else if (REGISTER_PROMPT.test(text)) sendRegister(session);
}

// ------------------------------------------------------------ lifecycle

function cleanup(session) {
  if (!session) return;
  session.timers.clear();
  try {
    antiAfk.stop();
  } catch (_) {
    /* ignore */
  }
  try {
    tpa.stop();
  } catch (_) {
    /* ignore */
  }
  const b = session.bot;
  try {
    if (b.autoEat && typeof b.autoEat.disableAuto === 'function') b.autoEat.disableAuto();
  } catch (_) {
    /* ignore */
  }
  b.removeAllListeners();
  b.on('error', () => {}); // swallow late errors from the dead bot
  try {
    b.end();
  } catch (_) {
    /* ignore */
  }
}

function scheduleReconnect(reason, session) {
  if (stopped || reconnecting) return; // end + kicked + error must trigger only ONE reconnect
  if (session && session !== current) return;
  reconnecting = true;

  warn(`Disconnected: ${reason}`);
  cleanup(current);
  current = null;

  let wait = Math.min(delayMs, MAX_DELAY_MS);

  // Some servers kick fast rejoiners with "You must wait N seconds before logging-in again".
  // Retrying earlier just gets kicked again, so wait N seconds (+3 safety), capped at 5 minutes.
  const cooldown = /wait\s+(\d+)\s*(?:more\s+)?seconds?/i.exec(String(reason));
  if (cooldown) {
    const needed = Math.min((Number(cooldown[1]) + 3) * 1000, 5 * 60 * 1000);
    if (needed > wait) {
      wait = needed;
      log(`The server asked us to wait ${cooldown[1]}s before logging in again`);
    }
  }
  log(`Reconnecting in ${Math.round(wait / 1000)}s...`);
  reconnectTimer = setTimeout(connect, wait);
  delayMs = Math.min(delayMs * 2, MAX_DELAY_MS); // exponential backoff, max 60s
}

function connect() {
  reconnectTimer = null;
  reconnecting = false;
  if (stopped) return;

  log(`Connecting to ${cfg.host}:${cfg.port} as ${cfg.username} (auth: ${cfg.auth})...`);

  const options = { host: cfg.host, port: cfg.port, username: cfg.username, auth: cfg.auth };
  if (cfg.version) options.version = cfg.version;

  let b;
  try {
    b = mineflayer.createBot(options);
  } catch (e) {
    error(`Could not create bot: ${e.message}`);
    scheduleReconnect(`createBot failed: ${e.message}`, null);
    return;
  }

  const session = {
    bot: b,
    timers: new Timers(),
    loginSent: false,
    registerSent: false,
    loggedIn: false,
    spawned: false,
  };
  current = session;

  setupAutoEat(session);
  setupResourcePack(session);

  // A slow or overloaded server can leave the connection stuck in the login step forever.
  // If we have not spawned after 60 seconds, give up and reconnect.
  session.timers.after(() => {
    if (!session.spawned) scheduleReconnect('no spawn within 60 seconds (server too slow?)', session);
  }, 60000);

  b.once('spawn', () => {
    session.spawned = true;
    delayMs = cfg.reconnectDelayMs; // successful spawn resets the backoff
    log(`Spawned in the world as ${b.username}`);
    tpa.start(b); // starts listening; nothing is sent until login is done
    session.timers.after(() => sendLogin(session), cfg.loginDelayMs);
  });

  b.on('messagestr', (message) => {
    try {
      onLoginMessage(session, String(message));
    } catch (e) {
      warn(`Login handler error: ${e.message}`);
    }
  });

  b.on('kicked', (reason) => scheduleReconnect(`kicked: ${fmtReason(reason)}`, session));
  b.on('end', (reason) => scheduleReconnect(`connection ended${reason ? `: ${fmtReason(reason)}` : ''}`, session));
  b.on('error', (err) => {
    error(`Bot error: ${err && err.message ? err.message : err}`);
    scheduleReconnect(`error: ${err && err.message ? err.message : err}`, session);
  });
}

function start() {
  stopped = false;
  connect();
}

function shutdown(signal) {
  log(`${signal} received, shutting down...`);
  stopped = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (current) {
    try {
      current.bot.quit('shutdown');
    } catch (_) {
      /* ignore */
    }
    cleanup(current);
    current = null;
  }
  setTimeout(() => process.exit(0), 300);
}

module.exports = { start, shutdown };
