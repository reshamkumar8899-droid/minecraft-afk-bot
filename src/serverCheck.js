'use strict';

/** Asks a Minecraft server if it is awake, like the server list in the game does. Nobody joins. */

const mc = require('minecraft-protocol');
const settings = require('./settings');

const LIMIT_MS = 8000;

/** Returns a message when the address is wrong, otherwise { state: awake | asleep | unknown, players, max }. */
async function check({ HOST, MC_PORT = '' }) {
  const problem = settings.problem('HOST', HOST) || settings.problem('MC_PORT', String(MC_PORT));
  if (problem) return problem;
  let timer;
  try {
    const answer = await Promise.race([
      mc.ping({ host: HOST, port: Number(MC_PORT) || 25565, closeTimeout: LIMIT_MS, noPongTimeout: 1000 }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('no answer')), LIMIT_MS);
      }),
    ]);
    const { players = {}, version = {} } = answer;
    // Some free server hosts answer for a server that is turned off
    if (/offline/i.test(String(version.name))) return { state: 'asleep' };
    return { state: 'awake', players: Number(players.online) || 0, max: Number(players.max) || 0 };
  } catch (e) {
    return { state: ['ENOTFOUND', 'ENODATA'].includes(e.code) ? 'unknown' : 'asleep' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { check };
