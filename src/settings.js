'use strict';

/** Reads and writes the .env file for the settings page. Comments and other lines in the file stay as they are. */

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const FILE = path.resolve(process.cwd(), '.env');
const EXAMPLE = path.resolve(__dirname, '..', '.env.example');

const text = (max = 200) => (v) => (v.length <= max ? null : 'is too long');
const number = (min, max) => (v) => (v === '' || (/^\d+(\.\d+)?$/.test(v) && v >= min && v <= max) ? null : `must be a number from ${min} to ${max}`);
const names = (v) => (v === '' || v.split(',').every((n) => /^[\w.]{1,20}$/.test(n.trim())) ? null : 'must be player names separated by commas');

const commas = (v) => v.split(',').map((x) => x.trim()).filter(Boolean).join(',');

/** Everything the page can change. Secrets are never sent to the page, only whether they are set. */
const FIELDS = {
  HOST: { label: 'Server address', check: (v) => (/^[\w.-]+$/.test(v) || /^(\[[\da-f:]+\]|[\da-f]*:[\da-f]*:[\da-f:]*)$/i.test(v) ? null : 'is not valid, it looks like play.example.com') },
  MC_PORT: { label: 'Port', check: (v) => (v === '' || (/^\d+$/.test(v) && v >= 1 && v <= 65535) ? null : 'must be a number from 1 to 65535') },
  USERNAME: { label: 'Bot name', check: (v) => (v && v.length <= 100 && !/\s/.test(v) ? null : 'is needed and cannot have spaces') },
  AUTH: { label: 'Account type', check: (v) => (['offline', 'microsoft'].includes(v) ? null : 'must be offline or microsoft') },
  PASSWORD: { label: 'Password', secret: true, check: text() },
  EAT_BELOW_FOOD: { label: 'Eat when food is below', check: number(0, 20) },
  DANGER_HEALTH: { label: 'Leave when health is this low', check: number(0, 19) },
  DANGER_PLAYER_RADIUS: { label: 'Leave when a stranger is this close', check: number(0, 100) },
  DANGER_TRUSTED_PLAYERS: { label: 'Friends it can trust', clean: commas, check: names },
  DANGER_REJOIN_MIN: { label: 'Minutes before it comes back', check: number(0, 1440) },
  RESPAWN_COMMANDS: { label: 'After dying, run', check: text(500) },
  SCHEDULED_COMMANDS: { label: 'Run at set times', check: text(1000) },
  TPA_PLAYER: { label: 'Teleport to this player after joining', check: (v) => (/^[\w.]{0,20}$/.test(v) ? null : 'must be one player name') },
  TPA_ACCEPT_WHITELIST: { label: 'Accept teleports from', clean: commas, check: names },
  DISCORD_WEBHOOK_URL: {
    label: 'Webhook link for alerts',
    secret: true,
    check: (v) => (v === '' || /^https:\/\/(\w+\.)?discord(app)?\.com\/api\/webhooks\/\S+$/.test(v) ? null : 'is not a Discord webhook link'),
  },
  DISCORD_BOT_TOKEN: { label: 'Bot token for control', secret: true, check: text() },
  DISCORD_ALLOWED_USERS: { label: 'Discord user IDs that can control it', clean: (v) => commas(v.replace(/\s+/g, ',')), check: (v) => (/^[\d,]*$/.test(v) ? null : 'must be numbers separated by commas') },
};

const readFile = () => {
  try {
    return fs.readFileSync(FILE, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
};

/** Puts quotes around a value when .env needs them. */
function quote(value) {
  if (/^[\w.,:/@*+=?&%-]*$/.test(value)) return value;
  for (const q of ["'", '`', '"']) if (!value.includes(q) && !(q === '"' && value.includes('\\'))) return q + value + q;
  return value;
}

/** Returns the new file content with the given values changed. */
function change(content, values) {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${quote(value)}`;
    const isKey = (l) => new RegExp(`^\\s*(export\\s+)?${key}\\s*=`).test(l);
    const at = lines.findIndex(isKey);
    if (at === -1) {
      if (lines.at(-1) === '') lines.pop();
      lines.push(line, '');
    } else {
      // dotenv uses the last line when a key is there twice, so keep only one
      lines[at] = line;
      for (let i = lines.length - 1; i > at; i--) if (isKey(lines[i])) lines.splice(i, 1);
    }
  }
  const result = lines.join(eol);
  const parsed = dotenv.parse(result);
  const before = dotenv.parse(content);
  for (const [key, value] of Object.entries(values)) {
    if ((parsed[key] || '') !== value) throw new Error(`${FIELDS[key] ? FIELDS[key].label : key} has characters that cannot be saved`);
  }
  for (const key of Object.keys(before)) {
    if (!(key in values) && parsed[key] !== before[key]) throw new Error('The .env file has an unusual format. Please change it by hand.');
  }
  return result;
}

function read(cfg) {
  const saved = dotenv.parse(readFile() || '');
  const values = {};
  const secrets = {};
  for (const [key, field] of Object.entries(FIELDS)) {
    if (field.secret) secrets[key] = Boolean(saved[key] && saved[key].trim());
    else values[key] = (saved[key] || '').trim();
  }
  // These have other names or defaults, so show what the bot really uses
  values.MC_PORT = cfg.port === 25565 ? '' : String(cfg.port);
  values.AUTH = cfg.auth;
  if (readFile() === null) values.USERNAME = '';
  else values.USERNAME = cfg.username;
  values.EAT_BELOW_FOOD = String(cfg.eatBelowFood);
  values.DANGER_HEALTH = String(cfg.dangerHealth);
  values.DANGER_PLAYER_RADIUS = String(cfg.dangerPlayerRadius);
  values.DANGER_REJOIN_MIN = String(cfg.dangerRejoinMin);
  if (!cfg.tpaAcceptEnabled) values.TPA_ACCEPT_WHITELIST = '';
  return { values, secrets };
}

/** Returns what is wrong with one value, or null. */
function problem(key, value) {
  const field = FIELDS[key];
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return `${field.label} is not valid`;
  const wrong = field.check(value);
  return wrong && `${field.label} ${wrong}`;
}

/** Checks and saves. Returns a message when something is wrong, otherwise nothing. */
function save(input, cfg) {
  const current = read(cfg).values;
  const values = {};
  for (const [key, field] of Object.entries(FIELDS)) {
    if (!Object.hasOwn(input, key)) continue;
    if (typeof input[key] !== 'string' || /[\u0000-\u001f\u007f]/.test(input[key])) return `${field.label} is not valid`;
    const typed = input[key].trim();
    // Leave what was not changed exactly as it is in the file, also when it is unusual or switched off
    if (typed === current[key] && !(typed === '' && ['HOST', 'USERNAME'].includes(key))) continue;
    const value = field.clean ? field.clean(typed) : typed;
    const wrong = problem(key, value);
    if (wrong) return wrong;
    values[key] = value;
  }

  const old = readFile();
  const content = old === null ? fs.readFileSync(EXAMPLE, 'utf8') : old;
  const before = dotenv.parse(content);
  if (old === null && !(values.HOST && values.USERNAME)) return 'Server address and bot name are needed';
  // The example file has example values that must not be used
  if (old === null) values.PASSWORD = values.PASSWORD || '';
  if ('MC_USERNAME' in before && values.USERNAME) values.MC_USERNAME = values.USERNAME;
  if (values.MC_PORT === '') values.MC_PORT = '25565';
  if ('TPA_ACCEPT_WHITELIST' in values) values.TPA_ACCEPT_ENABLED = values.TPA_ACCEPT_WHITELIST ? 'true' : 'false';

  let result;
  try {
    result = change(content, values);
  } catch (e) {
    return e.message;
  }
  // Write next to it and rename, so a crash can never leave half a file
  try {
    fs.writeFileSync(`${FILE}.tmp`, result, { mode: 0o600 });
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (e) {
    fs.rmSync(`${FILE}.tmp`, { force: true }); // it holds the password
    return `The .env file could not be saved (${e.code}). Close other programs that use it and check that it is not read-only`;
  }
  return undefined;
}

module.exports = { read, save, change, problem };
