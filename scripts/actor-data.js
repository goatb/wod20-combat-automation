/**
 * Read dice-pool values from worldofdarkness 4.2.12 actors and items.
 * Mirrors what the system's own weapon dialog reads (module/dialogs/dialog-weapon.js) without importing system code.
 */

import { MODULE_ID, NATURAL_AGG_FORMS } from "./config.js";
import { giftIgnoresPain, giftFireLethal, giftSoakParts, giftDamageParts, giftDifficultyMods, spurMods } from "./gifts.js";
import { charmSoakParts } from "./charms.js";
import { obtenebrationRating } from "./obtenebration.js";

const num = v => {
  const n = parseInt(v);
  return Number.isFinite(n) ? n : 0;
};

/** Sum active Bonus items and item bonuslist entries of a given type (mirrors the system's BonusHelper). */
export function sumBonuses(actor, type, settingtypes = null) {
  const matches = entry => {
    if (!entry || entry.type !== type || !entry.isactive) return false;
    if (!settingtypes) return true;
    return settingtypes.includes(entry.settingtype);
  };

  let total = 0;
  for (const item of actor.items) {
    if (item.type === "Bonus" && matches(item.system)) total += num(item.system.value);
    const list = item.system?.bonuslist;
    if (Array.isArray(list)) {
      for (const entry of list) {
        if (matches(entry)) total += num(entry.value);
      }
    }
  }
  return total;
}

/** Keys a Bonus entry may use to refer to an ability (key, or its talent/skill/knowledge label). */
function abilityKeys(key) {
  const cfg = CONFIG.worldofdarkness ?? {};
  return [key, cfg.talents?.[key], cfg.skills?.[key], cfg.knowledges?.[key]].filter(Boolean);
}

/** Attribute (or advantage such as willpower) used as the first dice trait. */
export function getAttribute(actor, key) {
  if (!key) return { key, label: "", value: 0, found: false };
  const sys = actor.system;
  const attr = sys.attributes?.[key];
  if (attr) {
    const value = num(attr.total ?? attr.value) + sumBonuses(actor, "attribute_dice_buff", [key]);
    return { key, label: game.i18n.localize(attr.label), value, found: true };
  }
  const adv = sys.advantages?.[key] ?? sys[key];
  if (adv?.roll !== undefined) {
    return { key, label: game.i18n.localize(adv.label ?? key), value: num(adv.roll), found: true };
  }
  return { key, label: key, value: 0, found: false };
}

/** Ability used as the second dice trait. "custom" means a secondary ability Trait item. */
export function getAbility(actor, key, secondaryId = "") {
  if (!key) return { key, label: "", value: 0, found: false };
  if (key === "custom") {
    const item = secondaryId ? actor.items.get(secondaryId) : null;
    if (!item) return { key, label: game.i18n.localize("WCA.Card.UnknownAbility"), value: 0, found: false };
    return { key, label: item.system.label || item.name, value: num(item.system.value), found: true };
  }
  const ability = actor.system.abilities?.[key];
  if (!ability) return { key, label: key, value: 0, found: false };
  const label = ability.altlabel ? ability.altlabel : game.i18n.localize(ability.label);
  const value = num(ability.value) + sumBonuses(actor, "ability_buff", abilityKeys(key));
  return { key, label, value, found: true };
}

/** Spirit sheets (Creature, variant "spirit") have Willpower, Rage, Gnosis and Essence, no attributes or abilities. */
export function isSpirit(actor) {
  return actor?.system?.settings?.variant === "spirit";
}

/**
 * The trait a spirit rolls in place of an attribute, as the system maps them for charms and gifts:
 * Strength → Rage, Dexterity and Stamina → Willpower, the rest → Gnosis. Advantages stay as they are.
 */
function spiritTrait(actor, key) {
  const adv = actor.system.advantages ?? {};
  if (!adv[key]) key = { strength: "rage", dexterity: "willpower", stamina: "willpower" }[key] ?? "gnosis";
  return { key, label: game.i18n.localize(adv[key]?.label ?? key), value: num(adv[key]?.permanent), found: true };
}

/** Same rule as the system's CombatHelper.ignoresPain, plus active Gifts such as Resist Pain. */
export function ignoresPain(actor) {
  return !!(actor.system.conditions?.isignoringpain || actor.system.conditions?.isfrenzy || giftIgnoresPain(actor));
}

/** Wound penalty as a (zero or negative) dice modifier. */
export function woundPenalty(actor) {
  if (isSpirit(actor) || ignoresPain(actor)) return 0;
  return Math.min(0, num(actor.system.health?.damage?.woundpenalty));
}

export function woundLevelLabel(actor) {
  const label = actor.system.health?.damage?.woundlevel;
  return label ? game.i18n.localize(label) : "";
}

export function willpowerAvailable(actor) {
  const wp = actor.system.advantages?.willpower;
  if (!wp) return 0;
  return num(wp.temporary);
}

export async function spendWillpower(actor) {
  const available = willpowerAvailable(actor);
  if (available < 1) return false;
  await actor.update({ "system.advantages.willpower.temporary": available - 1 });
  return true;
}

/** Plain description of a weapon item, stored on the card so later steps don't depend on the item still existing. */
export function describeWeapon(item) {
  const s = item.system;
  const isRanged = item.type === "Ranged Weapon";
  const isNatural = !!s.isnatural;
  const kind = isRanged ? "ranged" : ((isNatural || s.attack?.ability === "brawl") ? "brawl" : "melee");
  const systemType = ["bashing", "lethal", "aggravated"].includes(s.damage?.type) ? s.damage.type : "bashing";
  const damageType = systemType === "lethal" && firesBullets(item) ? "ballistic" : systemType;
  return {
    id: item.id,
    uuid: item.uuid,
    name: item.name,
    img: item.img,
    itemType: item.type,
    kind,
    isNatural,
    attack: {
      attribute: s.attack?.attribute ?? "",
      ability: s.attack?.ability ?? "",
      secondaryabilityid: s.attack?.secondaryabilityid ?? "",
      accuracy: num(s.attack?.accuracy),
      isrollable: s.attack?.isrollable !== false
    },
    damage: {
      attribute: s.damage?.attribute ?? "",
      bonus: num(s.damage?.bonus),
      type: damageType,
      typeMissing: systemType !== s.damage?.type,
      isrollable: s.damage?.isrollable !== false
    },
    difficulty: num(s.difficulty),
    difficultyVaries: num(s.difficulty) < 0,
    silver: !!item.getFlag?.(MODULE_ID, "silver"),
    edged: isEdged(item),
    tentacle: !!item.getFlag?.(MODULE_ID, "tentacle"),
    piercing: num(s.piercing)
  };
}

/**
 * Bladed weapon, for Baal's Caress (V20 p. 204: knives, swords, even claws and fingernails).
 * The weapon sheet's Edged box decides; left alone, lethal melee weapons and natural claws or talons count.
 */
export function isEdged(item) {
  if (item?.type !== "Melee Weapon") return false;
  const flag = item.getFlag?.(MODULE_ID, "edged");
  if (typeof flag === "boolean") return flag;
  if (item.system?.isnatural) return /claw|talon|nail/i.test(item.name ?? "");
  return item.system?.damage?.type === "lethal";
}

/** Lethal ranged weapons fired with Firearms are ballistic, unless the weapon sheet's Ballistic box says otherwise. */
export function firesBullets(item) {
  if (item?.type !== "Ranged Weapon") return false;
  return item.getFlag?.(MODULE_ID, "ballistic") ?? item.system?.attack?.ability === "firearms";
}

export function damageTypeLabel(type) {
  if (type === "ballistic") return game.i18n.localize("WCA.Type.ballistic");
  const key = CONFIG.worldofdarkness?.damageTypes?.[type];
  return key ? game.i18n.localize(key) : type;
}

/** Arms of the Abyss tentacle: Strength = Obtenebration + Potence, Dexterity = Obtenebration + Celerity (V20 p. 189). */
function tentacleAttribute(actor, key) {
  const extra = key === "strength" ? potence(actor) : key === "dexterity" ? celerity(actor) : null;
  if (extra === null) return null;
  return { key, label: game.i18n.localize(`WCA.Tentacle.${key}`), value: obtenebrationRating(actor) + extra };
}

/** Attack pool parts for a weapon: attribute + ability + accuracy + wound penalty. Spirits roll Willpower, with no ability. */
export function attackPool(actor, weapon) {
  // Named difficulty changes (Razor Claws, Spur Claws stuck in the attacker): already counted in baseDifficulty.
  const diffMods = [...giftDifficultyMods(actor, weapon), ...spurMods(actor)];
  const modTotal = sumParts(diffMods);
  if (isSpirit(actor)) {
    const key = actor.system.advantages?.[weapon.attack.attribute] ? weapon.attack.attribute : "willpower";
    const trait = spiritTrait(actor, key);
    const parts = [{ label: trait.label, value: trait.value }];
    if (weapon.attack.accuracy) parts.push({ label: game.i18n.localize("WCA.Card.Accuracy"), value: weapon.attack.accuracy });
    return { parts, baseDifficulty: (weapon.difficultyVaries ? 6 : weapon.difficulty) + modTotal, diffBonus: modTotal, diffMods, autoSuccesses: 0 };
  }
  const attr = (weapon.tentacle && tentacleAttribute(actor, weapon.attack.attribute)) || getAttribute(actor, weapon.attack.attribute);
  const abil = getAbility(actor, weapon.attack.ability, weapon.attack.secondaryabilityid);
  const parts = [];
  if (attr.key) parts.push({ label: attr.label, value: attr.value });
  if (abil.key) parts.push({ label: abil.label, value: abil.value });
  if (weapon.attack.accuracy) parts.push({ label: game.i18n.localize("WCA.Card.Accuracy"), value: weapon.attack.accuracy });
  // V20: each dot of Celerity adds a die to every Dexterity roll.
  // (a tentacle's Dexterity already has Celerity in it)
  const cel = weapon.attack.attribute === "dexterity" && !weapon.tentacle ? celerityDice(actor) : 0;
  if (cel) parts.push({ label: game.i18n.localize("WCA.Disc.Celerity"), value: cel });

  const wp = woundPenalty(actor);
  if (wp) parts.push({ label: woundLevelLabel(actor) || game.i18n.localize("WCA.Card.WoundPenalty"), value: wp });

  // difficulty modifiers from Bonus items, as the system applies them before opening its weapon dialog
  const diffBonus = sumBonuses(actor, "attribute_diff", [weapon.attack.attribute])
    + sumBonuses(actor, "ability_diff", abilityKeys(weapon.attack.ability))
    + modTotal;
  const autoSuccesses = sumBonuses(actor, "attribute_auto_buff", [weapon.attack.attribute]);
  const baseDifficulty = weapon.difficultyVaries ? 6 : weapon.difficulty;

  return { parts, baseDifficulty: baseDifficulty + diffBonus, diffBonus, diffMods, autoSuccesses };
}

/** The trait behind a weapon's damage (Rage for a spirit's Strength). */
export function damageAttribute(actor, weapon) {
  const key = weapon.damage.attribute;
  if (isSpirit(actor)) return spiritTrait(actor, key);
  return (weapon.tentacle && tentacleAttribute(actor, key)) || getAttribute(actor, key);
}

/** Damage pool parts: damage attribute + weapon bonus + extra attack successes (+ wound penalty if the system says so). */
export function damagePool(actor, weapon, netSuccesses) {
  const parts = [];
  if (weapon.damage.attribute) {
    const attr = damageAttribute(actor, weapon);
    parts.push({ label: attr.label, value: attr.value });
  }
  if (weapon.damage.bonus) parts.push({ label: game.i18n.localize("WCA.Card.WeaponDamage"), value: weapon.damage.bonus });
  // V20: Potence adds a die per dot to Strength rolls; in melee and brawl its successes count toward damage.
  const pot = weapon.damage.attribute === "strength" && weapon.kind !== "ranged" && !weapon.tentacle ? potence(actor) : 0;
  if (pot) parts.push({ label: game.i18n.localize("WCA.Disc.Potence"), value: pot, potence: true });
  parts.push(...giftDamageParts(actor, weapon));
  const extra = Math.max(0, netSuccesses - 1);
  if (extra) parts.push({ label: game.i18n.localize("WCA.Card.ExtraSuccesses"), value: extra });
  if (CONFIG.worldofdarkness?.usePenaltyDamage) {
    const wp = woundPenalty(actor);
    if (wp) parts.push({ label: woundLevelLabel(actor) || game.i18n.localize("WCA.Card.WoundPenalty"), value: wp });
  }
  return { parts, potence: pot };
}

export function sumParts(parts) {
  return parts.reduce((s, p) => s + num(p.value), 0);
}

/** Weapons an actor can attack with through the module. */
export function attackWeapons(actor) {
  return actor.items.filter(i => (i.type === "Melee Weapon" || i.type === "Ranged Weapon") && i.system.attack?.isrollable !== false);
}

/* -------------------------------------------- */
/*  Defense                                     */
/* -------------------------------------------- */

function woundPart(actor) {
  const wp = woundPenalty(actor);
  return wp ? [{ label: woundLevelLabel(actor) || game.i18n.localize("WCA.Card.WoundPenalty"), value: wp }] : [];
}

/**
 * Dice pool for a defense roll.
 * Dodge uses the Dodge talent when the character sheet shows it (W20-style sheets), otherwise Athletics (V20 p. 275).
 * @param {"dodge"|"blockBrawl"|"blockMelee"} kind
 */
export function defensePool(actor, kind) {
  const diffMods = spurMods(actor);
  const modTotal = sumParts(diffMods);
  if (isSpirit(actor)) {
    const trait = spiritTrait(actor, "willpower");
    return { parts: [{ label: trait.label, value: trait.value }], diffBonus: modTotal, diffMods, autoSuccesses: 0 };
  }
  const dex = getAttribute(actor, "dexterity");
  let abilityKey = "brawl";
  if (kind === "blockMelee") abilityKey = "melee";
  if (kind === "dodge") abilityKey = actor.system.abilities?.dodge?.isvisible ? "dodge" : "athletics";
  const abil = getAbility(actor, abilityKey);
  const parts = [{ label: dex.label, value: dex.value }, { label: abil.label, value: abil.value }];
  // V20: each dot of Celerity adds a die to every Dexterity roll.
  const cel = celerityDice(actor);
  if (cel) parts.push({ label: game.i18n.localize("WCA.Disc.Celerity"), value: cel });
  parts.push(...woundPart(actor));
  const diffBonus = sumBonuses(actor, "attribute_diff", ["dexterity"]) + sumBonuses(actor, "ability_diff", abilityKeys(abilityKey)) + modTotal;
  const autoSuccesses = sumBonuses(actor, "attribute_auto_buff", ["dexterity"]);
  return { parts, diffBonus, diffMods, autoSuccesses };
}

/* -------------------------------------------- */
/*  Soak                                        */
/* -------------------------------------------- */

/** Rating of a discipline Power item found by name (the system has no fixed keys for disciplines). */
export function disciplineRating(actor, name) {
  const item = actor.items.find(i => i.type === "Power"
    && i.system?.type === "wod.types.discipline"
    && i.name.trim().toLowerCase() === name);
  return item ? num(item.system.value) : 0;
}

export const fortitude = actor => disciplineRating(actor, "fortitude");
export const potence = actor => disciplineRating(actor, "potence");
export const celerity = actor => disciplineRating(actor, "celerity");

/** Celerity dice for Dexterity rolls: dots spent on extra actions this round don't count (V20 p. 150). */
export function celerityDice(actor) {
  const cel = celerity(actor);
  const f = actor?.getFlag?.(MODULE_ID, "celerity");
  const combat = game.combat;
  const used = combat?.started && f && f.combatId === combat.id && f.round === combat.round ? (parseInt(f.n) || 0) : 0;
  return Math.max(0, cel - used);
}

/** Active shapeshifter form key (homid, glabro, crinos, hispo, lupus), or null for actors without forms. */
export function activeForm(actor) {
  const shapes = actor.system.shapes;
  if (!shapes) return null;
  for (const [key, shape] of Object.entries(shapes)) {
    if (shape?.isactive) return key;
  }
  return "homid";
}

/** Breed form (W20 p. 255): homid → homid, lupus → lupus, metis → crinos. */
export function breedInfo(actor) {
  const breed = String(actor.system.breed ?? "").split(".").pop().toLowerCase();
  const form = { homid: "homid", lupus: "lupus", metis: "crinos" }[breed] ?? null;
  return { breed, form, isMetis: breed === "metis" };
}

/** Armor's rating against bullets (field the module adds to the armor sheet), or null when it's left empty. */
export function ballisticRating(item) {
  const v = parseInt(item?.getFlag?.(MODULE_ID, "ballisticSoak"));
  return Number.isFinite(v) ? v : null;
}

/** Equipped armor that counts in the actor's current form (same filter as the system's totals.js). */
export function equippedArmor(actor) {
  const form = activeForm(actor);
  return actor.items.filter(i => {
    if (i.type !== "Armor" || !i.system?.isequipped) return false;
    if (!form) return true;
    return !!i.system.forms?.[`has${form}`];
  }).map(i => ({
    id: i.id,
    name: i.name,
    bashing: num(i.system.soak?.bashing),
    lethal: num(i.system.soak?.lethal),
    ballistic: ballisticRating(i) ?? num(i.system.soak?.lethal),
    aggravated: num(i.system.soak?.aggravated)
  }));
}

/**
 * Work out what a target soaks with against one hit.
 * Implements the module's soak rules (see README "Soak rules"); the system's single combined soak number isn't used.
 *
 * @param {Actor} actor
 * @param {object} hit
 * @param {string} hit.type          damage type on the card
 * @param {number} hit.piercing      armor piercing (weapon or ammo); reduces the armor part only
 * @param {boolean} hit.fireOrSun    armor doesn't protect at all
 * @param {number} hit.weaponRating  weapon damage rating, for the armor-to-bashing house rule
 * @param {boolean} hit.natural      claws, fangs and other natural weapons (Skin of the Adder)
 * @param {{HUMAN_TYPES:string[], SHIFTER_TYPES:string[]}} rules
 */
export function soakPlan(actor, { type, piercing = 0, fireOrSun = false, weaponRating = 0, silver = false, staminaPenalty = null, natural = false }, { HUMAN_TYPES, SHIFTER_TYPES }) {
  const i18n = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
  const notes = [];
  const typeIn = type;

  // Bullets: lethal damage that armor stops with its ballistic rating.
  const ballistic = type === "ballistic";
  if (ballistic) type = "lethal";

  // Aggravated damage against humans is recorded as lethal (V20 p. 285).
  if (type === "aggravated" && HUMAN_TYPES.includes(actor.type)) {
    type = "lethal";
    notes.push(i18n("WCA.Soak.AggAsLethal"));
  }

  // Gifts such as Master of Fire: fire is soaked as lethal.
  const fireGift = fireOrSun && type === "aggravated" ? giftFireLethal(actor) : null;
  if (fireGift) {
    type = "lethal";
    notes.push(i18n("WCA.Gift.FireLethal", { name: fireGift.name }));
  }

  const armor = fireOrSun ? [] : equippedArmor(actor);
  if (fireOrSun) notes.push(i18n("WCA.Soak.FireOrSun"));
  const armorRating = t => armor.reduce((s, a) => s + a[t], 0);
  const armorAfterAP = t => Math.max(0, armorRating(t) - Math.max(0, piercing));

  // House rule: armor whose rating (after piercing) + 1 reaches the weapon's damage turns the hit into bashing. Never aggravated.
  let converted = false;
  if ((typeIn === "lethal" || ballistic) && type === "lethal") {
    const rating = armorAfterAP(typeIn);
    if (rating > 0 && rating + 1 >= weaponRating) {
      type = "bashing";
      converted = true;
      notes.push(i18n("WCA.Soak.Converted", { armor: rating, weapon: weaponRating }));
    }
  }

  const parts = [];
  const spirit = isSpirit(actor);
  // Skin of the Adder (V20 p. 209): soak difficulty 5 (not for fire or sunlight, table decision); Stamina soaks aggravated claws and fangs (not fire or sunlight).
  const adder = !spirit && !!actor.getFlag?.(MODULE_ID, "adder");

  if (spirit) {
    // Spirits soak everything with permanent Willpower (as the system does).
    const wp = num(actor.system.advantages?.willpower?.permanent);
    parts.push({ label: i18n("WCA.Soak.Willpower"), value: wp });
    parts.push(...charmSoakParts(actor));
  }
  else {
    let staminaSoaks = actor.system.settings?.soak?.[type]?.isrollable !== false;
    let breedBlocked = false;
    // W20 p. 256: a werewolf can't soak silver with Stamina in any form (armor still counts).
    if (silver && actor.type === "Werewolf") {
      staminaSoaks = false;
      breedBlocked = true;
      notes.push(i18n("WCA.Soak.Silver"));
    }
    if (!breedBlocked && type === "aggravated" && SHIFTER_TYPES.includes(actor.type)) {
      const { form, isMetis } = breedInfo(actor);
      if (!isMetis && form && activeForm(actor) === form) {
        staminaSoaks = false;
        breedBlocked = true;
        notes.push(i18n("WCA.Soak.BreedForm"));
      }
    }
    if (!staminaSoaks && !breedBlocked && adder && natural && type === "aggravated" && !fireOrSun) {
      staminaSoaks = true;
      notes.push(i18n("WCA.DiscCombat.AdderSoak"));
    }
    if (staminaSoaks) {
      const sta = getAttribute(actor, "stamina");
      parts.push({ label: sta.label, value: sta.value });
      // Obtenebration smothering: dice off the Stamina part (never below 0 Stamina).
      if (staminaPenalty?.value > 0 && sta.value > 0) {
        const cut = Math.min(staminaPenalty.value, sta.value);
        parts.push({ label: staminaPenalty.label, value: -cut });
        if (cut >= sta.value && actor.type !== "Vampire") notes.push(i18n("WCA.Obt.Asphyxiate"));
      }
    }
    else if (!breedBlocked) {
      notes.push(i18n("WCA.Soak.NoStamina", { type: game.i18n.localize(CONFIG.worldofdarkness?.damageTypes?.[type] ?? type) }));
    }

    const fort = fortitude(actor);
    if (fort) parts.push({ label: i18n("WCA.Soak.Fortitude"), value: fort });
  }

  if (!spirit) parts.push(...giftSoakParts(actor));
  const buff = sumBonuses(actor, "soak_buff");
  if (buff) parts.push({ label: i18n("WCA.Soak.Bonus"), value: buff });

  const armorType = ballistic ? "ballistic" : type;
  const rawArmor = armorRating(armorType);
  const effArmor = armorAfterAP(armorType);
  if (rawArmor > 0) {
    const label = armor.filter(a => a[armorType] > 0).map(a => a.name).join(", ") || i18n("WCA.Soak.Armor");
    parts.push({ label, value: effArmor });
    if (piercing > 0) notes.push(i18n("WCA.Soak.Piercing", { n: Math.min(piercing, rawArmor) }));
  }

  const diffMod = sumBonuses(actor, "soak_diff");
  const diffMax = adder && !fireOrSun ? 5 : null;
  if (diffMax) notes.push(i18n("WCA.DiscCombat.AdderDiff"));
  const dice = parts.reduce((s, p) => s + num(p.value), 0);

  return { typeIn, type, converted, parts, dice, diffMod, diffMax, notes, armor: armor.filter(a => a[armorType] > 0).map(a => ({ id: a.id, name: a.name, rating: a[armorType] })) };
}

/** Soak difficulty for a plan: the base (setting or fire heat) plus Bonus items, capped by Skin of the Adder. */
export function soakDifficulty(base, plan) {
  const d = base + (plan?.diffMod ?? 0);
  return plan?.diffMax ? Math.min(d, plan.diffMax) : d;
}

/**
 * Table rule for werewolves' bites and claws (world setting, toggleable):
 * - not available in Homid form;
 * - aggravated becomes lethal outside the forms in NATURAL_AGG_FORMS (bites: Crinos and Hispo; claws: Crinos).
 * Weapons are matched by name (comma-separated list in the settings). Werewolf actors only.
 * @returns {{applies: boolean, hidden: boolean, lethal: boolean, form: string|null}}
 */
export function naturalWeaponRule(actor, item) {
  const none = { applies: false, hidden: false, lethal: false, form: null };
  if (!game.settings.get(MODULE_ID, "werewolfNaturalWeapons")) return none;
  if (actor?.type !== "Werewolf" || item?.type !== "Melee Weapon") return none;
  const names = String(game.settings.get(MODULE_ID, "werewolfNaturalWeaponNames") ?? "")
    .split(",").map(n => n.trim().toLowerCase()).filter(Boolean);
  const name = item.name.toLowerCase();
  if (!names.some(n => name.includes(n))) return none;
  const form = activeForm(actor);
  const key = Object.keys(NATURAL_AGG_FORMS).find(k => k !== "default" && name.includes(k)) ?? "default";
  const aggForms = NATURAL_AGG_FORMS[key];
  return {
    applies: true,
    form,
    hidden: form === "homid",
    lethal: !aggForms.includes(form) && item.system.damage?.type === "aggravated"
  };
}

/** Loaded rounds of a ranged weapon. Tracked only when the world setting is on and the weapon has a clip size. */
export function ammoInfo(item) {
  const max = num(item?.system?.clip?.max);
  const value = Math.max(0, num(item?.system?.clip?.value));
  const tracked = item?.type === "Ranged Weapon" && max > 0 && game.settings.get(MODULE_ID, "trackAmmo");
  return { tracked, value, max };
}

/** Fire modes a weapon offers (keys of FIRE_MODES). */
export function fireModes(item, FIRE_MODES) {
  if (item?.type !== "Ranged Weapon") return ["single"];
  return Object.entries(FIRE_MODES).filter(([, m]) => !m.flag || item.system?.mode?.[m.flag]).map(([k]) => k);
}
