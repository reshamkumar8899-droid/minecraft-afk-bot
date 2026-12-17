'use strict';

/**
 *  - respawn actions: after dying, run commands such as "/home afk" to get back
 *  - danger logout: leave the server when health drops low or an unknown player comes close
 */

const cfg = require('./config');
const { log, warn } = require('./log');
const { alert } = require('./notify');

const DEATH_WINDOW_MS = 10 * 60 * 1000;
const MAX_DEATHS = 3;

let deathTimes = []; // survives reconnects on purpose

const trusted = new Set([...cfg.dangerTrusted, ...cfg.tpaAcceptWhitelist, cfg.tpaPlayer].filter(Boolean).map((n) => n.toLowerCase()));

/** Plugin NPCs (Citizens) look like players but use version 2 ids. */
const isNpc = (entity) => typeof entity.uuid === 'string' && entity.uuid[14] === '2';

function setupRespawn(session) {
  const b = session.bot;
  let died = false;
  let next = null;

  b.on('death', () => {
    died = true;
    session.timers.cancel(next); // the commands start again after the next respawn
    const now = Date.now();
    deathTimes = deathTimes.filter((t) => now - t < DEATH_WINDOW_MS);
    deathTimes.push(now);
    warn('The bot died');
    alert('bad', 'The bot died', cfg.respawnCommands.length ? `After respawning it runs: ${cfg.respawnCommands.join(', ')}` : '');
  });

  b.on('spawn', () => {
    if (!died) return;
    died = false;
    log('Respawned');
    if (cfg.respawnCommands.length === 0) return;
    if (deathTimes.length >= MAX_DEATHS) {
      warn(`Died ${deathTimes.length} times in 10 minutes, not running the respawn commands again`);
      alert('bad', 'The bot keeps dying', 'It stays at the respawn point, because its usual spot looks unsafe.');
      return;
    }
    const run = (i, ms) => {
      next = session.timers.after(() => {
        if (!b.isAlive) return;
        if (!session.loggedIn) {
          run(i, 1000); // the bot was already dead when it joined
          return;
        }
        b.chat(cfg.respawnCommands[i]);
        log(`Respawn command sent: ${cfg.respawnCommands[i]}`);
        if (i + 1 < cfg.respawnCommands.length) run(i + 1, 2000);
      }, ms);
    };
    run(0, cfg.respawnDelayMs);
  });
}

function setupDanger(session, leave) {
  const b = session.bot;

  if (cfg.dangerHealth > 0) {
    let last = null;
    b.on('health', () => {
      const health = b.health;
      const dropped = last !== null && health < last;
      last = health;
      // Only react to damage taken now, so the bot can come back while its health is still low
      if (!session.loggedIn || !dropped || health <= 0 || health > cfg.dangerHealth) return;
      leave(`Health dropped to ${Math.round(health * 10) / 10} of 20`);
    });
  }

  if (cfg.dangerPlayerRadius > 0) {
    session.timers.loop(
      () => {
        if (!session.loggedIn || !b.entity) return;
        for (const e of Object.values(b.entities)) {
          if (e.type !== 'player' || e === b.entity || !e.username || isNpc(e)) continue;
          if (trusted.has(e.username.toLowerCase())) continue;
          const distance = e.position.distanceTo(b.entity.position);
          if (distance <= cfg.dangerPlayerRadius) {
            leave(`${e.username} came within ${Math.ceil(distance)} blocks`);
            return;
          }
        }
      },
      () => 1000,
      'player check'
    );
  }
}

module.exports = { setupRespawn, setupDanger };
