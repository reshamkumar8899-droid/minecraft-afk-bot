'use strict';

/**
 * Anti-AFK actions that NEVER move the bot.
 * Only these are used: arm swing, a short sneak (in place), hotbar slot change,
 * and an optional chat command. No forward/back/left/right/jump/sprint, no pathfinding.
 */

const cfg = require('./config');
const { log } = require('./log');
const { rand, jitter, Timers } = require('./util');

let timers = null;
let activeBot = null;

const note = (msg) => {
  if (cfg.logAntiAfk) log(`[anti-afk] ${msg}`);
};

const isEating = (bot) => Boolean(bot.autoEat && bot.autoEat.isEating);

function start(bot) {
  stop();
  if (!cfg.antiAfkEnabled) {
    log('Anti-AFK is disabled (ANTI_AFK_ENABLED=false)');
    return;
  }

  activeBot = bot;
  timers = new Timers();
  const t = timers;

  // a. Arm swing
  t.loop(
    () => {
      if (isEating(bot)) return;
      bot.swingArm('right');
      note('arm swing');
    },
    () => jitter(rand(cfg.swingMinMs, cfg.swingMaxMs)),
    'arm swing'
  );

  // b. Sneak toggle (does not change position)
  if (cfg.antiAfkSneak) {
    t.loop(
      () => {
        if (isEating(bot)) return;
        bot.setControlState('sneak', true);
        note('sneak');
        t.after(() => {
          try {
            bot.setControlState('sneak', false);
          } catch (_) {
            /* bot may be gone */
          }
        }, rand(500, 1000));
      },
      () => jitter(rand(60000, 120000)),
      'sneak'
    );
  }

  // c. Hotbar slot switch, then restore
  if (cfg.antiAfkSlotSwitch) {
    t.loop(
      () => {
        if (isEating(bot)) return;
        const prev = typeof bot.quickBarSlot === 'number' ? bot.quickBarSlot : 0;
        let next = prev;
        while (next === prev) next = rand(0, 8);
        bot.setQuickBarSlot(next);
        note(`hotbar slot ${prev} -> ${next}`);
        t.after(() => {
          if (!isEating(bot)) bot.setQuickBarSlot(prev);
        }, rand(1000, 3000));
      },
      () => jitter(rand(120000, 300000)),
      'slot switch'
    );
  }

  // d. Optional harmless chat command (disabled unless ANTI_AFK_COMMAND is set)
  if (cfg.antiAfkCommand) {
    t.loop(
      () => {
        bot.chat(cfg.antiAfkCommand);
        note(`sent command ${cfg.antiAfkCommand}`);
      },
      () => jitter(cfg.antiAfkCommandMin * 60000),
      'anti-afk command'
    );
  }

  log('Anti-AFK started (no movement)');
}

function stop() {
  if (timers) {
    timers.clear();
    timers = null;
  }
  if (activeBot) {
    try {
      activeBot.setControlState('sneak', false);
    } catch (_) {
      /* ignore */
    }
    activeBot = null;
  }
}

module.exports = { start, stop };
