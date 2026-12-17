'use strict';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const PHASES = {
  online: ['Online', 'Your bot is on guard.'],
  joining: ['Joining', 'Your bot is joining the server.'],
  waiting: ['Waiting', 'Connection lost. Trying again soon.'],
  eating: ['Eating', 'Your bot is having a snack.'],
  hungry: ['Hungry', 'Your bot needs food.'],
  dead: ['Ouch', 'Your bot died. It is coming back.'],
  danger: ['Hiding', 'Your bot left to stay safe.'],
  stopped: ['Asleep', 'Your bot is stopped.'],
  offline: ['Gone', 'The bot program is not running.'],
};

let state = null;
let phase = null;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min ${s % 60} s`;
  return `${s} s`;
}

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ---------------------------------------------------------------- phase

function setPhase(next) {
  if (next === phase) return;
  const first = phase === null;
  phase = next;
  const [word, title] = PHASES[next];
  const bg = $('bg');
  const before = getComputedStyle(root).getPropertyValue('--bg');
  root.dataset.phase = next;
  const css = getComputedStyle(root);
  const after = css.getPropertyValue('--bg');

  // The new colour spreads out from the jelly
  if (!first && !calm) {
    const box = $('jelly').getBoundingClientRect();
    const at = `${box.x + box.width / 2}px ${box.y + box.height / 2}px`;
    const wipe = el('div', 'bg');
    bg.style.background = before;
    wipe.style.background = after;
    bg.after(wipe);
    wipe.animate([{ clipPath: `circle(0 at ${at})` }, { clipPath: `circle(150vmax at ${at})` }], {
      duration: 750,
      easing: 'cubic-bezier(0.5, 0, 0.3, 1)',
      fill: 'forwards',
    }).onfinish = () => {
      bg.style.background = after;
      wipe.remove();
    };
  } else {
    bg.style.background = after;
  }

  $('word').textContent = word;
  $('word').classList.remove('pop');
  void $('word').offsetWidth; // restart the animation
  $('word').classList.add('pop');
  $('title').textContent = title;
  $('favicon').href = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="2" width="28" height="28" rx="9" fill="${css.getPropertyValue('--mid')}"/><rect x="9" y="12" width="5" height="8" rx="2"/><rect x="18" y="12" width="5" height="8" rx="2"/></svg>`
  )}`;
  if (!first && !calm) bump(0, -60);
}

// --------------------------------------------------------------- render

function renderSub() {
  if (!state || phase === 'offline') {
    $('sub').textContent = 'Start it with npm start. This page reconnects by itself.';
    return;
  }
  const back = state.nextConnectAt ? `Next try in ${duration(state.nextConnectAt - Date.now())}.` : '';
  let text = `${state.name} on ${state.server}`;
  if (phase === 'danger') text = `${state.reason}. ${back || 'Press Start when it is safe.'}`;
  else if (phase === 'waiting') text = back;
  else if (phase === 'stopped') text = 'Press Start to send it back to the server.';
  else if (state.onlineSince) text += `, online for ${duration(Date.now() - state.onlineSince)}`;
  $('sub').textContent = text;
}

function renderMeter(id, value) {
  const meter = $(id);
  const known = value !== null && value !== undefined;
  const shown = known ? Math.max(0, Math.round(value * 10) / 10) : 0;
  meter.setAttribute('aria-valuenow', shown);
  meter.setAttribute('aria-valuetext', known ? `${shown} of 20` : 'no data');
  meter.querySelector('.num').textContent = known ? `${shown} of 20` : 'no data';
  meter.querySelector('.fill').style.width = `${Math.min(100, shown * 5)}%`;
}

function renderFacts() {
  const facts = [
    ['Position', state.position && state.position.join(', ')],
    ['World', state.dimension && state.dimension.replace(/^minecraft:/, '').replace(/_/g, ' ')],
    ['Players online', state.players],
    ['Ping', state.ping === null || state.ping === undefined ? null : `${state.ping} ms`],
    ['Level', state.level],
    ['Deaths', state.deaths],
  ].filter(([, value]) => value !== null && value !== undefined);
  $('facts').replaceChildren(
    ...facts.map(([name, value]) => {
      const box = el('div');
      box.append(el('dt', '', name), el('dd', '', value));
      return box;
    })
  );
}

function renderItems() {
  const counts = new Map();
  for (const { name, count } of state.items) counts.set(name, (counts.get(name) || 0) + count);
  const items = [...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => {
    const li = el('li');
    li.append(el('b', '', count), name);
    return li;
  });
  $('items').replaceChildren(...(items.length ? items : [el('li', 'empty', state.onlineSince ? 'The bag is empty.' : 'You can see the items when the bot is online.')]));
}

function renderSettings() {
  const s = state.settings;
  const back = s.dangerRejoinMin > 0 ? `and comes back after ${s.dangerRejoinMin} min` : 'and stays offline until you press Start';
  const gear = s.armor && s.totem ? 'Wears its best armor and holds a totem.' : s.armor ? 'Wears its best armor.' : 'Holds a totem.';
  const rows = [
    [s.discord, 'Discord alerts', 'You get a message when something happens.', 'Add DISCORD_WEBHOOK_URL to get messages.'],
    [s.discordControl, 'Discord control', 'You can use /status, /say, /stop and more in Discord.', 'Add DISCORD_BOT_TOKEN to control the bot from Discord.'],
    [s.schedule.length, 'Scheduled commands', s.schedule.map((j) => `${j.label} (next at ${clock(j.next)})`).join(', '), 'Add SCHEDULED_COMMANDS, for example 09:00 /daily.'],
    [s.armor || s.totem, 'Armor and totem', gear, 'It does not change its armor or totem.'],
    [s.respawnCommands.length, 'After dying', `Runs ${s.respawnCommands.join(', ')}`, 'Add RESPAWN_COMMANDS, for example /home afk.'],
    [s.dangerHealth, 'Low health', `Leaves when hit and health is ${s.dangerHealth} or less, ${back}.`, 'Set DANGER_HEALTH to leave when health is low.'],
    [s.dangerPlayerRadius, 'Unknown players', `Leaves when one comes within ${s.dangerPlayerRadius} blocks, ${back}.`, 'Set DANGER_PLAYER_RADIUS to leave when one comes close.'],
    [true, 'Eating', `Eats when food is below ${s.eatBelow}.`],
    [s.tpaAccept.length, 'Teleport requests', `Accepts ${s.tpaAccept.join(', ')}.`, 'Nobody can teleport to the bot.'],
  ];
  $('settings').replaceChildren(
    ...rows.map(([on, name, yes, no]) => {
      const li = el('li', on ? 'on' : 'off');
      li.append(el('span', 'state', on ? 'On' : 'Off'), el('strong', '', name), el('p', '', on ? yes : no));
      return li;
    })
  );
}

function render(next) {
  state = next;
  setPhase(PHASES[next.phase] ? next.phase : 'online');
  document.title = `${PHASES[phase][0]}: ${next.name}`;
  $('name').textContent = next.name;
  renderMeter('health', next.health);
  renderMeter('food', next.food);
  renderFacts();
  renderItems();
  renderSettings();
  const running = !['stopped', 'danger', 'waiting'].includes(next.phase);
  $('power').textContent = running ? 'Stop' : 'Start';
  $('power').dataset.action = running ? 'stop' : 'start';
  $('power').disabled = false;
  renderSub();
}

function addLine(listId, line) {
  const list = $(listId);
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const empty = list.querySelector('.empty');
  if (empty) empty.remove();
  const li = el('li', line.level || '');
  li.append(el('time', '', clock(line.at)));
  const text = el('span');
  if (line.level === 'warn' || line.level === 'error') text.append(el('span', 'tag', line.level === 'warn' ? 'Warning: ' : 'Error: '));
  text.append(line.text);
  li.append(text);
  list.append(li);
  while (list.children.length > 150) list.firstChild.remove();
  if (atBottom) list.scrollTop = list.scrollHeight;
}

function fillLines(listId, lines, emptyText) {
  $(listId).replaceChildren(el('li', 'empty', emptyText));
  for (const line of lines) addLine(listId, line);
}

// ------------------------------------------------------------ connection

const events = new EventSource('/api/events');
events.addEventListener('hello', (e) => {
  const data = JSON.parse(e.data);
  fillLines('chat-lines', data.chat, 'Nothing yet.');
  fillLines('log-lines', data.log, 'Nothing yet.');
  render(data.state);
});
events.addEventListener('state', (e) => render(JSON.parse(e.data)));
events.addEventListener('chat', (e) => addLine('chat-lines', JSON.parse(e.data)));
events.addEventListener('log', (e) => addLine('log-lines', JSON.parse(e.data)));
events.onerror = () => {
  setPhase('offline');
  document.title = 'AFK bot: not running';
  $('power').disabled = true;
  renderMeter('health', null);
  renderMeter('food', null);
  renderSub();
};
setInterval(renderSub, 1000);

let hintTimer;
function hint(text) {
  $('hint').textContent = text;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => ($('hint').textContent = ''), 5000);
}

async function post(url, body = {}) {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) return true;
    hint(`${(await res.json()).error}.`);
  } catch (_) {
    hint('The bot program does not answer.');
  }
  return false;
}

$('power').addEventListener('click', () => post(`/api/${$('power').dataset.action}`));
$('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('message');
  if (await post('/api/chat', { text: input.value })) {
    input.value = '';
    hint('Sent.');
    bump(0, -40);
  }
});

// ---------------------------------------------------- pull the jelly around

const jelly = $('jelly');
const pull = { x: 0, y: 0, vx: 0, vy: 0, held: null };
let frame = 0;

function draw() {
  const length = Math.hypot(pull.x, pull.y);
  const angle = Math.atan2(pull.y, pull.x);
  const stretch = 1 + Math.min(length / 420, 0.35);
  jelly.style.transform = `translate(${pull.x}px, ${pull.y}px) rotate(${angle}rad) scale(${stretch}, ${1 / stretch}) rotate(${-angle}rad)`;
}

function spring() {
  frame = 0;
  if (!pull.held) {
    pull.vx = (pull.vx - pull.x * 0.09) * 0.88;
    pull.vy = (pull.vy - pull.y * 0.09) * 0.88;
    pull.x += pull.vx;
    pull.y += pull.vy;
  }
  draw();
  if (pull.held || Math.hypot(pull.x, pull.y, pull.vx, pull.vy) > 0.2) frame = requestAnimationFrame(spring);
  else jelly.style.transform = '';
}

function bump(x, y) {
  if (calm) return;
  pull.vx += x / 4;
  pull.vy += y / 4;
  if (!frame) frame = requestAnimationFrame(spring);
}

jelly.addEventListener('pointerdown', (e) => {
  jelly.setPointerCapture(e.pointerId);
  pull.held = { x: e.clientX - pull.x, y: e.clientY - pull.y };
  if (!frame) frame = requestAnimationFrame(spring);
});
jelly.addEventListener('pointermove', (e) => {
  if (!pull.held) return;
  const [x, y] = [e.clientX - pull.held.x, e.clientY - pull.held.y];
  const ease = 1 / (1 + Math.hypot(x, y) / 260); // the further, the harder it pulls back
  pull.x = x * ease;
  pull.y = y * ease;
});
for (const type of ['pointerup', 'pointercancel']) jelly.addEventListener(type, () => (pull.held = null));
