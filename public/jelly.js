'use strict';

// The jelly block on both pages. Its face and colour follow data-phase on <html>, see style.css.

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

document.getElementById('jelly').innerHTML = `
<svg viewBox="0 0 260 260">
  <defs>
    <linearGradient id="body" x1="0.2" y1="0" x2="0.7" y2="1">
      <stop class="s-light" offset="0"/><stop class="s-mid" offset="0.5"/><stop class="s-deep" offset="1"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="1" r="0.75">
      <stop class="s-light" offset="0" stop-opacity="0.9"/><stop class="s-light" offset="1" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.95"/><stop offset="1" stop-color="#fff" stop-opacity="0.1"/>
    </linearGradient>
  </defs>
  <g class="drops">
    <circle cx="18" cy="92" r="6"/><circle cx="240" cy="62" r="9"/><circle cx="30" cy="206" r="9"/>
    <circle cx="248" cy="178" r="5"/><circle cx="206" cy="18" r="5"/>
  </g>
  <rect class="shell" x="38" y="36" width="184" height="184" rx="54" fill="url(#body)"/>
  <rect class="core" x="72" y="76" width="116" height="112" rx="32"/>
  <rect x="38" y="36" width="184" height="184" rx="54" fill="url(#glow)"/>
  <rect class="rim" x="44" y="42" width="172" height="172" rx="48"/>
  <path d="M64 92c0-24 12-38 38-39h44c10 0 12 13 2 14l-40 3c-16 1-24 9-27 24-3 11-17 10-17-2z" fill="url(#gloss)"/>
  <rect x="166" y="55" width="18" height="11" rx="5.5" fill="#fff" opacity="0.85"/>
  <path class="foot" d="M86 202h84"/>

  <g class="eyes open">
    <rect x="92" y="112" width="22" height="32" rx="8"/><rect x="146" y="112" width="22" height="32" rx="8"/>
    <rect class="glint" x="97" y="117" width="8" height="9" rx="3"/><rect class="glint" x="151" y="117" width="8" height="9" rx="3"/>
  </g>
  <g class="eyes shut"><path d="M90 130q12 11 25 0M145 130q12 11 25 0"/></g>
  <g class="eyes cross"><path d="M92 116l22 22m0-22l-22 22M146 116l22 22m0-22l-22 22"/></g>
  <path class="brows" d="M88 98l28 10M172 98l-28 10"/>

  <path class="mouth smile" d="M120 154q10 9 20 0"/>
  <path class="mouth worry" d="M116 162q7-9 14 0t14 0"/>
  <ellipse class="mouth munch" cx="130" cy="160" rx="11" ry="8"/>
  <g class="bread">
    <path d="M150 178c-6-18 8-30 30-34s42 2 44 18-10 26-34 31-35-2-40-15z" fill="#e79a3c" stroke="#8a4a10" stroke-width="5"/>
    <path d="M172 158l8 14M192 153l8 14" stroke="#8a4a10" stroke-width="5" stroke-linecap="round"/>
  </g>
  <g class="zzz"><text x="204" y="58">z</text><text x="226" y="34">z</text></g>
</svg>`;

// ---------------------------------------------------- pull the jelly around

const jelly = document.getElementById('jelly');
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
