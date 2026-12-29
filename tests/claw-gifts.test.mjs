/** Razor Claws (damage and difficulty) and Spur Claws (paid per use, sticks in the target on a hit). */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { install, reset, MockActor, MODULE_ID, cardState, asTarget, press, faceQueue } from "./mocks.mjs";

install();
const get = game.settings.get;
let form = null; // extra field values for the attack dialog; null = no dialog
let shown = null;
game.settings.get = (scope, key) => key === "showRollDialog" ? !!form : get(scope, key);
globalThis.renderTemplate = async (path, data) => { if (data?.fields) shown = data; return ""; };
globalThis.Dialog = class {
  constructor(data) { this.data = data; }
  render() {
    const elements = { difficulty: { value: String(shown.difficulty) } };
    for (const f of shown.fields) elements[`field-${f.name}`] = { value: f.value, checked: form[f.name] ?? f.value };
    this.data.buttons.roll.callback([{ querySelector: () => ({ elements }) }]);
    return this;
  }
};

const { startAttack, onRenderChatMessage, rerollStep } = await import("../scripts/card.js");
const { attackPool, defensePool, describeWeapon } = await import("../scripts/actor-data.js");
const { clearSpur } = await import("../scripts/spur.js");
beforeEach(() => { reset(); form = null; shown = null; });

const weapon = name => ({ name, type: "Melee Weapon", system: { isnatural: true, isequipped: true, difficulty: 6, attack: { attribute: "dexterity", ability: "brawl", accuracy: 0, isrollable: true }, damage: { attribute: "strength", bonus: 1, type: "aggravated", isrollable: true } } });
const gift = (name, isactive = false) => ({ name, type: "Power", system: { type: "wod.types.gift", isactive } });
const wolf = (...gifts) => new MockActor({ name: "Wolf", type: "Werewolf", rage: 3, attributes: { dexterity: 3 }, abilities: { brawl: 1 }, items: [weapon("Claw"), weapon("Bite"), ...gifts] });
const victim = () => new MockActor({ name: "Victim", type: "Mortal" });
const rage = a => a.system.advantages.rage.temporary;
const flag = (a, k) => a.getFlag(MODULE_ID, k);
const claw = (a, target, name = "Claw") => startAttack({ actor: a, item: a.items.getName(name), targets: [asTarget(target)] });
const MISS = [2, 2, 2, 2, 2, 2];
async function toDamage(m) {
  form = null;
  await press(onRenderChatMessage, m, "defend-none");
  await press(onRenderChatMessage, m, "roll-damage", "attacker");
  return cardState(m);
}

test("Razor Claws: +2 damage and -1 difficulty on claws, only while active", async () => {
  const m = await claw(wolf(gift("Razor Claws", true)), victim());
  assert.equal(cardState(m).attack.difficulty.final, 5);
  const { damage } = await toDamage(m);
  assert.equal(damage.parts.find(p => p.label === "Razor Claws").value, 2);

  const bite = await claw(wolf(gift("Razor Claws", true)), victim(), "Bite");
  assert.equal(cardState(bite).attack.difficulty.final, 6);
  const off = await claw(wolf(gift("Razor Claws")), victim());
  assert.equal(cardState(off).attack.difficulty.final, 6);
});

test("Spur Claws is offered on claws only, and only with the Gift", async () => {
  form = {};
  await claw(wolf(gift("Spur Claws")), victim());
  assert.ok(shown.fields.some(f => f.name === "spurClaws"));
  await claw(wolf(gift("Spur Claws")), victim(), "Bite");
  assert.ok(!shown.fields.some(f => f.name === "spurClaws"));
  await claw(wolf(), victim());
  assert.ok(!shown.fields.some(f => f.name === "spurClaws"));
});

test("a Spur Claws hit costs 1 Rage and gives the target +2 on attacks and defenses until pulled out", async () => {
  const a = wolf(gift("Spur Claws")), v = victim();
  form = { spurClaws: true };
  const m = await claw(a, v);
  assert.equal(rage(a), 2);
  assert.ok(!flag(v, "spurred"), "not before the hit is settled");
  const state = await toDamage(m);
  assert.ok(flag(v, "spurred"));
  assert.ok(!flag(a, "spurPrimed"));
  assert.ok(state.damage.notes.some(n => n.includes("Victim")));
  assert.equal(defensePool(v, "dodge").diffBonus, 2);
  const knife = v._addItem(weapon("Knife"));
  assert.equal(attackPool(v, describeWeapon(knife)).baseDifficulty, 8);
  await clearSpur(v);
  assert.equal(defensePool(v, "dodge").diffBonus, 0);
});

test("a miss keeps the Rage paid for the next claw attack", async () => {
  const a = wolf(gift("Spur Claws")), v = victim();
  form = { spurClaws: true };
  faceQueue.push(MISS);
  assert.equal(cardState(await claw(a, v)).outcome, "miss");
  assert.equal(rage(a), 2);
  form = {}; // the box is already ticked
  const m = await claw(a, v);
  assert.equal(rage(a), 2);
  await toDamage(m);
  assert.ok(flag(v, "spurred"));
});

test("without Rage it's an ordinary claw attack; unticked costs nothing", async () => {
  const a = wolf(gift("Spur Claws")), v = victim();
  form = {};
  await toDamage(await claw(a, v));
  assert.equal(rage(a), 3);
  a.system.advantages.rage.temporary = 0;
  form = { spurClaws: true };
  await toDamage(await claw(a, v));
  assert.ok(!flag(v, "spurred"));
  assert.equal(rage(a), 0);
});

test("rerolling the attack into a miss takes the claws back out, still paid for", async () => {
  const a = wolf(gift("Spur Claws")), v = victim();
  form = { spurClaws: true };
  const m = await claw(a, v);
  await toDamage(m);
  faceQueue.push(MISS);
  await rerollStep(m, "attack");
  assert.ok(!flag(v, "spurred"));
  assert.ok(flag(a, "spurPrimed"));
  assert.equal(rage(a), 2);
});
