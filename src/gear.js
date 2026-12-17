'use strict';

/** Wears the best armor from the inventory and keeps a totem in the off hand. */

const cfg = require('./config');
const { log, warn } = require('./log');
const { alert } = require('./notify');

const MATERIALS = ['leather', 'golden', 'chainmail', 'copper', 'turtle', 'iron', 'diamond', 'netherite'];
const PIECES = { helmet: 'head', chestplate: 'torso', leggings: 'legs', boots: 'feet' };
const TOTEM = 'totem_of_undying';
const TOTEM_USED = 35; // entity status sent when a totem saves someone

/** Returns where an armor item goes and how good it is, or null for anything else. */
function armorInfo(item) {
  const m = item && /^([a-z]+)_(helmet|chestplate|leggings|boots)$/.exec(item.name);
  if (!m || !MATERIALS.includes(m[1])) return null;
  return { place: PIECES[m[2]], rank: MATERIALS.indexOf(m[1]) };
}

/** The next thing to put on, or null. Something that is not armor (elytra, pumpkin) is never replaced. */
function nextChange(items, worn, options) {
  const refused = options.refused || new Set();
  if (options.totem && (!worn['off-hand'] || worn['off-hand'].name !== TOTEM)) {
    const totem = items.find((i) => i.name === TOTEM && !refused.has(`off-hand ${TOTEM}`));
    if (totem) return { item: totem, place: 'off-hand' };
  }
  if (options.armor) {
    for (const place of Object.values(PIECES)) {
      const current = worn[place];
      if (current && !armorInfo(current)) continue;
      let best = null;
      let bestRank = current ? armorInfo(current).rank : -1;
      for (const item of items) {
        const info = armorInfo(item);
        if (info && info.place === place && info.rank > bestRank && !refused.has(`${place} ${item.name}`)) {
          best = item;
          bestRank = info.rank;
        }
      }
      if (best) return { item: best, place };
    }
  }
  return null;
}

/** Call after login. */
function run(session) {
  const b = session.bot;

  b._client.on('entity_status', (p) => {
    if (!b.entity || p.entityId !== b.entity.id || p.entityStatus !== TOTEM_USED) return;
    const left = b.inventory.items().filter((i) => i.name === TOTEM).length;
    warn(`A totem saved the bot (${left} more in the bag)`);
    alert('bad', 'A totem saved the bot', `It has ${left} more in the bag.`);
  });

  const options = { armor: cfg.autoArmor, totem: cfg.autoTotem, refused: new Set() };
  if (!options.armor && !options.totem) return;
  let busy = false;
  const failures = new Map();
  session.timers.loop(
    async () => {
      // Never move items while eating, dead, or looking into a chest or menu
      if (busy || !b.isAlive || b.currentWindow || (b.autoEat && b.autoEat.isEating)) return;
      const worn = {};
      for (const place of [...Object.values(PIECES), 'off-hand']) worn[place] = b.inventory.slots[b.getEquipmentDestSlot(place)];
      const change = nextChange(b.inventory.items(), worn, options);
      if (!change) return;
      const key = `${change.place} ${change.item.name}`;
      busy = true;
      try {
        await b.equip(change.item, change.place);
        // Some servers lock these slots and put everything back a moment later
        await new Promise((r) => setTimeout(r, 1000));
        if (!session.timers.active) return;
        const now = b.inventory.slots[b.getEquipmentDestSlot(change.place)];
        if (!now || now.name !== change.item.name) throw new Error('the server put it back');
        log(`Put on ${change.item.displayName}`);
        failures.delete(key);
      } catch (e) {
        failures.set(key, (failures.get(key) || 0) + 1);
        const giveUp = failures.get(key) >= 3;
        if (giveUp) options.refused.add(key);
        warn(`Could not put on ${change.item.displayName}: ${e.message}${giveUp ? '. Not trying it again' : ''}`);
      } finally {
        busy = false;
      }
    },
    () => 1000,
    'gear'
  );
}

module.exports = { run, nextChange };
