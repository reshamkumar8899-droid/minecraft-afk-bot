'use strict';

const secrets = [...document.querySelectorAll('[data-secret]')];
const fields = [...document.querySelectorAll('#form input, #form select')].filter((f) => f.id !== 'server' && !secrets.includes(f));

let runId;

const say = (text) => ($('message').textContent = text);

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
    $('server').value = showAddress(values);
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

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(fields.map((f) => [f.id, f.value]));

  Object.assign(body, readAddress($('server').value));

  for (const input of secrets) {
    const remove = document.querySelector(`[data-remove="${input.id}"]`);
    if (remove && remove.checked) body[input.id] = '';
    else if (input.value) body[input.id] = input.value;
  }

  $('save').disabled = true;
  say('Saving...');
  try {
    await postJson('/api/settings', body);
    say('Saved. Starting the bot...');
    bump(0, -60);
    await openAfterRestart(runId);
  } catch (err) {
    say(err.message);
  }
  $('save').disabled = false;
});

load();
