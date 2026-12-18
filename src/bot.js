'use strict';

const mineflayer = require('mineflayer');
const loadChat = require('prismarine-chat');
const { loader: autoEatLoader } = require('mineflayer-auto-eat');
const cfg = require('./config');
const { log, warn, error } = require('./log');
const { rand, jitter, fromServer, Timers } = require('./util');
const antiAfk = require('./antiAfk');
const tpa = require('./tpa');
const hub = require('./hub');
const { alert } = require('./notify');
const safety = require('./safety');
const gear = require('./gear');
const { Schedule, run: runSchedule } = require('./schedule');

const MAX_DELAY_MS = 60000;
const STABLE_MS = 120000; // online this long means the connection is fine
const LOGIN_DONE_DELAY_MS = 3000;
const MENU_MS = 4000; // menus are closed after this time
const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;
const ROTATE_STEP = 60 * DEG;

// A command must stand on its own: www.example.com/register is a link, not a prompt
const LOGIN_PROMPT = /((?<![\w./])\/login\b|please\s+log\s?in|you must (?:log ?in|login)|login (?:to|with)|please authenticate)/i;
const REGISTER_PROMPT = /((?<![\w./])\/register\b|please\s+register|you must register|register (?:to|with))/i;
const LOGIN_SUCCESS = /(successful login|successfully (?:logged in|authenticated|registered)|logged in successfully|registered successfully|you(?:'ve| have) been logged in)/i;
// Login plugins differ: some want the password once, some an email, some a captcha code first
const REGISTER_ONCE = /\/(?:register|reg)\s+<[^<>]+>(?!\s*[<[(])/i;
const REGISTER_EMAIL = /\/(?:register|reg)\s+(?:<[^<>]+>\s+)?<[^<>]*e-?mail[^<>]*>/i;
const CAPTCHA = /(?<![\w./])\/captcha\s+([A-Za-z0-9]{3,12})\b/i;
const WRONG_PASSWORD = /((?:wrong|incorrect|invalid) password|password (?:is|was) (?:wrong|incorrect|invalid))/i;

// Packets that only exist while playing. Sent while a proxy moves the bot to another server, they break the connection.
const PLAY_ONLY = new Set(['look', 'position', 'position_look', 'flying', 'arm_animation', 'entity_action', 'player_input', 'held_item_slot', 'use_item', 'block_dig', 'window_click', 'close_window', 'chat', 'chat_message', 'chat_command', 'chat_command_signed', 'client_command', 'tick_end']);

const schedule = new Schedule(cfg.scheduledCommands); // survives reconnects

let current = null; // the active session
let reconnecting = false;
let stopped = false;
let delayMs = cfg.reconnectDelayMs;
let reconnectTimer = null;
let nextConnectAt = null; // when the next connection attempt is planned
let away = null; // reason, while the bot stays offline because of danger
let totalDeaths = 0;
let wasOnline = false; // true after a login, until the disconnect was announced
let failedTries = 0;
let lastProblem = null; // why the last connection failed, in simple words
let shortSessions = 0; // in a row, each lost soon after the login

/** Turns a kick reason into the text a player would see. */
const fmtReason = (r, registry) => {
  if (r === undefined || r === null) return 'unknown';
  let text = '';
  try {
    text = loadChat(registry).fromNotch(r).toString();
  } catch (_) {
    /* unknown format, show it as it is */
  }
  if (!text) text = typeof r === 'string' ? r : JSON.stringify(r);
  return text.replace(/\u00a7[0-9a-fk-orx]/gi, '').replace(/\s+/g, ' ').trim().slice(0, 300);
};

function explain(reason) {
  if (/ENOTFOUND|EAI_AGAIN/.test(reason)) return 'This server address cannot be found. Check the address and your internet.';
  if (/ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH|no spawn/.test(reason)) return 'The server does not answer. It may be turned off.';
  const said = /^kicked: (.+)/.exec(reason);
  return said ? `The server said: "${said[1]}"` : null;
}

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
        eatingTimeout: 5000, // eating takes 1.6 seconds, plus time for a slow server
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
      let failures = 0;
      let pausedUntil = 0;
      let meal = null;
      b.autoEat.on('eatStart', (o) => {
        failed = false;
        meal = o;
        log(`Eating ${o.food.name}`);
      });
      b.autoEat.on('eatFail', (err) => {
        failed = true;
        warn(`Auto-eat: ${err && err.message ? err.message : 'could not eat'}`);
        // The plugin forgets to remove its listeners after a timeout
        if (b.autoEat._rejectionBinding) b.autoEat._rejectionBinding(err);
        failures += 1;
        if (failures < 3) return;
        failures = 0;
        pausedUntil = Date.now() + 60000;
        warn('Eating does not work right now, trying again in a minute');
      });
      // The plugin emits eatFinish after failures too
      b.autoEat.on('eatFinish', (o) => {
        meal = null;
        if (failed) return;
        failures = 0;
        log(`Finished eating ${o.food.name}`);
      });

      // While a menu is open, taking food would click on the things in that menu
      b.on('physicsTick', () => {
        if (!b.currentWindow && Date.now() >= pausedUntil) b.autoEat.statusCheck();
      });
      b._client.on('open_window', () => {
        if (!meal) return;
        meal.equipOldItem = false;
        b.autoEat.cancelEat();
      });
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
  let alerted = false;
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
          if (!alerted) alert('warning', 'The bot is hungry', `Food level is ${b.food} of 20 and it has nothing to eat.`);
          alerted = true;
        }
      } else if (b.food >= cfg.eatBelowFood) {
        alerted = false;
      }
      wasEating = b.autoEat.isEating;
    },
    () => 60000,
    'hunger check'
  );
}

// --------------------------------------------------------------- menus

/** An open menu blocks eating and armor, and nobody is there to use it. */
function closeMenus(session) {
  const b = session.bot;
  let menu = null;
  let since = 0;
  session.timers.loop(
    () => {
      if (b.currentWindow !== menu) {
        menu = b.currentWindow;
        since = Date.now();
      } else if (menu && Date.now() - since >= MENU_MS) {
        b.closeWindow(menu);
        log('Closed a menu that the server opened');
      }
    },
    () => 1000,
    'menu check'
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
  lastProblem = null;
  session.onlineSince = Date.now();
  const announce = () => {
    wasOnline = true;
    alert('good', 'The bot is online');
  };
  // A server that kicks right after every login must not cause endless alerts and quick rejoins
  const unstable = shortSessions >= 2;
  if (!unstable) announce();
  session.timers.after(() => {
    if (unstable) announce();
    shortSessions = 0;
    failedTries = 0;
    delayMs = cfg.reconnectDelayMs;
  }, STABLE_MS);
  log('Logged in. Starting rotation, anti-AFK and TPA features');
  startRotation(session);
  antiAfk.start(session.bot);
  tpa.onLogin();
  gear.run(session);
  runSchedule(schedule, session);
}

function sendLogin(session) {
  if (session !== current || session.loginSent) return;
  if (!cfg.password) {
    // Not every server has /login
    if (!session.loggedIn) log('No PASSWORD is set, so no /login was sent');
    markLoggedIn(session);
    return;
  }
  session.loginSent = true;
  session.bot.chat(`/login ${cfg.password}`);
  log('Login command sent');
  session.timers.after(() => markLoggedIn(session), LOGIN_DONE_DELAY_MS);
}

function sendRegister(session, prompt = '') {
  if (session !== current || session.registerSent) return;
  if (!cfg.password) {
    sendLogin(session);
    return;
  }
  if (REGISTER_EMAIL.test(prompt)) {
    session.registerSent = true;
    warn('The server wants an email address to register. Join once yourself with the bot name and register it.');
    alert('bad', 'The server wants an email to register', `Join the server once yourself as ${cfg.username}, register with the bot's password and your email, then start the bot again.`);
    return;
  }
  session.registerSent = true;
  session.registerPrompt = prompt;
  session.bot.chat(REGISTER_ONCE.test(prompt) ? `/register ${cfg.password}` : `/register ${cfg.password} ${cfg.password}`);
  log('Register command sent (the server asked to register)');
  session.timers.after(() => markLoggedIn(session), LOGIN_DONE_DELAY_MS);
}

/** Reacts to the server's login and register prompts. Each command is sent only once per session. */
function onLoginMessage(session, text) {
  if (session.authenticated || (session.onlineSince && Date.now() - session.onlineSince > 60000)) return;
  const tried = session.loginSent || session.registerSent;
  const captcha = CAPTCHA.exec(text);
  if (captcha && session.captcha !== captcha[1]) {
    // Type the code, then the login or register again, because the first one did not count
    session.captcha = captcha[1];
    session.bot.chat(`/captcha ${captcha[1]}`);
    log('Captcha code sent');
    session.timers.after(() => {
      if (session !== current || session.authenticated || !tried) return;
      const wasRegister = session.registerSent && !session.loginSent;
      session.loginSent = false;
      session.registerSent = false;
      if (wasRegister) sendRegister(session, session.registerPrompt);
      else sendLogin(session);
    }, 1500);
  } else if (tried && LOGIN_SUCCESS.test(text)) {
    session.authenticated = true;
    markLoggedIn(session);
  } else if (tried && WRONG_PASSWORD.test(text)) {
    if (!session.wrongPassword) {
      warn('The server says the password is wrong. Check PASSWORD.');
      alert('bad', 'The server says the password is wrong', 'Check the password in the settings.');
    }
    session.wrongPassword = true;
  } else if (!session.loginSent && LOGIN_PROMPT.test(text)) sendLogin(session);
  else if (!session.registerSent && REGISTER_PROMPT.test(text)) sendRegister(session, text);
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
  // mineflayer stops its own timers on this event. Without it every old bot stays in memory.
  try {
    b.emit('end', 'cleanup');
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
  lastProblem = explain(String(reason));
  // One alert when the connection is lost and one if it stays down, not one per attempt
  failedTries += 1;
  if (session && session.onlineSince) shortSessions = Date.now() - session.onlineSince < STABLE_MS ? shortSessions + 1 : 0;
  if (wasOnline) alert('bad', 'The bot was disconnected', `${reason}\nIt is trying to reconnect.`);
  else if (failedTries === 5) alert('bad', 'The bot cannot stay connected', `5 attempts failed. Last reason: ${reason}`);
  wasOnline = false;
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
  nextConnectAt = Date.now() + wait;
  delayMs = Math.min(delayMs * 2, MAX_DELAY_MS); // exponential backoff, max 60s
}

function connect() {
  reconnectTimer = null;
  nextConnectAt = null;
  away = null;
  reconnecting = false;
  if (stopped) return;

  log(`Connecting to ${cfg.host}:${cfg.port} as ${cfg.username} (auth: ${cfg.auth})...`);

  const options = { host: cfg.host, port: cfg.port, username: cfg.username, auth: cfg.auth };
  if (cfg.version) options.version = cfg.version;
  let signingIn = false;
  options.onMsaCode = (data) => {
    signingIn = true;
    log(`Microsoft sign-in: open ${data.verification_uri} and enter the code ${data.user_code}`);
  };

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
    onlineSince: null,
  };
  current = session;

  const send = b._client.write;
  b._client.write = function write(name, params) {
    if (this.state === 'configuration' && PLAY_ONLY.has(name)) return;
    send.call(this, name, params);
  };

  setupAutoEat(session);
  setupResourcePack(session);
  closeMenus(session);
  safety.setupRespawn(session);
  safety.setupDanger(session, leaveBecauseOfDanger);
  b.on('death', () => (totalDeaths += 1));

  // A slow or overloaded server can leave the connection stuck in the login step forever.
  // If we have not spawned after 60 seconds, give up and reconnect.
  const giveUp = () => {
    if (!session.spawned) scheduleReconnect('no spawn within 60 seconds (server too slow?)', session);
  };
  session.timers.after(() => {
    // Signing in to Microsoft for the first time takes a person a few minutes
    if (signingIn && !session.spawned) session.timers.after(giveUp, 14 * 60000);
    else giveUp();
  }, 60000);

  b.once('spawn', () => {
    session.spawned = true;
    log(`Spawned in the world as ${b.username}`);
    tpa.start(b); // starts listening; nothing is sent until login is done
    if (session.loggedIn) tpa.onLogin(); // some servers ask for the login before the bot is in the world
    session.timers.after(() => {
      if (!session.registerSent) sendLogin(session);
    }, cfg.loginDelayMs);
  });

  b.on('messagestr', (message, position) => {
    try {
      if (position !== 'game_info') hub.add('chat', String(message).replace(/\u00a7[0-9a-fk-orx]/gi, ''));
      // Players can write anything, so only messages from the server count
      if (fromServer(b, position)) onLoginMessage(session, String(message));
    } catch (e) {
      warn(`Login handler error: ${e.message}`);
    }
  });

  // Some login plugins show the prompt only as big text on the screen
  b.on('title', (title) => {
    try {
      const said = typeof title === 'string' ? title : JSON.stringify(title);
      onLoginMessage(session, String(said).replace(/\u00a7[0-9a-fk-orx]/gi, ''));
    } catch (e) {
      warn(`Login handler error: ${e.message}`);
    }
  });

  b.on('kicked', (reason) => scheduleReconnect(`kicked: ${fmtReason(reason, b.registry)}`, session));
  b.on('end', (reason) => scheduleReconnect(`connection ended${reason ? `: ${fmtReason(reason, b.registry)}` : ''}`, session));
  b.on('error', (err) => {
    const problem = (err && (err.message || err.code)) || err;
    error(`Bot error: ${problem}`);
    scheduleReconnect(`error: ${problem}`, session);
  });
}

function start() {
  stopped = false;
  connect();
}

/** Leaves the server now. Nothing reconnects until connect() is called again. */
function disconnectNow(reason) {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  nextConnectAt = null;
  reconnecting = false;
  wasOnline = false;
  if (!current) return;
  const session = current;
  current = null;
  try {
    session.bot.quit(reason);
  } catch (_) {
    /* ignore */
  }
  cleanup(session);
}

function leaveBecauseOfDanger(reason) {
  if (stopped || !current) return;
  const minutes = cfg.dangerRejoinMin;
  const plan = minutes > 0 ? `It comes back in ${minutes} minute(s).` : 'It stays offline until you start it again.';
  warn(`Danger: ${reason}. Leaving the server. ${plan}`);
  alert('bad', 'The bot left because of danger', `${reason}. ${plan}`);
  disconnectNow('danger');
  away = reason;
  if (minutes > 0) {
    const wait = minutes * 60000;
    nextConnectAt = Date.now() + wait;
    reconnectTimer = setTimeout(connect, wait);
  }
}

// --------------------------------- used by the dashboard and Discord
// These return a message when something is not possible, otherwise nothing.

function pause(source = 'the dashboard') {
  if (stopped) return 'The bot is already stopped';
  log(`Stopped from ${source}`);
  stopped = true;
  disconnectNow('stopped');
  away = null;
  alert('info', 'The bot was stopped', `Stopped from ${source}.`);
  return undefined;
}

/** Starts a stopped bot, or skips the waiting time before the next attempt. */
function resume(source = 'the dashboard') {
  if (current) return 'The bot is already running';
  log(`Started from ${source}`);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  delayMs = cfg.reconnectDelayMs;
  failedTries = 0;
  shortSessions = 0;
  start();
  return undefined;
}

function say(value, source = 'the dashboard') {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u00a7]+/g, ' ').trim() : '';
  if (!text) return 'Write a message first';
  if (text.length > 256) return 'The message is too long (256 characters at most)';
  if (!current || !current.loggedIn) return 'The bot is not online';
  current.bot.chat(text);
  log(`Sent from ${source}: ${text}`);
  return undefined;
}

function getPhase() {
  if (stopped) return 'stopped';
  if (away) return 'danger';
  if (!current) return 'waiting';
  const b = current.bot;
  if (!current.loggedIn) return 'joining';
  if (!b.isAlive) return 'dead';
  if (b.autoEat && b.autoEat.isEating) return 'eating';
  if (b.food < cfg.eatBelowFood) return 'hungry';
  return 'online';
}

function getState() {
  const b = current && current.spawned ? current.bot : null;
  const pos = b && b.entity ? b.entity.position : null;
  return {
    phase: getPhase(),
    name: cfg.username,
    server: `${cfg.host}${cfg.port === 25565 ? '' : `:${cfg.port}`}`,
    reason: away && hub.redact(away),
    problem: lastProblem && hub.redact(lastProblem),
    nextConnectAt,
    onlineSince: current ? current.onlineSince : null,
    deaths: totalDeaths,
    health: b ? b.health : null,
    food: b ? b.food : null,
    ping: b && b.player ? b.player.ping : null,
    level: b && b.experience ? b.experience.level : null,
    players: b ? Object.keys(b.players).length : null,
    position: pos ? [pos.x, pos.y, pos.z].map(Math.floor) : null,
    dimension: b && b.game ? b.game.dimension : null,
    items: b && b.inventory ? b.inventory.items().map((i) => ({ name: i.displayName, count: i.count })) : [],
    settings: {
      discord: Boolean(cfg.discordWebhook),
      discordControl: Boolean(cfg.discordBotToken && cfg.discordAllowedUsers.length),
      schedule: schedule.list().map((j) => ({ ...j, label: hub.redact(j.label) })),
      armor: cfg.autoArmor,
      totem: cfg.autoTotem,
      respawnCommands: cfg.respawnCommands.map(hub.redact),
      dangerHealth: cfg.dangerHealth,
      dangerPlayerRadius: cfg.dangerPlayerRadius,
      dangerRejoinMin: cfg.dangerRejoinMin,
      eatBelow: cfg.eatBelowFood,
      tpaPlayer: cfg.tpaPlayer,
      tpaAccept: cfg.tpaAcceptEnabled ? cfg.tpaAcceptWhitelist : [],
    },
  };
}

function shutdown(code = 0) {
  log(code === 0 ? 'Shutting down...' : 'Restarting with the new settings...');
  stopped = true;
  disconnectNow('shutdown');
  setTimeout(() => process.exit(code), 300);
}

module.exports = { start, shutdown, pause, resume, say, getState };
