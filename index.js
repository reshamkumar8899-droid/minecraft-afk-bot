'use strict';

// Loading config first validates the settings and exits with a clear message if something is missing.
require('./src/config');
const { error } = require('./src/log');
const bot = require('./src/bot');
const control = require('./src/control');
const dashboard = require('./src/dashboard');
const notify = require('./src/notify');

// The process must never die silently
process.on('uncaughtException', (err) => error('Uncaught exception:', err));
process.on('unhandledRejection', (reason) => error('Unhandled rejection:', reason));

// Ctrl+C locally, SIGTERM on Docker/Railway redeploys
process.on('SIGINT', () => bot.shutdown('SIGINT'));
process.on('SIGTERM', () => bot.shutdown('SIGTERM'));

notify.announce();
dashboard.start(bot);
control.start(bot);
bot.start();
