'use strict';

const REPO = 'https://github.com/reshamkumar8899-droid/minecraft-afk-bot';

// Free offers and steps as shown on the sites' own pages in December 2026
const HOSTS = [
  {
    name: 'Bot-Hosting',
    about: 'Free, no bank card. Click Renew every 4 days.',
    steps: [
      { text: 'Open the site and make an account.', open: 'https://bot-hosting.net/' },
      { text: 'Click New deployment, then Application, then GitHub. Paste this link:', copy: ['Copy link', () => REPO] },
      { text: 'Open Environment and click Add variable. Paste the name and the code, and tick Secret:', copy: ['Copy name', () => 'BOT_SETUP'], code: () => makeCode() },
      { text: 'Press Restart. Your bot joins the server!' },
    ],
  },
  {
    name: 'Botkeep',
    about: 'Free, no bank card, no renewing. Sometimes it is full.',
    steps: [
      { text: 'Open the site and make an account.', open: 'https://botkeep.cloud/' },
      { text: 'Make a Node.js server from GitHub. Paste this link:', copy: ['Copy link', () => REPO] },
      { text: 'Add a secret. Paste the name and the code:', copy: ['Copy name', () => 'BOT_SETUP'], code: () => makeCode() },
      { text: 'Press Start. Your bot joins the server!' },
    ],
  },
  {
    name: 'Railway',
    about: 'Free, no bank card. You get $5 to use every month. Needs a GitHub account.',
    steps: [
      { text: 'Make your own copy of the bot on GitHub.', open: `${REPO}/fork` },
      { text: 'Open Railway, sign in with GitHub, click New Project, then GitHub repo, and pick minecraft-afk-bot.', open: 'https://railway.com/new' },
      { text: 'Click the bot, open Variables, then RAW Editor, and paste the code:', code: () => `BOT_SETUP=${makeCode()}` },
      { text: 'Click Deploy. Your bot joins the server!' },
    ],
  },
];

let runId;
let first = true; // false when the bot is already set up
let saved = {}; // settings from the .env file
let hasPassword = false; // a password is saved, but never sent to this page
let madePassword = '';

const root = document.documentElement;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** The jelly says something. The mood is one of the phases in style.css. */
function talk(text, mood) {
  $('talk').textContent = text;
  if (mood && root.dataset.phase !== mood) {
    root.dataset.phase = mood;
    bump(0, -50);
  }
}

function oops(text, field) {
  talk(text, 'waiting');
  bump(60, 0);
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }
}

function copyButton(label, getText) {
  const button = el('button', 'soft', label);
  button.type = 'button';
  button.addEventListener('click', async () => {
    const text = getText();
    if (!text) return;
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied!';
    bump(0, -40);
    setTimeout(() => (button.textContent = label), 2000);
  });
  return button;
}

// ------------------------------------------------- step 1: server and name

let checkTimer;
let checkId = 0;
$('server').addEventListener('input', () => {
  $('server').removeAttribute('aria-invalid');
  bump(0, -14);
  clearTimeout(checkTimer);
  checkId += 1;
  checkTimer = setTimeout(checkServer, 900);
});

async function checkServer() {
  const address = readAddress($('server').value);
  if (!/\w\.\w/.test(address.HOST)) return; // still typing
  const id = ++checkId;
  talk('Let me look for that server...', 'joining');
  try {
    const { state, players } = await postJson('/api/check', address);
    if (id !== checkId || $('step1').hidden) return;
    if (state === 'awake') talk(`Found it! ${players === 1 ? '1 player is' : `${players} players are`} online.`, 'online');
    else if (state === 'asleep') talk('This server is asleep right now. That is okay, I will wait and join when it wakes up.', 'stopped');
    else talk('I cannot find that server. Is the IP right?', 'waiting');
  } catch (e) {
    if (id === checkId) talk(e.message, 'waiting');
  }
}

$('name').addEventListener('input', () => {
  $('name').removeAttribute('aria-invalid');
  bump(0, -14);
});

$('surprise').addEventListener('click', () => {
  const name = `${pick(['Cool', 'Happy', 'Sleepy', 'Turbo', 'Lucky', 'Tiny', 'Mega', 'Jolly'])}${pick(['Panda', 'Cow', 'Fox', 'Bee', 'Frog', 'Slime', 'Goat', 'Cat'])}${10 + Math.floor(Math.random() * 90)}`;
  $('name').value = name;
  $('name').removeAttribute('aria-invalid');
  talk(`${name}! I like it.`);
  bump(0, -60);
});

/** Only letters and numbers, so that every server accepts it. Without look-alikes such as 0 and O. */
function makePassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let password = '';
  while (password.length < 12) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 256 - (256 % letters.length)) password += letters[n % letters.length];
  }
  return password;
}

// ------------------------------------------- step 1: the login plugin

/** True when the bot already has a password on this server. */
const known = () => $('is-old').getAttribute('aria-pressed') === 'true';

function setKnown(yes, said = true) {
  $('is-old').setAttribute('aria-pressed', yes);
  $('is-new').setAttribute('aria-pressed', !yes);
  $('password-box').hidden = !yes;
  $('new-note').hidden = yes;
  if (!said) return;
  if (yes) {
    talk(hasPassword ? 'I remember my password. Type a new one only if it changed.' : 'Okay! Type the password I use for /login.', 'joining');
    $('password').focus();
  } else {
    $('password').value = '';
    talk('Great! I make a password and register by myself.', 'joining');
  }
}
$('is-new').addEventListener('click', () => setKnown(false));
$('is-old').addEventListener('click', () => setKnown(true));

$('step1').addEventListener('submit', (e) => {
  e.preventDefault();
  const { HOST } = readAddress($('server').value);
  const name = $('name').value.trim();
  if (!HOST) return oops('Type the server IP first. You find it in Minecraft, in your server list.', $('server'));
  if ($('auth').value === 'microsoft') {
    if (!name || /\s/.test(name)) return oops('For Microsoft, the bot name is the email of the account.', $('name'));
  } else if (!/^\w{3,16}$/.test(name)) {
    return oops('The name needs 3 to 16 letters or numbers, and no spaces.', $('name'));
  }
  const typed = $('password').value;
  if (known() && !typed && !hasPassword) return oops('Type the password the bot uses for /login. Or click "No, it is new".', $('password'));
  if (known() && /\s/.test(typed)) return oops('A password cannot have spaces.', $('password'));
  if (!known() && !madePassword) madePassword = makePassword();
  return showStep2();
});

// ------------------------------------------------------- step 2: the home

const password = () => (known() ? $('password').value || $('code-password').value : madePassword);

function answers() {
  const body = { ...readAddress($('server').value), USERNAME: $('name').value.trim(), AUTH: $('auth').value };
  if (!known()) body.PASSWORD = madePassword;
  else if ($('password').value) body.PASSWORD = $('password').value;
  return body;
}

function show(id) {
  $('step1').hidden = id !== 'step1';
  $('step2').hidden = id !== 'step2';
  $('title').focus({ preventScroll: true });
  scrollTo(0, 0);
}

function showStep2() {
  $('title').textContent = 'Where should I live?';
  talk('Pick one. You can change it later.', 'online');
  $('made').hidden = known();
  $('made-password').textContent = madePassword;
  $('here').disabled = false;
  show('step2');
}

$('back').addEventListener('click', () => {
  $('title').textContent = 'Hi! Where do we play?';
  talk('Tell me the server and give me a name.', 'joining');
  show('step1');
  $('server').focus();
});

$('copy-password').replaceWith(copyButton('Copy', () => madePassword));

$('here').addEventListener('click', async () => {
  $('here').disabled = true;
  talk('Here I go!', 'online');
  bump(0, -90);
  try {
    await postJson('/api/settings', answers());
    await openAfterRestart(runId);
  } catch (e) {
    oops(e.message);
    $('here').disabled = false;
  }
});

$('online').addEventListener('click', () => {
  const open = $('hosts').hidden;
  $('hosts').hidden = !open;
  $('online').setAttribute('aria-expanded', open);
  if (!open) return;
  talk('Good choice! Pick a free home for me.');
  $('hosts').scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
});

/** All settings in one code, so that nothing has to be typed on the hosting site. */
function makeCode() {
  if (known() && !password()) {
    oops('Type the bot\'s password first.', $('code-password'));
    return '';
  }
  const { USERNAME, ...settings } = { ...saved, ...answers(), PASSWORD: password() };
  settings.MC_USERNAME = USERNAME; // some hosting sites use USERNAME for something else
  settings.MC_PORT ||= '25565'; // and PORT for their own use
  if (settings.TPA_ACCEPT_WHITELIST) settings.TPA_ACCEPT_ENABLED = 'true';
  for (const key of Object.keys(settings)) if (!settings[key]) delete settings[key];
  const bytes = new TextEncoder().encode(JSON.stringify(settings));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function showGuide(host, button) {
  for (const other of $('host-list').children) other.setAttribute('aria-pressed', other === button);
  $('ask-password').hidden = !known() || Boolean($('password').value);
  const steps = host.steps.map(({ text, open, copy, code }) => {
    const li = el('li');
    const box = el('div');
    box.append(el('p', '', text));
    const buttons = el('p', 'buttons');
    if (open) {
      const link = el('a', 'soft', 'Open');
      Object.assign(link, { href: open, target: '_blank', rel: 'noopener' });
      buttons.append(link);
    }
    if (copy) buttons.append(copyButton(...copy));
    if (code) buttons.append(copyButton('Copy my code', code));
    if (buttons.children.length) box.append(buttons);

    const label = el('label', 'tick');
    const tick = el('input');
    tick.type = 'checkbox';
    tick.setAttribute('aria-label', `Done: ${text}`);
    label.append(tick);
    tick.addEventListener('change', () => {
      li.classList.toggle('done', tick.checked);
      const left = $('steps').querySelectorAll('input:not(:checked)').length;
      if (left) talk(tick.checked ? `Great! ${left} to go.` : 'No problem, take your time.');
      else finish();
      bump(0, -50);
    });
    li.append(label, box);
    return li;
  });
  $('steps').replaceChildren(...steps);
  $('note').textContent = `The code holds your bot's password, so paste it only on ${host.name}. There you start and stop the bot on their page, because this page only works on your computer.${
    $('auth').value === 'microsoft' ? ' A Microsoft account works better on this computer, because the bot has to sign in again on a hosting site.' : ''
  }`;
  $('guide').hidden = false;
  talk(`${host.name} it is! Just follow the steps.`);
  $('guide').scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}

async function finish() {
  scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' }); // to where the jelly talks
  if (first) {
    talk('All done! I live on the internet now. You can close this page.', 'online');
    return;
  }
  // Two bots with one name would kick each other off the server
  try {
    await postJson('/api/stop');
  } catch (_) {
    /* it was already stopped */
  }
  talk('All done! I stopped here, so there are not two of me.', 'online');
}

$('host-list').append(
  ...HOSTS.map((host) => {
    const button = el('button', 'home');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.append(el('b', '', host.name), el('span', '', host.about));
    button.addEventListener('click', () => showGuide(host, button));
    return button;
  })
);

// --------------------------------------------------------------- start

(async () => {
  try {
    const state = await getJson('/api/state');
    if (!state.canEdit) {
      $('title').textContent = 'Not from here';
      talk('You can set me up only on the computer I run on.', 'waiting');
      return;
    }
    runId = state.run;
    first = state.phase === 'setup';
    const { values, secrets } = await getJson('/api/settings');
    saved = values;
    hasPassword = secrets.PASSWORD;
    $('server').value = showAddress(values);
    $('name').value = values.USERNAME;
    $('auth').value = values.AUTH;
    if (hasPassword) $('password').placeholder = 'Saved. Type to change it';
    setKnown(hasPassword, false);
    $('dashboard').hidden = first;
    if (first) {
      show('step1');
      $('server').focus();
      return;
    }
    $('here-text').textContent = 'It lives here now. Click to start it again.';
    showStep2();
    $('online').click();
  } catch (_) {
    talk('I am not running. Open Start Bot and reload this page.', 'stopped');
  }
})();
