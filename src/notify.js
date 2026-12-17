'use strict';

/** Discord alerts through a channel webhook. Messages are sent one by one and never block the bot. */

const cfg = require('./config');
const hub = require('./hub');
const { log, warn } = require('./log');

const COLORS = { good: 0x3ba55d, info: 0x3b82f6, warning: 0xf5b301, bad: 0xe0103a };
const MAX_QUEUE = 20;

const queue = [];
let busy = false;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function send(body) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    // Never print the error object: it can contain the webhook link, which is a secret
    let status = 0;
    try {
      const res = await fetch(cfg.discordWebhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) return;
      status = res.status;
      if (status === 429) {
        const wait = Number(res.headers.get('retry-after')) || 5;
        await sleep(Math.min(wait, 60) * 1000);
        continue;
      }
    } catch (_) {
      /* network problem: try again below */
    }
    if (status >= 400 && status < 500) {
      warn(`Discord refused the alert (HTTP ${status}). Check DISCORD_WEBHOOK_URL.`);
      return;
    }
    if (attempt < 3) await sleep(2000 * attempt);
  }
  warn('Could not send the Discord alert');
}

async function drain() {
  if (busy) return;
  busy = true;
  while (queue.length) await send(queue.shift());
  busy = false;
}

/** kind: good | info | warning | bad */
function alert(kind, title, text = '') {
  if (!cfg.discordWebhook) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push(
    JSON.stringify({
      username: 'AFK bot',
      allowed_mentions: { parse: [] }, // text from the server must never ping anyone
      embeds: [
        {
          title: hub.redact(title).slice(0, 200),
          description: hub.redact(text).slice(0, 1000),
          color: COLORS[kind],
          footer: { text: cfg.username },
          timestamp: new Date().toISOString(),
        },
      ],
    })
  );
  drain();
}

function announce() {
  if (cfg.discordWebhook) log('Discord alerts are on');
}

module.exports = { alert, announce };
