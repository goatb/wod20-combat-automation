import { MODULE_ID, WEAPON_TYPES, escapeHTML as esc, successText } from "./config.js";
import { disciplineRating, getAttribute, getAbility, potence, spendWillpower, willpowerAvailable, damageTypeLabel } from "./actor-data.js";
import { hasBlood, spendBlood, recalcTotals } from "./blood.js";
import { rollPool } from "./dice.js";
import { log } from "./logger.js";

/**
 * V20 combat disciplines: discipline weapons, forms and toggles.
 *
 * - Feral Claws (Protean 2): Strength + 1 aggravated. 1 blood to grow them, then they last the scene.
 * - Tongue of the Asp (Serpentis 2): Strength aggravated, difficulty 6.
 * - Skin of the Adder (Serpentis 3): 1 blood + 1 Willpower. Soak difficulty 5, Stamina soaks aggravated claws
 *   and fangs, +1 die on the bite, Appearance 1.
 * - Baal's Caress (Quietus 4): a bladed weapon does aggravated damage; 1 blood per hit, paid at the damage step.
 * - Taste of Death (Quietus 5): spit blood, Stamina + Athletics, 2 aggravated dice per blood point.
 * - Horrid Form (Vicissitude 4): 2 blood. Physical +3, Social 0, brawl damage +1.
 * - Chiropteran Marauder (Vicissitude 6): 3 blood. Horrid Form, plus wing claws (Strength + 2 aggravated) once
 *   extended with Strength + Medicine (difficulty 6).
 *
 * Powers are keyed off the discipline's rating (the discipline Power item, as for Celerity and Potence),
 * not the power items: NPCs often have only the dots.
 * A weapon item the player made with the power's name (e.g. "Feral Claws") gets the same rules;
 * otherwise the weapon picker lists a weapon that isn't saved on the actor.
 */

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;

/** "[2] The Tongue of the Asp" → "tongueoftheasp" */
export const normName = s => String(s ?? "").toLowerCase().replace(/^\s*\[\d+\]\s*/, "").replace(/^the\s+/, "").replace(/[^a-z]/g, "");

const SOCIAL = ["charisma", "manipulation", "appearance"];
const PHYSICAL = ["strength", "dexterity", "stamina"];

const brawl = (bonus, type) => ({
  isnatural: true,
  isequipped: true,
  difficulty: 6,
  attack: { attribute: "dexterity", ability: "brawl", accuracy: 0, isrollable: true },
  damage: { attribute: "strength", bonus, type, isrollable: true }
});

/** The discipline weapons. ids are fixed so the picker and "last weapon" can find them again. */
export const DISC_WEAPONS = {
  feralClaws: { id: "wcaFeralClaws000", names: ["feralclaws"], discipline: "protean", level: 2, type: "Melee Weapon", system: brawl(1, "aggravated") },
  asp: { id: "wcaTongueAsp0000", names: ["tongueoftheasp", "tongueofasp"], discipline: "serpentis", level: 2, type: "Melee Weapon", system: brawl(0, "aggravated") },
  tasteOfDeath: {
    id: "wcaTasteDeath000", names: ["tasteofdeath"], discipline: "quietus", level: 5, type: "Ranged Weapon",
    system: {
      isnatural: false, isequipped: true, difficulty: 6,
      attack: { attribute: "stamina", ability: "athletics", accuracy: 0, isrollable: true },
      damage: { attribute: "", bonus: 0, type: "aggravated", isrollable: true }
    }
  },
  marauder: {
    id: "wcaWingClaws0000", names: ["wingclaws"], discipline: "vicissitude", level: 6, type: "Melee Weapon", system: brawl(2, "aggravated"),
    available: actor => form(actor)?.form === "marauder" && !!form(actor)?.claws
  }
};

/** Which discipline weapon an item is: the module's flag, or a weapon item named like the power. */
export function discWeaponKey(item) {
  if (!item || !WEAPON_TYPES.includes(item.type)) return null;
  const flag = item.getFlag?.(MODULE_ID, "discWeapon");
  if (flag && DISC_WEAPONS[flag]) return flag;
  const name = normName(item.name);
  return Object.keys(DISC_WEAPONS).find(k => DISC_WEAPONS[k].names.includes(name)) ?? null;
}

export const isPseudoWeapon = item => !!item?.getFlag?.(MODULE_ID, "discWeapon") && !item.actor?.items?.get?.(item.id);

function pseudo(actor, key) {
  const def = DISC_WEAPONS[key];
  return new CONFIG.Item.documentClass({
    _id: def.id,
    name: t(`WCA.DiscCombat.Weapon.${key}`),
    type: def.type,
    system: foundry.utils.deepClone(def.system),
    flags: { [MODULE_ID]: { discWeapon: key } }
  }, { parent: actor });
}

/** Weapons the picker lists for the actor's disciplines (only those it has no weapon item for). */
export function disciplineWeapons(actor) {
  if (!actor?.items) return [];
  const own = new Set(actor.items.filter(i => WEAPON_TYPES.includes(i.type)).map(discWeaponKey).filter(Boolean));
  const out = [];
  for (const [key, def] of Object.entries(DISC_WEAPONS)) {
    if (own.has(key) || disciplineRating(actor, def.discipline) < def.level) continue;
    if (def.available && !def.available(actor)) continue;
    out.push(pseudo(actor, key));
  }
  return out;
}

/* -------------------------------------------- */
/*  State on the actor                          */
/* -------------------------------------------- */

const flag = (actor, key) => actor?.getFlag?.(MODULE_ID, key) ?? null;
export const baalOn = actor => !!flag(actor, "baal") && disciplineRating(actor, "quietus") >= 4;
export const adderOn = actor => !!flag(actor, "adder");
export const form = actor => flag(actor, "horridForm");

function currentSceneId(token) {
  const doc = token?.document ?? token;
  return doc?.parent?.id ?? canvas?.scene?.id ?? null;
}

/**
 * Feral Claws last a scene (V20 p. 199). The module counts them as out until they're retracted on the
 * token HUD, the combat they were grown in ends, or they're used on another Foundry scene.
 */
export function clawsOut(actor, token = null) {
  const f = flag(actor, "feralClaws");
  if (!f) return false;
  if (f.sceneId && f.sceneId !== currentSceneId(token)) return false;
  if (f.combatId && !game.combats?.get?.(f.combatId)) return false;
  return true;
}

async function growClaws(actor, token) {
  if (!await spendBlood(actor, 1)) return false;
  const combat = game.combat?.started ? game.combat : null;
  await actor.setFlag(MODULE_ID, "feralClaws", { sceneId: currentSceneId(token), combatId: combat?.id ?? null });
  return true;
}

/* -------------------------------------------- */
/*  Attacks                                     */
/* -------------------------------------------- */

/**
 * Free changes to an attack, before its dialog: called from startAttack after describeWeapon().
 * May change `weapon` and push card notes. Nothing is spent here.
 */
export function applyDisciplineMods(actor, item, weapon, notes) {
  const key = discWeaponKey(item);
  if (key) weapon.disc = key;

  if (key === "asp") notes.push(t("WCA.DiscCombat.AspNote"));
  if (key === "tasteOfDeath") {
    weapon.damage.attribute = "";
    weapon.damage.bonus = 0;
    weapon.damage.type = "aggravated";
  }

  // Baal's Caress: bladed weapons (knives, swords, claws) do aggravated damage. Already aggravated: nothing to pay for.
  if (baalOn(actor) && weapon.edged && weapon.kind !== "ranged" && weapon.damage.type !== "aggravated") {
    weapon.baal = { from: weapon.damage.type };
    weapon.damage.type = "aggravated";
    notes.push(t("WCA.DiscCombat.BaalNote"));
  }

  // Horrid Form (and the Marauder): +1 brawl damage from the bony hands. Not on the wing claws, which have their own rating.
  if (form(actor) && weapon.kind === "brawl" && key !== "marauder") {
    weapon.damage.bonus += 1;
    notes.push(t("WCA.DiscCombat.HorridBrawl"));
  }

  // Skin of the Adder: the widened mouth adds a die to the bite.
  if (adderOn(actor) && weapon.isNatural && /bite|fang/i.test(weapon.name)) {
    weapon.damage.bonus += 1;
    notes.push(t("WCA.DiscCombat.AdderBite"));
  }
  return weapon;
}

/** Taste of Death range: 10 feet (3 m) per dot of Strength and Potence. */
export function spitRange(actor) {
  const dots = getAttribute(actor, "strength").value + potence(actor);
  return { feet: 10 * dots, meters: 3 * dots };
}

/** Extra fields for the attack dialog. */
export function disciplineAttackFields(actor, weapon) {
  if (weapon.disc !== "tasteOfDeath") return [];
  const range = spitRange(actor);
  return [{
    type: "number", name: "tasteBlood", value: 1,
    label: t("WCA.DiscCombat.TasteField", { pool: num(actor.system.advantages?.bloodpool?.temporary), ...range })
  }];
}

/**
 * Costs of an attack, after its dialog and before the roll. Returns false to cancel the attack.
 * @param {object} fields  the attack dialog's extra fields
 */
export async function payDisciplineAttack(actor, weapon, fields, notes, { token = null } = {}) {
  if (weapon.disc === "feralClaws") {
    if (clawsOut(actor, token)) notes.push(t("WCA.DiscCombat.ClawsAlreadyOut"));
    else {
      if (!await growClaws(actor, token)) return false;
      notes.push(t("WCA.DiscCombat.ClawsGrown"));
    }
  }
  if (weapon.disc === "tasteOfDeath") {
    const n = Math.max(1, num(fields?.tasteBlood) || 1);
    // The per-turn blood limit applies (V20 p. 205): over it, the usual confirmation.
    if (!await spendBlood(actor, n)) return false;
    weapon.damage.attribute = "";
    weapon.damage.bonus = 2 * n;
    weapon.damage.type = "aggravated";
    notes.push(t("WCA.DiscCombat.TasteNote", { n, dice: 2 * n }));
  }
  return true;
}

/**
 * Baal's Caress at the damage step (only reached after a hit): 1 blood. Without blood the hit does the
 * weapon's own damage type. Paid once per card, so rerolls don't pay again.
 * @returns {null | {paid: boolean, note: string}}
 */
export async function payBaal(actor, state) {
  const baal = state.weapon?.baal;
  if (!baal || state.baalPaid) return null;
  state.baalPaid = true;
  const paid = hasBlood(actor) && num(actor.system.advantages?.bloodpool?.temporary) > 0
    && await spendBlood(actor, 1, { force: true });
  if (paid) return { paid: true, note: t("WCA.DiscCombat.BaalPaid") };
  state.weapon.damage.type = baal.from;
  state.weapon.baal = null;
  return { paid: false, note: t("WCA.DiscCombat.BaalNoBlood", { type: damageTypeLabel(baal.from) }) };
}

/* -------------------------------------------- */
/*  Forms: Bonus items                          */
/* -------------------------------------------- */

const formItems = (actor, key) => actor.items.filter(i => i.type === "Bonus" && i.getFlag?.(MODULE_ID, "discForm") === key);

function attrLabel(actor, key) {
  const label = actor.system.attributes?.[key]?.label;
  return label ? game.i18n.localize(label) : key;
}

const attrTotal = (actor, key) => num(actor.system.attributes?.[key]?.total ?? actor.system.attributes?.[key]?.value);

/** Add attribute_buff Bonus items for a form and get them into the totals. specs: [{ attr, value }] */
async function addFormItems(actor, key, label, specs) {
  const data = specs.filter(s => s.value).map(s => ({
    name: t("WCA.DiscCombat.FormItem", { form: label, attr: attrLabel(actor, s.attr), value: s.value > 0 ? `+${s.value}` : `−${Math.abs(s.value)}` }),
    type: "Bonus",
    system: { type: "attribute_buff", settingtype: s.attr, value: s.value, isactive: true },
    flags: { [MODULE_ID]: { discForm: key } }
  }));
  if (!data.length) return;
  await actor.createEmbeddedDocuments("Item", data);
  await recalcTotals(actor, Object.fromEntries(specs.map(s => [s.attr, s.value])));
}

/** Remove a form's Bonus items; the totals go back by exactly what they added. */
async function removeFormItems(actor, key) {
  const items = formItems(actor, key);
  if (!items.length) return;
  const deltas = {};
  for (const i of items) deltas[i.system.settingtype] = (deltas[i.system.settingtype] ?? 0) - num(i.system.value);
  await actor.deleteEmbeddedDocuments("Item", items.map(i => i.id));
  await recalcTotals(actor, deltas);
}

/** Social Attributes to 0: a negative buff of each one's current total. */
const socialToZero = actor => SOCIAL.map(attr => ({ attr, value: -attrTotal(actor, attr) }));

/* -------------------------------------------- */
/*  Toggles                                     */
/* -------------------------------------------- */

function whisperTo(actor) {
  return [...new Set([
    ...ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    ...game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")).map(u => u.id)
  ])];
}

async function postNote(actor, token, text, extra = {}) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token: token?.document ?? token ?? null }),
    content: `<div class="wca-card wca-discipline"><div class="wca-note">${text}</div></div>`,
    whisper: whisperTo(actor),
    ...extra
  });
}

const bloodLeft = actor => num(actor.system.advantages?.bloodpool?.temporary);

export async function toggleFeralClaws(actor, token) {
  const name = esc(actor.name);
  if (clawsOut(actor, token)) {
    await actor.unsetFlag(MODULE_ID, "feralClaws");
    return postNote(actor, token, t("WCA.DiscCombat.ClawsRetracted", { name }));
  }
  if (!await growClaws(actor, token)) return null;
  return postNote(actor, token, t("WCA.DiscCombat.ClawsGrownChat", { name, left: bloodLeft(actor) }));
}

export async function toggleBaal(actor, token) {
  const name = esc(actor.name);
  if (flag(actor, "baal")) {
    await actor.unsetFlag(MODULE_ID, "baal");
    return postNote(actor, token, t("WCA.DiscCombat.BaalOff", { name }));
  }
  await actor.setFlag(MODULE_ID, "baal", true);
  return postNote(actor, token, t("WCA.DiscCombat.BaalOn", { name }));
}

/** Skin of the Adder: 1 blood and 1 Willpower; Appearance drops to 1 (a Bonus item, removed when it ends). */
export async function toggleAdder(actor, token) {
  const name = esc(actor.name);
  if (adderOn(actor)) {
    await removeFormItems(actor, "adder");
    await actor.unsetFlag(MODULE_ID, "adder");
    return postNote(actor, token, t("WCA.DiscCombat.AdderOff", { name }));
  }
  if (willpowerAvailable(actor) < 1) return ui.notifications.warn(t("WCA.DiscCombat.NoWillpower", { name: actor.name })), null;
  if (!await spendBlood(actor, 1)) return null;
  await spendWillpower(actor);
  const app = attrTotal(actor, "appearance");
  await addFormItems(actor, "adder", t("WCA.DiscCombat.Power.adder"), [{ attr: "appearance", value: app > 1 ? 1 - app : 0 }]);
  await actor.setFlag(MODULE_ID, "adder", true);
  return postNote(actor, token, t("WCA.DiscCombat.AdderOn", { name, left: bloodLeft(actor) }));
}

/** Horrid Form (2 blood) or Chiropteran Marauder (3 blood): Physical +3, Social 0. */
export async function startForm(actor, token, key) {
  const cost = key === "marauder" ? 3 : 2;
  if (!await spendBlood(actor, cost)) return null;
  const label = t(`WCA.DiscCombat.Power.${key}`);
  await addFormItems(actor, "horrid", label, [...PHYSICAL.map(attr => ({ attr, value: 3 })), ...socialToZero(actor)]);
  await actor.setFlag(MODULE_ID, "horridForm", { form: key, claws: false });
  return postNote(actor, token, t("WCA.DiscCombat.FormOn", { name: esc(actor.name), form: label, n: cost, left: bloodLeft(actor) }));
}

export async function endForm(actor, token) {
  const f = form(actor);
  await removeFormItems(actor, "horrid");
  await actor.unsetFlag(MODULE_ID, "horridForm");
  if (f) return postNote(actor, token, t("WCA.DiscCombat.FormOff", { name: esc(actor.name), form: t(`WCA.DiscCombat.Power.${f.form}`) }));
  return null;
}

/** Wing claws: Strength + Medicine, difficulty 6. Once out they stay for the form. */
export async function extendWingClaws(actor, token) {
  const f = form(actor);
  if (f?.form !== "marauder" || f.claws) return null;
  const str = getAttribute(actor, "strength");
  const med = getAbility(actor, "medicine");
  const dice = Math.max(0, str.value + med.value);
  const { roll, result } = await rollPool({ dice, difficulty: 6, kind: "standard" });
  const ok = result.total > 0;
  if (ok) await actor.setFlag(MODULE_ID, "horridForm", { ...f, claws: true });
  const faces = (result.dice ?? []).map(d => `<span class="wca-die">${d.value ?? d}</span>`).join(" ");
  const text = t(ok ? "WCA.DiscCombat.WingsOut" : "WCA.DiscCombat.WingsFailed", { name: esc(actor.name), dice, successes: successText(Math.max(0, result.total)) });
  const extra = roll ? { rolls: [roll] } : {};
  if (roll && !game.dice3d) extra.sound = CONFIG.sounds?.dice;
  return postNote(actor, token, `${text}<br>${faces}`, extra);
}

function formDialog(actor) {
  const f = form(actor);
  const vic = disciplineRating(actor, "vicissitude");
  const buttons = {};
  let content;
  if (f) {
    content = `<p>${t("WCA.DiscCombat.FormActive", { form: t(`WCA.DiscCombat.Power.${f.form}`) })}</p>`;
    if (f.form === "marauder" && !f.claws) buttons.wings = { icon: '<i class="fa-solid fa-dice-d10"></i>', label: t("WCA.DiscCombat.ExtendWings") };
    buttons.end = { icon: '<i class="fa-solid fa-xmark"></i>', label: t("WCA.DiscCombat.EndForm") };
  }
  else {
    content = `<p>${t("WCA.DiscCombat.FormAsk", { pool: bloodLeft(actor) })}</p>`;
    buttons.horrid = { icon: '<i class="fa-solid fa-spider"></i>', label: t("WCA.DiscCombat.FormButton", { form: t("WCA.DiscCombat.Power.horrid"), n: 2 }) };
    if (vic >= 6) buttons.marauder = { icon: '<i class="fa-solid fa-spider"></i>', label: t("WCA.DiscCombat.FormButton", { form: t("WCA.DiscCombat.Power.marauder"), n: 3 }) };
  }
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    for (const [k, b] of Object.entries(buttons)) b.callback = () => finish(k);
    buttons.cancel = { label: t("WCA.Dialog.Cancel"), callback: () => finish(null) };
    new Dialog({ title: t("WCA.DiscCombat.FormTitle", { name: actor.name }), content, buttons, default: "cancel", close: () => finish(null) },
      { classes: ["dialog", "wca-dialog"] }).render(true);
  });
}

export async function formPrompt(actor, token) {
  const choice = await formDialog(actor);
  if (choice === "horrid" || choice === "marauder") return startForm(actor, token, choice);
  if (choice === "end") return endForm(actor, token);
  if (choice === "wings") return extendWingClaws(actor, token);
  return null;
}

/* -------------------------------------------- */
/*  Token HUD                                   */
/* -------------------------------------------- */

function hudButton(column, { cls, title, icon, active, run }) {
  const b = document.createElement("div");
  b.className = `control-icon ${cls}${active ? " active" : ""}`;
  b.title = title;
  b.innerHTML = `<i class="fa-solid ${icon}"></i>`;
  b.addEventListener("click", event => {
    event.preventDefault();
    run().then(() => canvas.hud?.token?.render()).catch(err => log.error(`${cls} failed`, err));
  });
  column.append(b);
}

export function addDisciplineHudButtons(actor, token, column) {
  if (!hasBlood(actor)) return;
  const doc = token?.document ?? token;
  if (disciplineRating(actor, "protean") >= 2) {
    const out = clawsOut(actor, doc);
    hudButton(column, { cls: "wca-hud-claws", icon: "fa-paw", active: out, title: t(out ? "WCA.DiscCombat.ClawsTooltipOff" : "WCA.DiscCombat.ClawsTooltip"), run: () => toggleFeralClaws(actor, doc) });
  }
  if (disciplineRating(actor, "quietus") >= 4) {
    const on = !!flag(actor, "baal");
    hudButton(column, { cls: "wca-hud-baal", icon: "fa-skull-crossbones", active: on, title: t(on ? "WCA.DiscCombat.BaalTooltipOff" : "WCA.DiscCombat.BaalTooltip"), run: () => toggleBaal(actor, doc) });
  }
  if (disciplineRating(actor, "serpentis") >= 3) {
    const on = adderOn(actor);
    hudButton(column, { cls: "wca-hud-adder", icon: "fa-dragon", active: on, title: t(on ? "WCA.DiscCombat.AdderTooltipOff" : "WCA.DiscCombat.AdderTooltip"), run: () => toggleAdder(actor, doc) });
  }
  if (disciplineRating(actor, "vicissitude") >= 4) {
    const f = form(actor);
    hudButton(column, { cls: "wca-hud-horrid", icon: "fa-spider", active: !!f, title: t(f ? "WCA.DiscCombat.FormTooltipOn" : "WCA.DiscCombat.FormTooltip"), run: () => formPrompt(actor, doc) });
  }
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

/** Claws grown in a combat go away with it (the GM's client clears them). */
export function registerDisciplineHooks() {
  Hooks.on("deleteCombat", combat => {
    if (!game.users.activeGM?.isSelf) return;
    const seen = new Set();
    for (const c of combat.combatants) {
      const actor = c.actor;
      if (!actor || seen.has(actor.uuid)) continue;
      seen.add(actor.uuid);
      if (flag(actor, "feralClaws")?.combatId === combat.id) {
        actor.unsetFlag(MODULE_ID, "feralClaws").catch(err => log.error("retracting claws failed", err));
      }
    }
  });
}
