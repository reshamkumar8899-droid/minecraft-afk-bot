'use strict';

/**
 * Keeps the latest activity and chat lines in memory and tells listeners (the dashboard) about new ones.
 * Must not require config or log: both of them use this file.
 */

const { EventEmitter } = require('node:events');

const MAX_LINES = 150;
const hub = new EventEmitter();
hub.setMaxListeners(50);

const history = { log: [], chat: [] };
let nextId = 1;
let secrets = [];

const redact = (text) => secrets.reduce((t, s) => t.split(s).join('********'), String(text));

/** Values that must never show up in the dashboard, in alerts or in the window. */
hub.setSecrets = (list) => {
  const used = list.filter((s) => s && s.length >= 3);
  // Kick reasons are shown as JSON, where quotes and backslashes look different
  const escaped = used.map((s) => JSON.stringify(s).slice(1, -1));
  // Longest first, so that no part of a longer one is left over
  secrets = [...new Set([...used, ...escaped])].sort((a, b) => b.length - a.length);
};
hub.redact = redact;
hub.history = history;

/** kind is "log" or "chat" */
hub.add = (kind, text, extra = {}) => {
  if (kind === 'log' && /^\[(anti-afk|tpa-debug)\]/.test(text)) return; // routine lines would push out the useful ones
  const line = { id: nextId++, at: Date.now(), text: redact(text).slice(0, 500), ...extra };
  history[kind].push(line);
  if (history[kind].length > MAX_LINES) history[kind].shift();
  hub.emit(kind, line);
};

module.exports = hub;
