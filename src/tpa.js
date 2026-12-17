'use strict';

/**
 * TPA features (EssentialsX):
 *  - outgoing: send /tpa <TPA_PLAYER> once after login (optional retry)
 *  - auto-accept: send /tpaccept for whitelisted players (disabled by default)
 *  - chat patterns come from tpa-patterns.json and are validated at startup
 *
 * The bot never walks anywhere. Only the server's teleport moves it.
 */

const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { log, warn, error } = require('./log');
const { rand, Timers } = require('./util');

// ---------------------------------------------------------------- patterns

const DEFAULTS = {
  requests: [
    '^(\\w{3,16}) has requested to teleport to you',
    '^(\\w{3,16}) has requested that you teleport to them',
    '^(\\w{3,16}) wants to teleport to you',
    '^(\\w{3,16}) wants you to teleport to them',
  ],
  responses: {
    sent: ['^(?:teleport )?request sent to'],
    notFound: ['player not found', 'that player does not exist', 'no player found'],
    offline: ['is offline', 'is not online'],
    cooldown: ['cooldown', 'you must wait'],
    teleporting: ['^teleporting', 'teleportation will commence'],
  },
};

function compileList(list, label, { requireGroup = false, anchor = false } = {}) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(`"${label}" must be a non-empty array of regex strings`);
  }
  return list.map((src) => {
    if (typeof src !== 'string') throw new Error(`${label}: every pattern must be a string`);
    let source = src;
    if (anchor && !source.startsWith('^')) {
      warn(`Pattern ${JSON.stringify(src)} in "${label}" was not anchored with ^, adding it (anti-spoofing)`);
      source = `^(?:${source})`;
    }
    let re;
    try {
      re = new RegExp(source, 'i');
    } catch (e) {
      throw new Error(`${label}: invalid regex ${JSON.stringify(src)} (${e.message})`);
    }
    // number of capture groups = length of the match array of "(pattern)|" on '' minus 1
    if (requireGroup && new RegExp(`${source}|`).exec('').length < 2) {
      throw new Error(`${label}: pattern ${JSON.stringify(src)} needs a capture group (\\\\w{3,16}) for the player name`);
    }
    return re;
  });
}

function build(raw) {
  const requests = compileList(raw.requests, 'requests', { requireGroup: true, anchor: true });
  const responses = {};
  for (const key of Object.keys(DEFAULTS.responses)) {
    responses[key] = compileList(raw.responses[key], `responses.${key}`);
  }
  return { requests, responses };
}

function loadPatterns() {
  const file = path.isAbsolute(cfg.tpaPatternsFile)
    ? cfg.tpaPatternsFile
    : path.resolve(__dirname, '..', cfg.tpaPatternsFile);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const built = build({
      requests: parsed.requests,
      responses: { ...DEFAULTS.responses, ...(parsed.responses || {}) },
    });
    log(`TPA patterns loaded from ${file}`);
    return built;
  } catch (e) {
    error(`TPA patterns problem (${file}): ${e.message}. Using the built-in default patterns instead.`);
    return build(DEFAULTS);
  }
}

// ------------------------------------------------------------------- state

let patterns = null;
let bot = null;
let timers = null;
let ready = false; // true once login is done
let teleported = false;
let awaitingReply = false;
let attempts = 0;
let startPos = null;
let retryTimer = null;
let warnedWhitelist = false;

// These survive reconnects on purpose (rate limit and dedupe must not reset)
let acceptTimes = [];
const lastSeen = new Map();
const whitelist = new Set(cfg.tpaAcceptWhitelist.map((n) => n.toLowerCase()));

const validPlayer = /^[\w.]{1,20}$/;

const clean = (text) =>
  String(text)
    .replace(/\u00a7[0-9a-fk-orx]/gi, '') // Minecraft colour codes
    .replace(/\s+/g, ' ')
    .trim();

const matchAny = (list, text) => list.some((re) => re.test(text));

/**
 * Only server/system messages are trusted. On 1.19+ player chat arrives as "chat" and
 * server messages as "system". Before 1.19 everything is "chat", so there we also accept
 * "chat" but rely on the ^ anchored patterns (player chat is always prefixed, e.g. "<Name> ...").
 */
function trustedPosition(position) {
  if (position === 'system' || position === 'game_info') return true;
  if (position === 'chat') {
    try {
      return bot.registry.isOlderThan('1.19');
    } catch (_) {
      return false;
    }
  }
  return false;
}

// ---------------------------------------------------------------- outgoing

function onTeleported(why) {
  if (teleported) return;
  teleported = true;
  awaitingReply = false;
  if (timers) timers.cancel(retryTimer);
  log(`TPA: teleport detected (${why}), no more /tpa will be sent`);
}

function sendTpa() {
  if (!ready || teleported || !bot) return;
  attempts += 1;
  if (!startPos && bot.entity) startPos = bot.entity.position.clone();
  awaitingReply = true;
  bot.chat(`/tpa ${cfg.tpaPlayer}`);
  log(`TPA: sent /tpa ${cfg.tpaPlayer} (attempt ${attempts}/${1 + cfg.tpaMaxRetries})`);

  if (cfg.tpaRetry && attempts < 1 + cfg.tpaMaxRetries) {
    retryTimer = timers.after(sendTpa, cfg.tpaRetryIntervalSec * 1000);
  }
}

function handleResponse(text, position) {
  if (!trustedPosition(position)) return;
  const r = patterns.responses;
  if (matchAny(r.teleporting, text)) return onTeleported('server message');
  if (matchAny(r.sent, text)) return log('TPA: request sent, waiting for the player to type /tpaccept');
  if (matchAny(r.notFound, text)) return warn('TPA: player not found');
  if (matchAny(r.offline, text)) return warn('TPA: player is offline');
  if (matchAny(r.cooldown, text)) return warn('TPA: teleport cooldown is active');
  return undefined;
}

// ------------------------------------------------------------- auto-accept

function handleRequest(name, position) {
  if (!cfg.tpaAcceptEnabled || !ready) return;

  if (!trustedPosition(position)) {
    log('TPA ignored: not a system message');
    return;
  }
  if (whitelist.size === 0) {
    log(`TPA ignored: ${name} (whitelist is empty)`);
    return;
  }
  const key = name.toLowerCase();
  if (!whitelist.has(key)) {
    log(`TPA ignored: ${name} not in whitelist`);
    return;
  }

  const now = Date.now();
  if (lastSeen.has(key) && now - lastSeen.get(key) < 10000) {
    log(`TPA ignored: duplicate request from ${name}`);
    return;
  }
  lastSeen.set(key, now);

  acceptTimes = acceptTimes.filter((t) => now - t < 3600000);
  if (acceptTimes.length >= cfg.tpaAcceptMaxPerHour) {
    log('TPA ignored: rate limit');
    return;
  }
  acceptTimes.push(now);

  const owner = bot;
  timers.after(() => {
    if (!ready || bot !== owner) return;
    // Naming the player matters: a plain /tpaccept accepts the newest request, which could be
    // from a stranger who asked right after the trusted player.
    owner.chat(`/tpaccept ${name}`);
    log(`TPA accepted: ${name}`);
  }, rand(1000, 3000));
}

// -------------------------------------------------------------- listeners

function onMessage(msg, position) {
  try {
    const text = clean(msg);
    if (!text) return;
    if (cfg.tpaDebugChat) log(`[tpa-debug] position=${position} text=${JSON.stringify(text)}`);

    for (const re of patterns.requests) {
      const m = re.exec(text);
      if (m && m[1]) {
        handleRequest(m[1], position);
        return;
      }
    }
    if (awaitingReply) handleResponse(text, position);
  } catch (e) {
    warn(`TPA message handler error: ${e.message}`);
  }
}

function onForcedMove() {
  if (!startPos || teleported || !bot || !bot.entity) return;
  if (bot.entity.position.distanceTo(startPos) > 5) onTeleported('position changed');
}

// ---------------------------------------------------------------- public

/** Call on spawn: starts listening (so TPA_DEBUG_CHAT can show everything). Nothing is sent yet. */
function start(b) {
  stop();
  if (!patterns) patterns = loadPatterns();

  if (cfg.tpaAcceptEnabled && !warnedWhitelist) {
    warnedWhitelist = true;
    if (whitelist.size === 0) warn('TPA auto-accept is enabled but the whitelist is empty: nobody will be accepted');
    if (whitelist.size > 3) warn("Large whitelist: every listed player can teleport to the bot's location.");
  }

  bot = b;
  timers = new Timers();
  ready = false;
  teleported = false;
  awaitingReply = false;
  attempts = 0;
  startPos = null;
  retryTimer = null;

  bot.on('messagestr', onMessage);
  bot.on('forcedMove', onForcedMove);
}

/** Call once the bot is logged in: auto-accept becomes active and the outgoing /tpa is scheduled. */
function onLogin() {
  if (!bot || ready) return;
  ready = true;

  if (!cfg.tpaPlayer) return;
  if (!validPlayer.test(cfg.tpaPlayer)) {
    warn(`TPA_PLAYER "${cfg.tpaPlayer}" is not a valid player name, outgoing /tpa disabled`);
    return;
  }
  timers.after(sendTpa, cfg.tpaDelayMs);
}

function stop() {
  if (bot) {
    bot.removeListener('messagestr', onMessage);
    bot.removeListener('forcedMove', onForcedMove);
  }
  if (timers) timers.clear();
  timers = null;
  bot = null;
  ready = false;
}

module.exports = { start, onLogin, stop };
