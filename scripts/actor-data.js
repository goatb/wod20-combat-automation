/**
 * Read dice-pool values from worldofdarkness 4.2.12 actors and items.
 * Mirrors what the system's own weapon dialog reads (module/dialogs/dialog-weapon.js) without importing system code.
 */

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

/** Same rule as the system's CombatHelper.ignoresPain. */
export function ignoresPain(actor) {
  return !!(actor.system.conditions?.isignoringpain || actor.system.conditions?.isfrenzy);
}

/** Wound penalty as a (zero or negative) dice modifier. */
export function woundPenalty(actor) {
  if (ignoresPain(actor)) return 0;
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
  const damageType = ["bashing", "lethal", "aggravated"].includes(s.damage?.type) ? s.damage.type : "bashing";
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
      typeMissing: damageType !== s.damage?.type,
      isrollable: s.damage?.isrollable !== false
    },
    difficulty: num(s.difficulty),
    difficultyVaries: num(s.difficulty) < 0,
    piercing: num(s.piercing)
  };
}

export function damageTypeLabel(type) {
  const key = CONFIG.worldofdarkness?.damageTypes?.[type];
  return key ? game.i18n.localize(key) : type;
}

/** Attack pool parts for a weapon: attribute + ability + accuracy + wound penalty. */
export function attackPool(actor, weapon) {
  const attr = getAttribute(actor, weapon.attack.attribute);
  const abil = getAbility(actor, weapon.attack.ability, weapon.attack.secondaryabilityid);
  const parts = [];
  if (attr.key) parts.push({ label: attr.label, value: attr.value });
  if (abil.key) parts.push({ label: abil.label, value: abil.value });
  if (weapon.attack.accuracy) parts.push({ label: game.i18n.localize("WCA.Card.Accuracy"), value: weapon.attack.accuracy });

  const wp = woundPenalty(actor);
  if (wp) parts.push({ label: woundLevelLabel(actor) || game.i18n.localize("WCA.Card.WoundPenalty"), value: wp });

  // difficulty modifiers from Bonus items, as the system applies them before opening its weapon dialog
  const diffBonus = sumBonuses(actor, "attribute_diff", [weapon.attack.attribute])
    + sumBonuses(actor, "ability_diff", abilityKeys(weapon.attack.ability));
  const autoSuccesses = sumBonuses(actor, "attribute_auto_buff", [weapon.attack.attribute]);
  const baseDifficulty = weapon.difficultyVaries ? 6 : weapon.difficulty;

  return { parts, baseDifficulty: baseDifficulty + diffBonus, diffBonus, autoSuccesses };
}

/** Damage pool parts: damage attribute + weapon bonus + extra attack successes (+ wound penalty if the system says so). */
export function damagePool(actor, weapon, netSuccesses) {
  const parts = [];
  if (weapon.damage.attribute) {
    const attr = getAttribute(actor, weapon.damage.attribute);
    parts.push({ label: attr.label, value: attr.value });
  }
  if (weapon.damage.bonus) parts.push({ label: game.i18n.localize("WCA.Card.WeaponDamage"), value: weapon.damage.bonus });
  const extra = Math.max(0, netSuccesses - 1);
  if (extra) parts.push({ label: game.i18n.localize("WCA.Card.ExtraSuccesses"), value: extra });
  if (CONFIG.worldofdarkness?.usePenaltyDamage) {
    const wp = woundPenalty(actor);
    if (wp) parts.push({ label: woundLevelLabel(actor) || game.i18n.localize("WCA.Card.WoundPenalty"), value: wp });
  }
  return { parts };
}

export function sumParts(parts) {
  return parts.reduce((s, p) => s + num(p.value), 0);
}

/** Weapons an actor can attack with through the module. */
export function attackWeapons(actor) {
  return actor.items.filter(i => (i.type === "Melee Weapon" || i.type === "Ranged Weapon") && i.system.attack?.isrollable !== false);
}
