'use strict';

const fileEnv = require('dotenv').config().parsed || {};
const { warn } = require('./log');
const hub = require('./hub');

const env = process.env;

// Hosting sites have no setup page. There, BOT_SETUP holds all settings in one code that the page made.
// A setting that is also given on its own wins.
if (env.BOT_SETUP) {
  try {
    const settings = JSON.parse(Buffer.from(env.BOT_SETUP.trim(), 'base64url').toString());
    for (const [key, value] of Object.entries(settings)) {
      if (/^[A-Z][A-Z_]*$/.test(key) && typeof value === 'string' && env[key] === undefined) env[key] = value;
    }
  } catch (_) {
    warn('BOT_SETUP cannot be read. Copy the code from the setup page again.');
  }
}

const str = (key, def = '') => (env[key] === undefined ? def : String(env[key]).trim());

// Numbers: empty or invalid values fall back to the default.
const num = (key, def) => {
  const raw = str(key);
  if (raw === '') return def;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    warn(`${key}="${raw}" is not a valid number, using default ${def}`);
    return def;
  }
  return n;
};

const port = (key, def) => {
  const n = Math.round(num(key, def));
  if (n <= 65535) return n;
  warn(`${key}=${n} is too high for a port, using default ${def}`);
  return def;
};

// Booleans: the string "false" must really mean false.
const bool = (key, def) => {
  const raw = str(key).toLowerCase();
  if (raw === '') return def;
  if (['true', '1', 'yes', 'on'].includes(raw)) return true;
  if (['false', '0', 'no', 'off'].includes(raw)) return false;
  warn(`${key}="${raw}" is not true/false, using default ${def}`);
  return def;
};

// Windows always sets its own USERNAME variable (the Windows account name) and dotenv never
// overrides existing variables. So .env wins here, and the variable itself is ignored on Windows.
const username = (str('MC_USERNAME') || fileEnv.USERNAME || (process.platform === 'win32' ? '' : str('USERNAME'))).trim();

const missing = ['HOST'].filter((k) => !str(k));
if (!username) missing.push('USERNAME');

let auth = str('AUTH', 'offline').toLowerCase();
if (!['offline', 'microsoft'].includes(auth)) {
  warn(`AUTH="${auth}" is not supported, using "offline"`);
  auth = 'offline';
}

const list = (key, separator) =>
  str(key)
    .split(separator)
    .map((s) => s.trim())
    .filter(Boolean);

// The link is a secret, so it is never printed, not even when it is wrong
let discordWebhook = str('DISCORD_WEBHOOK_URL');
if (discordWebhook && !/^(https:\/\/(\w+\.)?discord(app)?\.com\/api\/webhooks\/|http:\/\/127\.0\.0\.1:)/.test(discordWebhook)) {
  warn('DISCORD_WEBHOOK_URL is not a Discord webhook link, alerts are off');
  discordWebhook = '';
}

hub.setSecrets([str('BOT_SETUP'), str('PASSWORD'), discordWebhook, str('DISCORD_BOT_TOKEN'), str('DASHBOARD_PASSWORD')]);

const discordAllowedUsers = list('DISCORD_ALLOWED_USERS', /[\s,]+/).filter((id) => {
  if (/^\d+$/.test(id)) return true;
  warn(`DISCORD_ALLOWED_USERS: "${id}" is not a user ID. It must be a number, not a name.`);
  return false;
});

let swingMinMs = Math.max(1000, num('ANTI_AFK_SWING_MIN_MS', 20000));
let swingMaxMs = Math.max(1000, num('ANTI_AFK_SWING_MAX_MS', 45000));
if (swingMinMs > swingMaxMs) [swingMinMs, swingMaxMs] = [swingMaxMs, swingMinMs];

module.exports = {
  missing, // src/main.js decides what to do about it

  // Connection. Hosting sites (e.g. Railway) set PORT for their own use, so there only MC_PORT counts.
  host: str('HOST'),
  port: Math.round(num('MC_PORT', env.BOT_SETUP || env.RAILWAY_ENVIRONMENT ? 25565 : num('PORT', 25565))),
  username,
  auth,
  version: str('VERSION') || undefined, // empty string must become undefined (auto-detect)

  // Login
  password: str('PASSWORD'),
  loginDelayMs: num('LOGIN_DELAY_MS', 2000),

  // Resource pack
  acceptResourcePack: bool('ACCEPT_RESOURCE_PACK', true),

  // Auto eat
  eatBelowFood: num('EAT_BELOW_FOOD', 14),

  // Rotation / reconnect
  rotateIntervalMs: Math.max(500, num('ROTATE_INTERVAL_MS', 5000)),
  reconnectDelayMs: Math.max(1000, num('RECONNECT_DELAY_MS', 5000)),

  // Anti-AFK
  antiAfkEnabled: bool('ANTI_AFK_ENABLED', true),
  swingMinMs,
  swingMaxMs,
  antiAfkSneak: bool('ANTI_AFK_SNEAK', true),
  antiAfkSlotSwitch: bool('ANTI_AFK_SLOT_SWITCH', true),
  antiAfkCommand: str('ANTI_AFK_COMMAND'),
  antiAfkCommandMin: Math.max(1, num('ANTI_AFK_COMMAND_INTERVAL_MIN', 10)),
  logAntiAfk: bool('LOG_ANTI_AFK', true),

  // TPA (outgoing)
  tpaPlayer: str('TPA_PLAYER'),
  tpaDelayMs: num('TPA_DELAY_MS', 5000),
  tpaRetry: bool('TPA_RETRY', false),
  tpaRetryIntervalSec: Math.max(5, num('TPA_RETRY_INTERVAL_SEC', 60)),
  tpaMaxRetries: Math.round(num('TPA_MAX_RETRIES', 3)),

  // TPA (auto-accept)
  tpaAcceptEnabled: bool('TPA_ACCEPT_ENABLED', false),
  tpaAcceptWhitelist: list('TPA_ACCEPT_WHITELIST', ','),
  tpaAcceptMaxPerHour: Math.round(num('TPA_ACCEPT_MAX_PER_HOUR', 10)),
  tpaPatternsFile: str('TPA_PATTERNS_FILE', './tpa-patterns.json'),
  tpaDebugChat: bool('TPA_DEBUG_CHAT', false),

  // Discord alerts
  discordWebhook,

  // Discord control
  discordBotToken: str('DISCORD_BOT_TOKEN'),
  discordAllowedUsers,

  // Scheduled commands and gear
  scheduledCommands: list('SCHEDULED_COMMANDS', ';'),
  autoArmor: bool('AUTO_ARMOR', true),
  autoTotem: bool('AUTO_TOTEM', true),

  // After dying
  respawnCommands: list('RESPAWN_COMMANDS', ';'),
  respawnDelayMs: num('RESPAWN_DELAY_MS', 3000),

  // Danger logout (0 = off)
  dangerHealth: Math.min(19, num('DANGER_HEALTH', 6)),
  dangerPlayerRadius: num('DANGER_PLAYER_RADIUS', 0),
  dangerTrusted: list('DANGER_TRUSTED_PLAYERS', ','),
  dangerRejoinMin: Math.min(35000, num('DANGER_REJOIN_MIN', 10)), // timers cannot wait longer than 24 days

  // Dashboard
  dashboardEnabled: bool('DASHBOARD_ENABLED', true),
  dashboardHost: str('DASHBOARD_HOST') || '127.0.0.1',
  dashboardPort: port('DASHBOARD_PORT', 3099),
  dashboardPassword: str('DASHBOARD_PASSWORD'),
};
