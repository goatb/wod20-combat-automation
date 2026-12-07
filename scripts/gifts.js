import { MODULE_ID } from "./config.js";

/**
 * Gift effects. Each Gift (a Power item of type wod.types.gift) can carry effect fields, set on its item sheet
 * and stored in the flag "gift". They count while the Gift's own "active" toggle is on, or always if "Always on"
 * is checked. A Gift with no saved fields uses the preset for its name, if there is one.
 */

const num = v => {
  const n = parseInt(v);
  return Number.isFinite(n) ? n : 0;
};

export const GIFT_DEFAULTS = {
  damage: 0,          // extra damage dice
  damageMatch: "",    // comma list of weapon names it applies to; empty = natural weapons (bite, claw...)
  soak: 0,            // extra soak dice
  initiative: 0,      // added to the initiative rating
  ignorePain: false,  // no wound penalties
  fireLethal: false,  // fire is soaked as lethal instead of aggravated
  passive: false      // counts even when the Gift isn't toggled active
};

/** Presets by Gift name (lower case). Numbers are editable on the Gift's sheet. */
export const GIFT_PRESETS = {
  "razor claws": { damage: 1, damageMatch: "claw" },
  "resist pain": { ignorePain: true },
  "spirit of the fray": { initiative: 10 },
  "master of fire": { fireLethal: true, passive: true }
};

export function isGift(item) {
  return item?.type === "Power" && item.system?.type === "wod.types.gift";
}

export function presetFor(item) {
  const p = GIFT_PRESETS[String(item?.name ?? "").trim().toLowerCase()];
  return p ? { ...GIFT_DEFAULTS, ...p } : null;
}

/** The Gift's effect fields: saved ones, else the name preset, else null. */
export function giftEffects(item) {
  const saved = item?.getFlag?.(MODULE_ID, "gift");
  if (saved) return { ...GIFT_DEFAULTS, ...saved };
  return presetFor(item);
}

/** Gifts whose effects count right now, as [{ name, fx }]. */
export function activeGiftEffects(actor) {
  if (!actor?.items) return [];
  const out = [];
  for (const item of actor.items) {
    if (!isGift(item)) continue;
    const fx = giftEffects(item);
    if (!fx) continue;
    if (!item.system.isactive && !fx.passive) continue;
    out.push({ name: item.name, fx });
  }
  return out;
}

export const giftIgnoresPain = actor => activeGiftEffects(actor).some(g => g.fx.ignorePain);
export const giftFireLethal = actor => activeGiftEffects(actor).find(g => g.fx.fireLethal) ?? null;
export const giftInitiative = actor => activeGiftEffects(actor).reduce((s, g) => s + num(g.fx.initiative), 0);

/** Soak parts from active Gifts. */
export function giftSoakParts(actor) {
  return activeGiftEffects(actor).filter(g => num(g.fx.soak)).map(g => ({ label: g.name, value: num(g.fx.soak) }));
}

function naturalNames() {
  try {
    return String(game.settings.get(MODULE_ID, "werewolfNaturalWeaponNames") ?? "");
  }
  catch {
    return "bite, claw";
  }
}

const splitNames = s => String(s ?? "").split(",").map(n => n.trim().toLowerCase()).filter(Boolean);

/** Does a Gift's damage bonus apply to this weapon? (weapon = describeWeapon output) */
export function giftAppliesTo(fx, weapon) {
  if (!weapon || weapon.kind === "ranged" || weapon.kind === "fire") return false;
  const name = String(weapon.name ?? "").toLowerCase();
  const match = splitNames(fx.damageMatch);
  if (match.length) return match.some(n => name.includes(n));
  return !!weapon.isNatural || splitNames(naturalNames()).some(n => name.includes(n));
}

/** Damage parts from active Gifts for an attack with this weapon. */
export function giftDamageParts(actor, weapon) {
  return activeGiftEffects(actor)
    .filter(g => num(g.fx.damage) && giftAppliesTo(g.fx, weapon))
    .map(g => ({ label: g.name, value: num(g.fx.damage) }));
}
