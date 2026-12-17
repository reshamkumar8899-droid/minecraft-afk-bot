'use strict';

const { log, error } = require('./log');

const RESTART = 42;
const BROKEN_INSTALL = 43; // the start files install everything again after this
const askOnPage = process.argv.includes('--setup') || process.stdin.isTTY;
const open = process.argv.includes('--open');

// The process must never die silently
process.on('uncaughtException', (err) => error('Uncaught exception:', err));
process.on('unhandledRejection', (reason) => error('Unhandled rejection:', reason));

let stop = (code) => process.exit(code);
process.on('SIGINT', () => {}); // index.js tells us when to stop
process.on('message', () => stop(0));
process.on('disconnect', () => stop(0)); // index.js is gone

const restart = () => stop(RESTART);

async function main() {
  const cfg = require('./config');
  const dashboard = require('./dashboard');

  if (cfg.missing.length > 0) {
    if (askOnPage && dashboard.canEdit() && (await dashboard.start(null, { restart, open }))) {
      log('Open the page above in your browser to set up the bot');
      return;
    }
    error(`Missing required setting(s): ${cfg.missing.join(', ')}. Add them to your .env file or your host's Variables tab.`);
    process.exit(1);
  }

  const bot = require('./bot');
  stop = (code) => bot.shutdown(code);
  await dashboard.start(bot, { restart, open });
  require('./notify').announce();
  require('./control').start(bot);
  bot.start();
}

main().catch((e) => {
  error('The bot could not start:', e);
  process.exit(e.code === 'MODULE_NOT_FOUND' ? BROKEN_INSTALL : 1);
});
