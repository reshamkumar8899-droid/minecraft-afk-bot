'use strict';

/** Control the bot with Discord slash commands. Only the people in DISCORD_ALLOWED_USERS can use them. */

const cfg = require('./config');
const { log, warn } = require('./log');

const COMMANDS = [
  { name: 'status', description: 'Shows how the bot is doing' },
  { name: 'bag', description: 'Shows what the bot carries' },
  {
    name: 'say',
    description: 'Sends a chat message or a /command in Minecraft',
    options: [{ type: 3, name: 'text', description: 'For example: hello, or /home afk', required: true, max_length: 256 }],
  },
  { name: 'stop', description: 'Takes the bot off the server' },
  { name: 'start', description: 'Sends the bot back to the server' },
];

const PHASES = {
  online: 'Online and on guard',
  joining: 'Joining the server',
  waiting: 'Disconnected, waiting to try again',
  eating: 'Eating',
  hungry: 'Online, but hungry',
  dead: 'Dead, respawning',
  danger: 'Left because of danger',
  stopped: 'Stopped',
};

function status(state) {
  const lines = [`**${PHASES[state.phase] || state.phase}**`];
  if (state.reason) lines.push(state.reason);
  if (state.nextConnectAt) lines.push(`Next try: <t:${Math.round(state.nextConnectAt / 1000)}:R>`);
  if (state.health !== null) lines.push(`Health ${Math.round(state.health * 10) / 10} of 20, food ${state.food} of 20`);
  if (state.position) lines.push(`Position ${state.position.join(', ')}`);
  if (state.onlineSince) lines.push(`Online since <t:${Math.round(state.onlineSince / 1000)}:R>`);
  return lines.join('\n');
}

function bag(state) {
  if (!state.onlineSince) return 'The bot is not online.';
  const counts = new Map();
  for (const { name, count } of state.items) counts.set(name, (counts.get(name) || 0) + count);
  const lines = [...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => `${count} × ${name}`);
  return lines.join('\n').slice(0, 1900) || 'The bag is empty.';
}

/** Runs one command and returns the answer. */
function answer(bot, userId, name, text) {
  if (!cfg.discordAllowedUsers.includes(userId)) return 'You are not allowed to control this bot.';
  const done = (problem, success) => (problem ? `${problem}.` : success);
  switch (name) {
    case 'status':
      return status(bot.getState());
    case 'bag':
      return bag(bot.getState());
    case 'say':
      return done(bot.say(text, 'Discord'), 'Sent.');
    case 'stop':
      return done(bot.pause('Discord'), 'Stopped. Use /start to send it back.');
    case 'start':
      return done(bot.resume('Discord'), 'Starting.');
    default:
      return 'I do not know this command.';
  }
}

function start(bot) {
  if (!cfg.discordBotToken) return;
  if (cfg.discordAllowedUsers.length === 0) {
    warn('Discord control not started: add your Discord user ID to DISCORD_ALLOWED_USERS');
    return;
  }

  const { Client, Events, GatewayIntentBits, MessageFlags } = require('discord.js');
  let retryMs = 5000;

  function connect() {
    const client = new Client({ intents: [GatewayIntentBits.Guilds], allowedMentions: { parse: [] } });

    const register = (guild) =>
      guild.commands.set(COMMANDS).catch((e) => warn(`Discord: could not add the commands to a server: ${e.message}`));

    client.once(Events.ClientReady, (c) => {
      log(`Discord control is on as ${c.user.username}`);
      if (c.guilds.cache.size === 0) warn('The Discord bot is not in any server yet. Invite it first (see the README).');
      c.guilds.cache.forEach(register);
    });
    client.on(Events.GuildCreate, register);
    client.on(Events.InteractionCreate, async (i) => {
      if (!i.isChatInputCommand()) return;
      try {
        const content = answer(bot, i.user.id, i.commandName, i.options.getString('text'));
        await i.reply({ content, flags: MessageFlags.Ephemeral });
      } catch (e) {
        warn(`Discord command failed: ${e.message}`);
      }
    });
    client.on(Events.Error, (e) => warn(`Discord connection problem: ${e.message}`));

    client.on(Events.ShardDisconnect, (event) => {
      warn(`Discord control has stopped (code ${event.code}). Check DISCORD_BOT_TOKEN and restart the bot.`);
    });

    client.login(cfg.discordBotToken).catch((e) => {
      client.destroy().catch(() => {});
      if (/token|intents/i.test(`${e.code} ${e.message}`)) {
        warn(`Discord control not started: ${e.message}`);
        return;
      }
      // For example when the PC has just started and is not online yet
      warn(`Discord cannot be reached (${e.message}). Trying again in ${retryMs / 1000}s.`);
      setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, 300000);
    });
  }
  connect();
}

module.exports = { start, answer };
