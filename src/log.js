'use strict';

const hub = require('./hub');

const ts = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

const fmt = (args) =>
  args
    .map((a) => (a && typeof a === 'object' ? a.stack || JSON.stringify(a) : String(a)))
    .join(' ');

const make = (level, label, print) => (...args) => {
  const text = hub.redact(fmt(args));
  print(`[${ts()}] ${label}${text}`);
  hub.add('log', text.split('\n')[0], { level });
};

module.exports = {
  log: make('info', '', console.log),
  warn: make('warn', 'WARN  ', console.warn),
  error: make('error', 'ERROR ', console.error),
};
