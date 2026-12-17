'use strict';

const { warn } = require('./log');

/** Random integer between min and max (inclusive). */
const rand = (min, max) => Math.floor(min + Math.random() * (max - min + 1));

/** Adds +/- pct random jitter (default 20%) to a number of milliseconds. */
const jitter = (ms, pct = 0.2) => Math.max(0, Math.round(ms * (1 + (Math.random() * 2 - 1) * pct)));

const MAX_TIMEOUT_MS = 2147483647; // Node runs anything longer immediately

/**
 * A group of timers that can all be cleared at once.
 * Once clear() is called the group is dead and schedules nothing new,
 * so a finished session can never leave a duplicate loop behind.
 */
class Timers {
  constructor() {
    this.handles = new Set();
    this.active = true;
  }

  after(fn, ms) {
    if (!this.active) return null;
    const handle = setTimeout(() => {
      this.handles.delete(handle);
      if (this.active) fn();
    }, Math.min(ms, MAX_TIMEOUT_MS));
    this.handles.add(handle);
    return handle;
  }

  cancel(handle) {
    if (!handle) return;
    clearTimeout(handle);
    this.handles.delete(handle);
  }

  /** Runs fn repeatedly; getMs() is called before every run so the delay can be random. */
  loop(fn, getMs, name = 'task') {
    const tick = () => {
      if (!this.active) return;
      this.after(() => {
        Promise.resolve()
          .then(fn)
          .catch((e) => warn(`${name} failed: ${e && e.message}`));
        tick();
      }, getMs());
    };
    tick();
  }

  clear() {
    this.active = false;
    for (const handle of this.handles) clearTimeout(handle);
    this.handles.clear();
  }
}

/** True for messages from the server itself. Before 1.19 they cannot be told apart from player chat. */
function fromServer(bot, position) {
  if (position === 'system' || position === 'game_info') return true;
  try {
    return position === 'chat' && bot.registry.isOlderThan('1.19');
  } catch (_) {
    return false;
  }
}

module.exports = { rand, jitter, fromServer, Timers };
