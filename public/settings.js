'use strict';

const $ = (id) => document.getElementById(id);
const secrets = [...document.querySelectorAll('[data-secret]')];
const fields = [...document.querySelectorAll('#form input, #form select')].filter((f) => f.id !== 'server' && !secrets.includes(f));

let runId;

const say = (text) => ($('message').textContent = text);

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

/** A saved secret is never shown. The box next to it removes it. */
function addRemoveBox(input) {
  input.placeholder = 'Saved. Type to change it';
  const label = document.createElement('label');
  label.className = 'remove';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.dataset.remove = input.id;
  box.addEventListener('change', () => {
    input.disabled = box.checked;
    input.value = '';
  });
  label.append(box, 'Remove it');
  input.after(label);
}

async function load() {
  try {
    const state = await getJson('/api/state');
    if (!state.canEdit) {
      $('sub').textContent = 'You can change them only on the computer the bot runs on.';
      $('back').hidden = false;
      return;
    }
    runId = state.run;
    const { values, secrets: saved } = await getJson('/api/settings');
    for (const field of fields) field.value = values[field.id];
    const host = values.MC_PORT && /:.*:/.test(values.HOST) && !values.HOST.startsWith('[') ? `[${values.HOST}]` : values.HOST;
    $('server').value = host + (values.MC_PORT && host ? `:${values.MC_PORT}` : '');
    for (const input of secrets) if (saved[input.id]) addRemoveBox(input);

    const first = state.phase === 'setup';
    document.title = first ? 'Set up your AFK bot' : 'AFK bot settings';
    $('back').hidden = first;
    if (first) {
      $('title').textContent = 'Hello! Let us set up your bot.';
      $('sub').textContent = 'Fill in three things and it joins your server.';
    } else {
      $('save').textContent = 'Save and restart';
      $('more').open = true;
    }
    $('form').hidden = false;
    if (first) $('server').focus();
  } catch (_) {
    say('The bot program does not answer. Start it and reload this page.');
  }
}

async function waitForRestart() {
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const state = await getJson('/api/state');
      if (state.run !== runId) {
        location.href = '/';
        return;
      }
    } catch (_) {
      /* still restarting */
    }
  }
  say('The bot did not come back. Look at its window for the reason.');
  $('save').disabled = false;
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(fields.map((f) => [f.id, f.value]));

  // People paste web addresses too: https://play.example.com/ becomes play.example.com
  const server = $('server').value.replace(/\s+/g, '').replace(/^\w+:\/\//, '').replace(/\/.*$/, '');
  const bareIpv6 = /^[^[\]]*:[^[\]]*:/.test(server);
  const address = bareIpv6 ? [server, server] : /^(.*?)(?::(\d+))?$/.exec(server);
  body.HOST = address[1];
  body.MC_PORT = address[2] || '';

  for (const input of secrets) {
    const remove = document.querySelector(`[data-remove="${input.id}"]`);
    if (remove && remove.checked) body[input.id] = '';
    else if (input.value) body[input.id] = input.value;
  }

  $('save').disabled = true;
  say('Saving...');
  try {
    const res = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) {
      say('Saved. Starting the bot...');
      bump(0, -60);
      await waitForRestart();
      return;
    }
    say(`${(await res.json()).error}.`);
  } catch (_) {
    say('The bot program does not answer. Start it and try again.');
  }
  $('save').disabled = false;
});

load();
