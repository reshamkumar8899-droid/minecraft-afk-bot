'use strict';

const ts = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

const fmt = (args) =>
  args
    .map((a) => (a && typeof a === 'object' ? a.stack || JSON.stringify(a) : String(a)))
    .join(' ');

module.exports = {
  log: (...a) => console.log(`[${ts()}] ${fmt(a)}`),
  warn: (...a) => console.warn(`[${ts()}] WARN  ${fmt(a)}`),
  error: (...a) => console.error(`[${ts()}] ERROR ${fmt(a)}`),
};
