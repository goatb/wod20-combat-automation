/**
 * V20 combat disciplines (0.15.0): Node mock tests.  Run: node --test tests/*.test.mjs
 * Attacks go through the real card: startAttack, then the card's own buttons (defense, damage, soak).
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  install, reset, MockActor, faceQueue, rollLog, dialogs, notes, startCombat,
  asTarget, discipline, press, cardState, MODULE_ID
} from "./mocks.mjs";

install();
const { startAttack, onRenderChatMessage, postBurnCard } = await import("../scripts/card.js");
const { pickWeapon } = await import("../scripts/ui-hooks.js");
const dc = await import("../scripts/disciplines-combat.js");
const { soakPlan, soakDifficulty, damagePool, attackPool, describeWeapon, isEdged } = await import("../scripts/actor-data.js");
const { HUMAN_TYPES, SHIFTER_TYPES } = await import("../scripts/config.js");

beforeEach(() => reset());

const blood = a => a.system.advantages.bloodpool.temporary;

/** Attack and press "No defense": the card is then at the damage step (or done on a miss). */
async function attack(actor, item, target, { attackFaces = null } = {}) {
  if (attackFaces) faceQueue.push(attackFaces);
  const message = await startAttack({ actor, item, targets: [asTarget(target)], skipDialog: true });
  assert.ok(message, "card posted");
  if (cardState(message).step === "defense") await press(onRenderChatMessage, message, "defend-none");
  return message;
}
const rollDamage = (m, faces = null) => { if (faces) faceQueue.push(faces); return press(onRenderChatMessage, m, "roll-damage", "attacker"); };
const rollSoak = (m, faces = null) => { if (faces) faceQueue.push(faces); return press(onRenderChatMessage, m, "roll-soak", "defender"); };
const lastRoll = () => rollLog.at(-1);

const vampire = (discs, extra = {}) => new MockActor({
  name: "Vamp", type: "Vampire", attributes: { strength: 3, dexterity: 3, stamina: 3, charisma: 3, manipulation: 2, appearance: 4 },
  abilities: { brawl: 3, melee: 3, athletics: 2, medicine: 2 }, items: discs, ...extra
});
const mortal = () => new MockActor({ name: "Mortal", type: "Mortal", attributes: { stamina: 2 } });
const werewolf = () => new MockActor({ name: "Garou", type: "Werewolf", attributes: { stamina: 4 }, breed: "wod.bio.breed.homid", rage: 3, gnosis: 3 });
const knife = { name: "Knife", type: "Melee Weapon", system: { isequipped: true, difficulty: 6, attack: { attribute: "dexterity", ability: "melee", accuracy: 0, isrollable: true }, damage: { attribute: "strength", bonus: 1, type: "lethal", isrollable: true } } };
const club = { name: "Club", type: "Melee Weapon", system: { isequipped: true, difficulty: 6, attack: { attribute: "dexterity", ability: "melee", accuracy: 0, isrollable: true }, damage: { attribute: "strength", bonus: 2, type: "bashing", isrollable: true } } };
const bite = { name: "Bite", type: "Melee Weapon", system: { isnatural: true, isequipped: true, difficulty: 6, attack: { attribute: "dexterity", ability: "brawl", accuracy: 0, isrollable: true }, damage: { attribute: "strength", bonus: 1, type: "aggravated", isrollable: true } } };

/* ------------------------------------------------------------------ */
/*  Discipline lookup: matches the user's compendium layout            */
/* ------------------------------------------------------------------ */

test("powers key off the discipline item's rating (Power / wod.types.discipline / exact name, any case)", () => {
  const a = vampire([discipline("Protean", 1), { name: "[2] Feral Claws", type: "Power", system: { type: "wod.types.disciplinepower", level: 2 } }]);
  assert.equal(dc.disciplineWeapons(a).length, 0, "Protean 1 with the power item: no claws");
  const b = vampire([discipline("PROTEAN", 2)]);
  assert.deepEqual(dc.disciplineWeapons(b).map(w => w.name), ["Feral Claws"]);
  const c = vampire([{ name: "Protean", type: "Power", system: { type: "wod.types.disciplinepower", value: 5 } }]);
  assert.equal(dc.disciplineWeapons(c).length, 0, "a power item named Protean isn't the discipline");
});

test("power names from the compendium normalise ([2] The Tongue of the Asp)", () => {
  assert.equal(dc.normName("[2] The Tongue of the Asp"), "tongueoftheasp");
  assert.equal(dc.normName("Feral Claws"), "feralclaws");
});

/* ------------------------------------------------------------------ */
/*  Feral Claws                                                         */
/* ------------------------------------------------------------------ */

test("Feral Claws: listed only at Protean 2+, picked with the other weapons", async () => {
  assert.equal(dc.disciplineWeapons(vampire([discipline("Protean", 1)])).length, 0);
  const a = vampire([discipline("Protean", 2), club]);
  dialogs.next.push(null); // the picker opens with two weapons; close it
  await pickWeapon(a);
  assert.deepEqual(dialogs.shown.at(-1).buttons.length, 2);
  const w = dc.disciplineWeapons(a)[0];
  const d = describeWeapon(w);
  assert.equal(d.damage.type, "aggravated");
  assert.equal(d.damage.bonus, 1);
  assert.equal(d.damage.attribute, "strength");
  assert.equal(d.isNatural, true);
});

test("Feral Claws: a weapon item named Feral Claws is used instead of a second one", () => {
  const a = vampire([discipline("Protean", 2), { ...bite, name: "Feral Claws" }]);
  assert.equal(dc.disciplineWeapons(a).length, 0);
  assert.equal(dc.discWeaponKey(a.items.getName("Feral Claws")), "feralClaws");
});

test("Feral Claws: first attack spends 1 blood, the second doesn't; a werewolf soaks with Stamina", async () => {
  const a = vampire([discipline("Protean", 2)]);
  const g = werewolf(); // homid breed: in Crinos, Stamina soaks aggravated (breed form is Homid)
  g.system.shapes = { homid: { isactive: false }, crinos: { isactive: true } };
  const claws = dc.disciplineWeapons(a)[0];

  const m1 = await attack(a, claws, g);
  assert.equal(blood(a), 9, "1 blood on the first use");
  assert.ok(cardState(m1).notes.some(n => n.includes("1 blood")));
  await rollDamage(m1);
  await rollSoak(m1);
  const soak = cardState(m1).soak;
  assert.equal(soak.type, "aggravated");
  assert.ok(soak.parts.some(p => p.label === "wod.attributes.stamina" || /stamina/i.test(p.label)), "Garou soaks with Stamina outside breed form");
  assert.equal(soak.dice, 4);

  await attack(a, dc.disciplineWeapons(a)[0], g);
  assert.equal(blood(a), 9, "no blood the second time this scene");
});

test("Feral Claws gap: payment is per scene, not per combat or once ever", async () => {
  const a = vampire([discipline("Protean", 2)]);
  const m = mortal();
  // Outside combat: pays once, then the claws stay out on this scene...
  await attack(a, dc.disciplineWeapons(a)[0], m);
  await attack(a, dc.disciplineWeapons(a)[0], m);
  assert.equal(blood(a), 9);
  // ...until another scene (canvas changed).
  canvas.scene = { id: "scene2" };
  await attack(a, dc.disciplineWeapons(a)[0], m);
  assert.equal(blood(a), 8, "a new scene pays again");
  // Retracting on the HUD ends them; the next attack pays again.
  await dc.toggleFeralClaws(a, null);
  assert.equal(dc.clawsOut(a), false);
  await attack(a, dc.disciplineWeapons(a)[0], m);
  assert.equal(blood(a), 7);
  // Grown in a combat: once that combat is over, they're gone.
  await dc.toggleFeralClaws(a, null);
  const combat = startCombat("c1");
  await attack(a, dc.disciplineWeapons(a)[0], m);
  assert.equal(blood(a), 6);
  game.combats.delete(combat.id);
  game.combat = null;
  assert.equal(dc.clawsOut(a), false, "the combat they were grown in has ended");
  await attack(a, dc.disciplineWeapons(a)[0], m);
  assert.equal(blood(a), 5);
  canvas.scene = { id: "scene1" };
});

test("Feral Claws: cancelling for lack of blood posts no card", async () => {
  const a = vampire([discipline("Protean", 2)], { blood: 0 });
  const msg = await startAttack({ actor: a, item: dc.disciplineWeapons(a)[0], targets: [asTarget(mortal())], skipDialog: true });
  assert.equal(msg, null);
  assert.ok(notes.warn.length);
});

/* ------------------------------------------------------------------ */
/*  Tongue of the Asp                                                   */
/* ------------------------------------------------------------------ */

test("Tongue of the Asp: Serpentis 2+, Strength aggravated at difficulty 6", async () => {
  assert.equal(dc.disciplineWeapons(vampire([discipline("Serpentis", 1)])).length, 0);
  const a = vampire([discipline("Serpentis", 2)]);
  const tongue = dc.disciplineWeapons(a).find(w => w.name === "Tongue of the Asp");
  const m = await attack(a, tongue, mortal());
  const s = cardState(m);
  assert.equal(s.weapon.damage.type, "aggravated");
  assert.equal(s.weapon.damage.bonus, 0);
  assert.equal(s.attack.difficulty.final, 6);
  assert.ok(s.notes.some(n => n.includes("drink")));
  assert.equal(blood(a), 10, "no cost");
});

/* ------------------------------------------------------------------ */
/*  Skin of the Adder                                                   */
/* ------------------------------------------------------------------ */

test("Skin of the Adder: 1 blood + 1 Willpower, Appearance 1, soak difficulty 5, Stamina vs an aggravated bite", async () => {
  const a = vampire([discipline("Serpentis", 3)]);
  await dc.toggleAdder(a, null);
  assert.equal(blood(a), 9);
  assert.equal(a.system.advantages.willpower.temporary, 4);
  assert.equal(a.system.attributes.appearance.total, 1);

  const plan = soakPlan(a, { type: "aggravated", natural: true }, { HUMAN_TYPES, SHIFTER_TYPES });
  assert.ok(plan.parts.some(p => p.label === "wod.attributes.stamina"), "Stamina in the pool");
  assert.equal(plan.diffMax, 5);

  // Through a card: a vampire bites the adder; soak difficulty 5 and Stamina 3 in the pool.
  const biter = vampire([], { name: "Biter" });
  biter._addItem(bite);
  const m = await attack(biter, biter.items.getName("Bite"), a);
  await rollDamage(m);
  await rollSoak(m);
  const soak = cardState(m).soak;
  assert.equal(soak.difficulty.final, 5);
  assert.equal(soak.dice, 3);

  // Not against fire, and not against a non-natural aggravated hit.
  assert.ok(!soakPlan(a, { type: "aggravated", natural: true, fireOrSun: true }, { HUMAN_TYPES, SHIFTER_TYPES }).parts.some(p => p.label === "wod.attributes.stamina"));
  assert.ok(!soakPlan(a, { type: "aggravated", natural: false }, { HUMAN_TYPES, SHIFTER_TYPES }).parts.some(p => p.label === "wod.attributes.stamina"));

  // Off: Appearance back exactly.
  await dc.toggleAdder(a, null);
  assert.equal(a.system.attributes.appearance.total, 4);
  assert.equal(soakPlan(a, { type: "aggravated", natural: true }, { HUMAN_TYPES, SHIFTER_TYPES }).diffMax, null);
});

test("Skin of the Adder: fire keeps its own soak difficulty", async () => {
  const a = vampire([discipline("Serpentis", 3), discipline("Fortitude", 2)]);
  await dc.toggleAdder(a, null);
  const rules = { HUMAN_TYPES, SHIFTER_TYPES };
  const fire = soakPlan(a, { type: "aggravated", natural: true, fireOrSun: true }, rules);
  assert.equal(soakDifficulty(8, fire), 8);
  assert.ok(!fire.notes.some(n => /soak difficulty/.test(n)));
  assert.equal(soakDifficulty(6, soakPlan(a, { type: "lethal" }, rules)), 5);
  assert.equal(soakDifficulty(4, soakPlan(a, { type: "lethal" }, rules)), 4, "a cap, not a fixed 5");

  // Through the burn card, as fire damage arrives in play.
  const m = await postBurnCard(a, null, { levels: 2, heat: 7 });
  await rollSoak(m);
  assert.equal(cardState(m).soak.difficulty.final, 7);
});

test("Skin of the Adder: the bite gets +1 damage die", async () => {
  const a = vampire([discipline("Serpentis", 3)]);
  a._addItem(bite);
  await dc.toggleAdder(a, null);
  const m = await attack(a, a.items.getName("Bite"), mortal());
  assert.equal(cardState(m).weapon.damage.bonus, 2);
});

/* ------------------------------------------------------------------ */
/*  Baal's Caress                                                       */
/* ------------------------------------------------------------------ */

test("Baal's Caress: a hit spends 1 blood at the damage step and is aggravated", async () => {
  const a = vampire([discipline("Quietus", 4), knife]);
  await dc.toggleBaal(a, null);
  const m = await attack(a, a.items.getName("Knife"), mortal());
  assert.equal(blood(a), 10, "nothing spent before the hit lands");
  assert.equal(cardState(m).weapon.damage.type, "aggravated");
  await rollDamage(m);
  assert.equal(blood(a), 9);
  assert.ok(cardState(m).damage.notes.some(n => n.includes("1 blood")));
  // A reroll of the damage doesn't pay again.
  const { rerollStep } = await import("../scripts/card.js");
  await rerollStep(m, "damage");
  assert.equal(blood(a), 9);
});

test("Baal's Caress: a miss spends nothing", async () => {
  const a = vampire([discipline("Quietus", 4), knife]);
  await dc.toggleBaal(a, null);
  const m = await attack(a, a.items.getName("Knife"), mortal(), { attackFaces: [2, 3, 4, 5, 2, 3] });
  assert.equal(cardState(m).outcome, "miss");
  assert.equal(blood(a), 10);
});

test("Baal's Caress: with no blood left the hit isn't aggravated", async () => {
  const a = vampire([discipline("Quietus", 4), knife], { blood: 0 });
  await dc.toggleBaal(a, null);
  const m = await attack(a, a.items.getName("Knife"), new MockActor({ name: "Vampire target", type: "Vampire" }));
  await rollDamage(m);
  const s = cardState(m);
  assert.equal(s.weapon.damage.type, "lethal");
  assert.equal(s.damageType, null);
  assert.ok(s.damage.notes.some(n => n.includes("no blood")));
  await rollSoak(m);
  assert.equal(cardState(m).soak.type, "lethal");
});

test("Baal's Caress gap: only edged weapons (lethal blades, claws), not clubs, guns or already-aggravated claws", async () => {
  const a = vampire([discipline("Quietus", 4), discipline("Protean", 2), knife, club]);
  await dc.toggleBaal(a, null);
  assert.equal(isEdged(a.items.getName("Knife")), true);
  assert.equal(isEdged(a.items.getName("Club")), false);
  const m = await attack(a, a.items.getName("Club"), mortal());
  assert.equal(cardState(m).weapon.damage.type, "bashing");
  assert.ok(!cardState(m).weapon.baal);
  // The weapon sheet's Edged box overrides the default.
  await a.items.getName("Club").setFlag(MODULE_ID, "edged", true);
  assert.equal(isEdged(a.items.getName("Club")), true);
  // A natural "Claws" weapon counts as a blade; a Bite doesn't.
  const claws = a._addItem({ ...bite, name: "Claws", system: { ...bite.system, damage: { ...bite.system.damage, type: "lethal" } } });
  assert.equal(isEdged(claws), true);
  assert.equal(isEdged(a._addItem(bite)), false);
  // Feral Claws are already aggravated: Baal adds nothing and costs nothing.
  const m2 = await attack(a, dc.disciplineWeapons(a)[0], mortal());
  assert.ok(!cardState(m2).weapon.baal);
  await rollDamage(m2);
  assert.equal(blood(a), 9, "only the claws' own blood point");
});

/* ------------------------------------------------------------------ */
/*  Taste of Death                                                      */
/* ------------------------------------------------------------------ */

test("Taste of Death: 3 blood gives 6 aggravated dice with no Strength part, Stamina + Athletics to hit", async () => {
  const a = vampire([discipline("Quietus", 5), discipline("Potence", 2)]);
  const spit = dc.disciplineWeapons(a).find(w => w.name === "Taste of Death");
  const w = describeWeapon(spit);
  assert.equal(w.kind, "ranged");
  const fields = dc.disciplineAttackFields(a, { ...w, disc: "tasteOfDeath" });
  assert.match(fields[0].label, /50 ft/, "range 10 ft × (Strength 3 + Potence 2)");

  const pool = attackPool(a, w);
  assert.deepEqual(pool.parts.map(p => p.value), [3, 2], "Stamina 3 + Athletics 2");

  // The dialog's blood field: 3.
  const weapon = dc.applyDisciplineMods(a, spit, describeWeapon(spit), []);
  const ok = await dc.payDisciplineAttack(a, weapon, { tasteBlood: 3 }, [], {});
  assert.equal(ok, true);
  assert.equal(blood(a), 7);
  const dmg = damagePool(a, weapon, 1);
  assert.equal(dmg.parts.length, 1, "no Strength, no Potence");
  assert.equal(dmg.parts[0].value, 6);
  assert.equal(weapon.damage.type, "aggravated");
});

test("Taste of Death through a card (shift-click: 1 blood, 2 dice; one attack success, so no extra dice)", async () => {
  const a = vampire([discipline("Quietus", 5)]);
  const m = await attack(a, dc.disciplineWeapons(a).find(w => w.name === "Taste of Death"), mortal(), { attackFaces: [8, 2, 2, 2, 2] });
  assert.equal(blood(a), 9);
  await rollDamage(m);
  assert.equal(cardState(m).damage.dice, 2);
});

test("Taste of Death: the per-turn blood limit applies (asks; no means no attack)", async () => {
  const a = vampire([discipline("Quietus", 5)], { perturn: 2 });
  startCombat();
  dialogs.confirmAnswer = false;
  const spit = dc.disciplineWeapons(a).find(w => w.name === "Taste of Death");
  const weapon = dc.applyDisciplineMods(a, spit, describeWeapon(spit), []);
  const ok = await dc.payDisciplineAttack(a, weapon, { tasteBlood: 3 }, []);
  assert.equal(ok, false);
  assert.equal(blood(a), 10);
});

/* ------------------------------------------------------------------ */
/*  Horrid Form and Chiropteran Marauder                                */
/* ------------------------------------------------------------------ */

test("Horrid Form: three +3 Bonus items, Social to 0, +1 brawl damage; off restores exactly", async () => {
  const a = vampire([discipline("Vicissitude", 4)]);
  a._addItem({ name: "Blood buff", type: "Bonus", system: { type: "attribute_buff", settingtype: "strength", value: 1, isactive: true } });
  a._recalc();
  const before = Object.fromEntries(Object.entries(a.system.attributes).map(([k, v]) => [k, v.total]));
  dialogs.next.push("horrid");
  await dc.formPrompt(a, null);
  assert.equal(blood(a), 8, "2 blood");
  const items = a.items.filter(i => i.getFlag(MODULE_ID, "discForm") === "horrid");
  assert.equal(items.filter(i => i.system.value === 3).length, 3);
  assert.equal(a.system.attributes.strength.total, before.strength + 3);
  assert.equal(a.system.attributes.dexterity.total, before.dexterity + 3);
  assert.equal(a.system.attributes.stamina.total, before.stamina + 3);
  for (const k of ["charisma", "manipulation", "appearance"]) assert.equal(a.system.attributes[k].total, 0, k);

  a._addItem(club);
  a._addItem({ name: "Fist", type: "Melee Weapon", system: { isnatural: true, isequipped: true, difficulty: 6, attack: { attribute: "dexterity", ability: "brawl", isrollable: true }, damage: { attribute: "strength", bonus: 0, type: "bashing", isrollable: true } } });
  const m = await attack(a, a.items.getName("Fist"), mortal());
  assert.equal(cardState(m).weapon.damage.bonus, 1, "+1 brawl damage");
  const m2 = await attack(a, a.items.getName("Club"), mortal());
  assert.equal(cardState(m2).weapon.damage.bonus, 2, "not on melee weapons");

  dialogs.next.push("end");
  await dc.formPrompt(a, null);
  assert.equal(a.items.filter(i => i.getFlag(MODULE_ID, "discForm")).length, 0);
  const after = Object.fromEntries(Object.entries(a.system.attributes).map(([k, v]) => [k, v.total]));
  assert.deepEqual(after, before);
  assert.equal(dc.form(a), null);
});

test("Horrid Form gap: an unlinked token's totals go back exactly too", async () => {
  const a = vampire([discipline("Vicissitude", 4)], { isToken: true });
  const before = Object.fromEntries(Object.entries(a.system.attributes).map(([k, v]) => [k, v.total]));
  await dc.startForm(a, null, "horrid");
  assert.equal(a.system.attributes.strength.total, before.strength + 3);
  assert.equal(a.system.attributes.charisma.total, 0);
  await dc.endForm(a, null);
  assert.deepEqual(Object.fromEntries(Object.entries(a.system.attributes).map(([k, v]) => [k, v.total])), before);
});

test("Horrid Form: not enough blood, nothing changes", async () => {
  const a = vampire([discipline("Vicissitude", 4)], { blood: 1 });
  await dc.startForm(a, null, "horrid");
  assert.equal(dc.form(a), null);
  assert.equal(a.items.filter(i => i.type === "Bonus").length, 0);
});

test("Chiropteran Marauder: Vicissitude 6, 3 blood, wing claws after Strength + Medicine (difficulty 6)", async () => {
  const a = vampire([discipline("Vicissitude", 6)]);
  dialogs.next.push(null);
  await dc.formPrompt(a, null);
  assert.ok(dialogs.shown.at(-1).buttons.includes("marauder"));
  await dc.startForm(a, null, "marauder");
  assert.equal(blood(a), 7);
  assert.equal(a.system.attributes.strength.total, 6);
  assert.equal(dc.disciplineWeapons(a).length, 0, "no wing claws until extended");
});

test("Chiropteran Marauder: extending the claws, then Strength + 2 aggravated (no Horrid brawl bonus on them)", async () => {
  const a = vampire([discipline("Vicissitude", 6)]);
  await dc.startForm(a, null, "marauder");
  faceQueue.push([2, 3, 4, 5, 2, 3, 4, 2]);
  await dc.extendWingClaws(a, null);
  assert.equal(lastRoll().count, 8, "Strength 6 (3 + 3) + Medicine 2");
  assert.equal(dc.form(a).claws, false, "failed roll: still no claws");
  await dc.extendWingClaws(a, null);
  assert.equal(dc.form(a).claws, true);
  const wings = dc.disciplineWeapons(a)[0];
  assert.equal(wings.name, "Wing claws");
  const m = await attack(a, wings, mortal());
  assert.equal(cardState(m).weapon.damage.bonus, 2);
  assert.equal(cardState(m).weapon.damage.type, "aggravated");
  // Horrid Form (Vicissitude 4) has no wing claws.
  const b = vampire([discipline("Vicissitude", 6)]);
  await dc.startForm(b, null, "horrid");
  await b.setFlag(MODULE_ID, "horridForm", { form: "horrid", claws: true });
  assert.equal(dc.disciplineWeapons(b).length, 0);
});

/* ------------------------------------------------------------------ */
/*  Existing behaviour unchanged                                        */
/* ------------------------------------------------------------------ */

test("unchanged: Potence adds damage dice to Strength melee", () => {
  const a = vampire([discipline("Potence", 3), club]);
  const pool = damagePool(a, describeWeapon(a.items.getName("Club")), 1);
  assert.deepEqual(pool.parts.map(p => p.value), [3, 2, 3]);
  assert.equal(pool.potence, 3);
});

test("unchanged: Celerity adds dice to Dexterity attacks", () => {
  const a = vampire([discipline("Celerity", 2), club]);
  const pool = attackPool(a, describeWeapon(a.items.getName("Club")));
  assert.deepEqual(pool.parts.map(p => p.value), [3, 3, 2]);
});

test("unchanged: Fortitude soak, vampire can't soak aggravated with Stamina, difficulty 6", () => {
  const a = vampire([discipline("Fortitude", 2)]);
  const agg = soakPlan(a, { type: "aggravated" }, { HUMAN_TYPES, SHIFTER_TYPES });
  assert.deepEqual(agg.parts.map(p => p.value), [2]);
  assert.equal(agg.diffMax, null);
  assert.equal(agg.diffMod, 0);
  const lethal = soakPlan(a, { type: "lethal" }, { HUMAN_TYPES, SHIFTER_TYPES });
  assert.deepEqual(lethal.parts.map(p => p.value), [3, 2]);
});

test("unchanged: an ordinary attack card runs start to finish with no blood spent", async () => {
  const a = vampire([discipline("Quietus", 4), knife]); // Baal not switched on
  const target = mortal();
  const m = await attack(a, a.items.getName("Knife"), target);
  await rollDamage(m);
  await rollSoak(m);
  const s = cardState(m);
  assert.equal(s.weapon.damage.type, "lethal");
  assert.equal(s.soak.difficulty.final, 6);
  assert.equal(blood(a), 10);
  assert.ok(["apply", "done"].includes(s.step));
});
