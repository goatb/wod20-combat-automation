import { MODULE_ID } from "./config.js";
import { log } from "./logger.js";

/**
 * Health track helpers for worldofdarkness 4.2.12.
 * deriveHealth ports the system's _handleWoundLevelCalculations (module/actor/data/wod-actor-base.js)
 * so the module can write damage and the values the token bar reads in a single update.
 */

const num = v => {
  const n = parseInt(v);
  return Number.isFinite(n) ? n : 0;
};

export const WOUND_TYPES = ["bashing", "lethal", "aggravated"];

function levelKeys() {
  return Object.keys(CONFIG.worldofdarkness?.woundLevels ?? {
    bruised: 1, hurt: 1, injured: 1, wounded: 1, mauled: 1, crippled: 1, incapacitated: 1
  });
}

export function readDamage(system) {
  const d = system.health?.damage ?? {};
  return { bashing: num(d.bashing), lethal: num(d.lethal), aggravated: num(d.aggravated) };
}

export function maxHealth(system) {
  return levelKeys().reduce((s, k) => s + num(system.health?.[k]?.total ?? system.health?.[k]?.value), 0);
}

/**
 * Derived health values from a system object and (optionally) new damage numbers.
 * Unlike the system, damage past the last level still reports Incapacitated instead of keeping stale values.
 */
export function deriveHealth(system, damage = readDamage(system)) {
  const keys = levelKeys();
  const max = maxHealth(system);
  let total = damage.bashing + damage.lethal + damage.aggravated;
  const chim = system.health?.damage?.chimerical;
  if (chim) total = Math.max(total, num(chim.bashing) + num(chim.lethal) + num(chim.aggravated));

  let woundlevel = "";
  let woundpenalty = 0;
  if (total > 0) {
    let left = total;
    for (const k of keys) {
      left -= num(system.health?.[k]?.total ?? system.health?.[k]?.value);
      woundlevel = system.health?.[k]?.label ?? "";
      woundpenalty = num(system.health?.[k]?.penalty);
      if (left <= 0) break;
    }
  }
  return { max, value: max - total, woundlevel, woundpenalty };
}

/** Update data for the derived values (the paths the token bar and the sheet read). */
export function derivedUpdate(derived) {
  return {
    "system.traits.health.totalhealthlevels.max": derived.max,
    "system.traits.health.totalhealthlevels.value": derived.value,
    "system.health.damage.woundlevel": derived.woundlevel,
    "system.health.damage.woundpenalty": derived.woundpenalty
  };
}

/**
 * Add wounds one level at a time, book style:
 * - while there is room, the wound goes in as its own type;
 * - once the track is full, bashing or lethal upgrades a bashing wound to lethal,
 *   and aggravated upgrades a bashing (else a lethal) wound to aggravated;
 * - when nothing is left to upgrade, the extra damage is dropped (the track stops at its maximum).
 */
export function addWounds(before, max, levels, type) {
  const after = { ...before };
  let upgraded = 0;
  let lost = 0;
  for (let i = 0; i < levels; i++) {
    const total = after.bashing + after.lethal + after.aggravated;
    if (total < max) {
      after[type] += 1;
      continue;
    }
    if (type === "aggravated") {
      if (after.bashing > 0) { after.bashing--; after.aggravated++; upgraded++; }
      else if (after.lethal > 0) { after.lethal--; after.aggravated++; upgraded++; }
      else lost++;
    }
    else if (after.bashing > 0) { after.bashing--; after.lethal++; upgraded++; }
    else lost++;
  }
  return { after, upgraded, lost };
}

export function damageUpdate(damage) {
  return {
    "system.health.damage.bashing": damage.bashing,
    "system.health.damage.lethal": damage.lethal,
    "system.health.damage.aggravated": damage.aggravated
  };
}

const sameDamage = (a, b) => WOUND_TYPES.every(k => a[k] === b[k]);
export { sameDamage };

/** Spirits have no health levels: damage comes off their Essence (world setting). */
export function usesEssence(actor) {
  if (actor?.system?.settings?.variant !== "spirit" || !game.settings.get(MODULE_ID, "spiritEssence")) return false;
  // Materialized (the Materialize charm switched on): physical, so damage goes on its health levels.
  const materialize = actor.items?.find(i => i.type === "Power" && i.system?.type === "wod.types.charm" && /^materiali[sz]e/i.test(i.name.trim()));
  return !materialize?.system?.isactive;
}

export const readEssence = actor => num(actor.system.advantages?.essence?.temporary);
export const essenceMax = actor => num(actor.system.advantages?.essence?.max);

/** Set current Essence, kept between 0 and the spirit's maximum. */
export function writeEssence(actor, value) {
  const max = essenceMax(actor);
  return actor.update({ "system.advantages.essence.temporary": Math.max(0, max > 0 ? Math.min(max, value) : value) });
}

/** Highest Essence the module lets a spirit's maximum be set to. */
export const ESSENCE_LIMIT = 50;

/** Set a spirit's maximum Essence; current Essence comes down with it if needed. */
export function writeEssenceMax(actor, value) {
  const max = Math.max(1, Math.min(ESSENCE_LIMIT, value));
  const update = { "system.advantages.essence.max": max };
  if (readEssence(actor) > max) update["system.advantages.essence.temporary"] = max;
  return actor.update(update);
}

/** Write new damage numbers and the derived values in one update. */
export async function writeDamage(actor, damage) {
  const derived = deriveHealth(actor.system, damage);
  await actor.update({ ...damageUpdate(damage), ...derivedUpdate(derived) }, { [MODULE_ID]: { health: true } });
  await syncIncapacitated(actor);
  return derived;
}

/* -------------------------------------------- */
/*  Token status icons                          */
/* -------------------------------------------- */

function hasStatus(id) {
  return CONFIG.statusEffects?.some(e => e.id === id);
}

async function setStatus(actor, id, active, overlay = false) {
  if (!hasStatus(id) || typeof actor.toggleStatusEffect !== "function") return false;
  if (actor.statuses?.has(id) === active) return false;
  await actor.toggleStatusEffect(id, { active, overlay });
  return true;
}

/**
 * Incapacitated icon while the health track is full (world setting).
 * Only removes the icon if the module put it there, so a GM's own marking isn't undone.
 */
export async function syncIncapacitated(actor) {
  if (!game.settings.get(MODULE_ID, "statusIcons")) return;
  const damage = readDamage(actor.system);
  const full = damage.bashing + damage.lethal + damage.aggravated >= maxHealth(actor.system) && maxHealth(actor.system) > 0;
  const ours = !!actor.getFlag(MODULE_ID, "autoIncap");
  if (full && !actor.statuses?.has("unconscious")) {
    if (await setStatus(actor, "unconscious", true)) await actor.setFlag(MODULE_ID, "autoIncap", true);
  }
  else if (!full && ours) {
    await setStatus(actor, "unconscious", false);
    await actor.unsetFlag(MODULE_ID, "autoIncap");
  }
}

/** Skull overlay for a target killed by damage that didn't fit on a full track. */
export async function markDead(actor, active) {
  if (!game.settings.get(MODULE_ID, "statusIcons")) return false;
  return setStatus(actor, "dead", active, true);
}

/**
 * Stunned: loses the next turn. Remembered with the combat round it happened in,
 * so the icon can come off when the round after next starts (see clearExpiredStuns).
 */
export async function markStunned(actor, active) {
  if (active) {
    const combat = game.combat?.started ? game.combat : null;
    await actor.setFlag(MODULE_ID, "stun", { combatId: combat?.id ?? null, round: combat?.round ?? null });
  }
  else if (actor.getFlag(MODULE_ID, "stun")) await actor.unsetFlag(MODULE_ID, "stun");
  if (game.settings.get(MODULE_ID, "statusIcons")) await setStatus(actor, "stun", active);
}

/** New round: stuns from two or more rounds ago (or from another combat) are over. */
export async function clearExpiredStuns(combat, { all = false } = {}) {
  for (const c of combat.combatants) {
    const actor = c.actor;
    const f = actor?.getFlag(MODULE_ID, "stun");
    if (!f) continue;
    if (all || f.combatId !== combat.id || combat.round >= (f.round ?? 0) + 2) await markStunned(actor, false);
  }
}

/* -------------------------------------------- */
/*  Token bar fix                               */
/* -------------------------------------------- */

/**
 * The system only recalculates health after sheet edits, and never for unlinked tokens
 * (it looks the actor up with game.actors.get). After any update that touches health,
 * one client recalculates the derived values and writes them if they're out of date.
 */
function isRunner(userId) {
  const gm = game.users.activeGM;
  return gm ? gm.isSelf : userId === game.user.id;
}

function touchesHealth(changes) {
  return !!foundry.utils.getProperty(changes, "system.health");
}

async function recalc(actor, options, userId) {
  if (!actor || options?.[MODULE_ID]?.health) return;
  if (!isRunner(userId)) return;
  const derived = deriveHealth(actor.system);
  const current = {
    max: num(actor.system.traits?.health?.totalhealthlevels?.max),
    value: num(actor.system.traits?.health?.totalhealthlevels?.value),
    woundlevel: actor.system.health?.damage?.woundlevel ?? "",
    woundpenalty: num(actor.system.health?.damage?.woundpenalty)
  };
  const differs = Object.keys(derived).some(k => derived[k] !== current[k]);
  if (!differs) return syncIncapacitated(actor);
  log.debug("health recalc", actor.name, current, "→", derived);
  await actor.update(derivedUpdate(derived), { [MODULE_ID]: { health: true } });
  await syncIncapacitated(actor);
}

export function registerHealthHooks() {
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (touchesHealth(changes)) recalc(actor, options, userId).catch(err => log.error("health recalc failed", err));
  });
  // Unlinked tokens store their changes in the token's actor delta.
  Hooks.on("updateToken", (tokenDoc, changes, options, userId) => {
    if (tokenDoc.actorLink) return;
    const delta = changes.delta ?? changes.actorData;
    if (delta && touchesHealth(delta)) recalc(tokenDoc.actor, options, userId).catch(err => log.error("health recalc failed", err));
  });
}
