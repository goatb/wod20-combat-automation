import { creatureForm } from "./effects.js";
import { log } from "./logger.js";

/**
 * Attribute bonuses of a Creature's forms (the Mockery Breeds' "Shapechange - Dagon" and the like).
 *
 * System 4.2.12 bug: ticking the form switches its Bonus items on, but the system then saves the whole actor from a
 * copy made before that, which switches them off again and keeps the old totals. Unlinked tokens are never
 * recalculated at all. So:
 * - guardForms() keeps those whole-actor saves from touching the form items and their markers;
 * - when a form changes, settleForms() switches its bonuses in one go (so the system has nothing left to switch),
 *   waits until the system's saves are over and puts the totals right. It keeps watching for a while after that:
 *   every connected owner's client runs the system's saves, and a slow one can arrive late.
 */
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;

/** No update of the actor for this long: the system is done with it. */
export const QUIET_MS = 700;
/** How long a form that is right stays watched. */
export const WATCH_MS = 8000;
const MAX_ROUNDS = 10;

/** The form power a Bonus item belongs to, or null. */
function formOf(actor, item) {
  if (item?.type !== "Bonus") return null;
  const parent = actor.items.get(item.system?.parentid);
  return parent && creatureForm(actor, parent) ? parent : null;
}

const formBonuses = actor => actor.items.filter(i => formOf(actor, i));

/** Active attribute_buff points on an attribute, as the system counts them. */
function buffs(actor, key) {
  let sum = 0;
  for (const i of actor.items) {
    if (i.type === "Bonus" && i.system.isactive && i.system.type === "attribute_buff" && i.system.settingtype === key) sum += num(i.system.value);
    for (const b of i.system.bonuslist ?? []) if (b.isactive && b.type === "attribute_buff" && b.settingtype === key) sum += num(b.value);
  }
  return sum;
}

/** Rage above Willpower comes off Charisma and Manipulation (system rule and setting). */
function ragePenalty(actor, key) {
  if (!["charisma", "manipulation"].includes(key) || !actor.system.settings?.hasrage) return 0;
  if (CONFIG.worldofdarkness.wererwolfrageSettings === false) return 0;
  const { rage, willpower } = actor.system.advantages;
  return Math.max(0, num(rage?.roll) - num(willpower?.roll));
}

/** What is wrong right now: { items: updates for Bonus items } or { totals: actor update }, or null when all is right. */
export function formFixes(actor) {
  const bonuses = formBonuses(actor);
  const items = bonuses
    .filter(b => !!b.system.isactive !== !!formOf(actor, b).system.isactive)
    .map(b => ({ _id: b.id, "system.isactive": !!formOf(actor, b).system.isactive }));
  if (items.length) return { items };

  const totals = {};
  for (const key of new Set(bonuses.filter(b => b.system.type === "attribute_buff").map(b => b.system.settingtype))) {
    const attr = actor.system.attributes?.[key];
    if (!attr) continue;
    const total = num(attr.value) + num(attr.bonus) + buffs(actor, key) - ragePenalty(actor, key);
    if (num(attr.total) !== total) totals[`system.attributes.${key}.total`] = total;
  }
  if (!Object.keys(totals).length) return null;
  const stamina = totals["system.attributes.stamina.total"];
  if (stamina !== undefined) {
    for (const type of ["bashing", "lethal", "aggravated"]) {
      if (actor.system.settings?.soak?.[type]?.isrollable) totals[`system.soak.${type}`] = stamina;
    }
  }
  // World actors: the system also redoes movement. It ignores unlinked tokens.
  if (!actor.isToken) totals["system.settings.isupdated"] = false;
  return { totals };
}

const pending = new Map();

function forget(actor, entry) {
  clearTimeout(entry.timer);
  if (pending.get(actor.uuid) === entry) pending.delete(actor.uuid);
}

const failed = (actor, entry) => err => {
  forget(actor, entry);
  log.error("form bonuses failed", err);
};

function wait(actor, entry) {
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => settle(actor, entry).catch(failed(actor, entry)), QUIET_MS);
}

async function settle(actor, entry) {
  const fix = formFixes(actor);
  if (!fix) {
    entry.timer = setTimeout(() => forget(actor, entry), WATCH_MS);
    return;
  }
  if (entry.rounds >= MAX_ROUNDS) {
    forget(actor, entry);
    log.warn("form bonuses: the system keeps changing them back", actor.name);
    return;
  }
  entry.rounds += 1;
  if (fix.items) await actor.updateEmbeddedDocuments("Item", fix.items);
  else await actor.update(fix.totals);
  wait(actor, entry);
}

export async function settleForms(actor) {
  const entry = pending.get(actor.uuid) ?? {};
  entry.rounds = 0;
  pending.set(actor.uuid, entry);
  wait(actor, entry);
  const fix = formFixes(actor);
  if (fix?.items) await actor.updateEmbeddedDocuments("Item", fix.items).catch(failed(actor, entry));
}

/** Something else on the actor changed while a form is settling: wait for quiet again. */
function postpone(actor) {
  const entry = actor && pending.get(actor.uuid);
  if (entry) wait(actor, entry);
}

/**
 * The system's whole-actor saves carry an older copy of every item and marker. Take the on/off state of forms and
 * their bonuses out of them, and markers that are gone by now (saving those would bring them back).
 */
export function guardForms(actor, changes) {
  if (actor.type !== "Creature") return;
  if (Array.isArray(changes.items)) {
    for (const c of changes.items) {
      const item = actor.items.get(c._id);
      if (item && c.system && "isactive" in c.system && (creatureForm(actor, item) || formOf(actor, item))) delete c.system.isactive;
    }
  }
  if (Array.isArray(changes.effects)) {
    changes.effects = changes.effects.filter(e => actor.effects.get(e._id) || ![...(e.statuses ?? [])].some(s => s.startsWith("wca-form-")));
  }
}

export function registerFormHooks() {
  Hooks.on("preUpdateActor", guardForms);
  Hooks.on("updateActor", postpone);
  Hooks.on("updateItem", (item, changes, options, userId) => {
    const actor = item.parent;
    if (!(actor instanceof Actor)) return;
    if (userId === game.user.id && changes.system && "isactive" in changes.system && creatureForm(actor, item)) settleForms(actor);
    else postpone(actor);
  });
}
