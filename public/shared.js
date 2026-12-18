'use strict';

// Used by the setup page and the settings page

const $ = (id) => document.getElementById(id);

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

/** Sends data to the bot. The message of the error can be shown as it is. */
async function postJson(url, body = {}) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch (_) {
    throw new Error('The bot program does not answer. Open Start Bot and try again.');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(`${data.error}.`);
  return data;
}

/** People paste web addresses too: https://play.example.com/ becomes play.example.com */
function readAddress(text) {
  const server = text.replace(/\s+/g, '').replace(/^\w+:\/\//, '').replace(/\/.*$/, '');
  const bareIpv6 = /^[^[\]]*:[^[\]]*:/.test(server);
  const [, host, port] = bareIpv6 ? [server, server] : /^(.*?)(?::(\d+))?$/.exec(server);
  return { HOST: host, MC_PORT: port || '' };
}

function showAddress({ HOST, MC_PORT }) {
  if (!HOST || !MC_PORT) return HOST;
  return `${/:.*:/.test(HOST) && !HOST.startsWith('[') ? `[${HOST}]` : HOST}:${MC_PORT}`;
}

/** After saving, the bot starts again with the new settings. Opens the dashboard when it is back. */
async function openAfterRestart(runId) {
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const state = await getJson('/api/state');
      if (state.run !== runId) {
        location.href = '/';
        return new Promise(() => {}); // the page is leaving
      }
    } catch (_) {
      /* still restarting */
    }
  }
  throw new Error('The bot did not come back. Look at its window for the reason.');
}
