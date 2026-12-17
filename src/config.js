'use strict';

const fileEnv = require('dotenv').config().parsed || {};
const { warn, error } = require('./log');
const hub = require('./hub');

const env = process.env;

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
// overrides existing variables, so the value written in .env has to win for this one setting.
const username = (str('MC_USERNAME') || fileEnv.USERNAME || str('USERNAME')).trim();

const missing = ['HOST', 'PASSWORD'].filter((k) => !str(k));
if (!username) missing.push('USERNAME');
if (missing.length) {
  error(`Missing required setting(s): ${missing.join(', ')}. Add them to your .env file or your host's Variables tab.`);
  process.exit(1);
}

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

hub.setSecrets([str('PASSWORD'), discordWebhook, str('DISCORD_BOT_TOKEN'), str('DASHBOARD_PASSWORD')]);

let swingMinMs = num('ANTI_AFK_SWING_MIN_MS', 20000);
let swingMaxMs = num('ANTI_AFK_SWING_MAX_MS', 45000);
if (swingMinMs > swingMaxMs) [swingMinMs, swingMaxMs] = [swingMaxMs, swingMinMs];

module.exports = {
  // Connection. MC_PORT is preferred because some hosts (e.g. Railway) may set their own PORT variable.
  host: str('HOST'),
  port: Math.round(num('MC_PORT', num('PORT', 25565))),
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
  discordAllowedUsers: list('DISCORD_ALLOWED_USERS', ','),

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
  dangerRejoinMin: num('DANGER_REJOIN_MIN', 10),

  // Dashboard
  dashboardEnabled: bool('DASHBOARD_ENABLED', true),
  dashboardHost: str('DASHBOARD_HOST') || '127.0.0.1',
  dashboardPort: Math.round(num('DASHBOARD_PORT', 3099)),
  dashboardPassword: str('DASHBOARD_PASSWORD'),
};
