'use strict';

// Keeps the bot (src/main.js) running and starts it again when the settings were changed on the page.
// Options: --setup  ask for missing settings on a web page
//          --open   open the page in the browser

const { fork } = require('node:child_process');
const path = require('node:path');

const RESTART = 42;
let child;

function run(args) {
  child = fork(path.join(__dirname, 'src', 'main.js'), args);
  child.on('exit', (code) => {
    if (code === RESTART) run(args.filter((a) => a !== '--open'));
    else process.exit(code === null ? 1 : code);
  });
}

// Ctrl+C locally, SIGTERM on Docker/Railway redeploys
const stop = (signal) => () => {
  if (child && child.connected) child.send(signal);
};
process.on('SIGINT', stop('SIGINT'));
process.on('SIGTERM', stop('SIGTERM'));

// On a hosting site nothing is changed on a page, so one process is enough and saves memory
if (process.env.BOT_SETUP) require('./src/main');
else run(process.argv.slice(2));
