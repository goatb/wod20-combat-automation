/** Creature forms: bonuses and totals follow the form's checkbox, whatever the system saves over them. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { install, reset, MockActor } from "./mocks.mjs";

install();
// Same order of events, 20 times faster.
const realTimeout = setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => realTimeout(fn, ms / 20, ...args);
const hooks = {};
Hooks.on = (name, fn) => { (hooks[name] ??= []).push(fn); };
const fire = (name, ...args) => (hooks[name] ?? []).forEach(fn => fn(...args));
const { registerFormHooks, guardForms, formFixes, QUIET_MS } = await import("../scripts/forms.js");
registerFormHooks();
beforeEach(() => reset());

const wait = ms => new Promise(r => setTimeout(r, ms));
const form = (id, name) => ({ _id: id, name: `Shapechange - ${name}`, type: "Power", system: { type: "wod.types.power", isactive: false } });
const bonus = (parentid, key, value) => ({ name: `${key} bonus`, type: "Bonus", system: { type: "attribute_buff", settingtype: key, value, isactive: false, parentid } });

/** Totals only change when written, as in Foundry; every write fires its hook. */
class Frog extends MockActor {
  constructor(opts = {}) {
    super({ type: "Creature", attributes: { strength: 3, dexterity: 3, stamina: 3, appearance: 1 }, ...opts,
      items: [form("anuran", "Anuran"), form("dagon", "Dagon"), bonus("anuran", "strength", 1), bonus("dagon", "strength", 2),
        bonus("dagon", "stamina", 2), bonus("dagon", "appearance", -1), { name: "Frog Tongue", type: "Power", system: { type: "wod.types.power", isactive: false } }] });
    this.effects = new Map();
    this.writes = 0;
  }
  _recalc() { if (!this.ready) { super._recalc(); this.ready = true; } }
  async update(changes) { this.writes += 1; await super.update(changes); fire("updateActor", this, changes, {}, game.user.id); }
  async updateEmbeddedDocuments(type, list) {
    for (const { _id, ...c } of list) { await this.items.get(_id).update(c); fire("updateItem", this.items.get(_id), { system: { isactive: c["system.isactive"] } }, {}, game.user.id); }
  }
  get stats() { return ["strength", "stamina", "appearance"].map(k => this.system.attributes[k].total); }
}
const tick = (a, id, on, user = game.user.id) => { a.items.get(id).system.isactive = on; fire("updateItem", a.items.get(id), { system: { isactive: on } }, {}, user); };
const settled = () => wait(QUIET_MS * 3 + 200);

for (const isToken of [false, true]) {
  test(`Dagon on and off, ${isToken ? "unlinked token" : "world actor"}`, async () => {
    const a = new Frog({ isToken });
    tick(a, "dagon", true); await settled();
    assert.deepEqual(a.stats, [5, 5, 0]);
    assert.equal(a.system.soak?.bashing, 5);
    tick(a, "dagon", false); await settled();
    assert.deepEqual(a.stats, [3, 3, 1]);
    assert.equal(formFixes(a), null);
  });
}

test("a late save with old totals is put right", async () => {
  const a = new Frog();
  tick(a, "dagon", true);
  await wait(QUIET_MS / 2);
  a.items.filter(i => i.type === "Bonus").forEach(i => { i.system.isactive = false; });
  await a.update({ "system.attributes.strength.total": 3 });
  await settled();
  assert.deepEqual(a.stats, [5, 5, 0]);
  await wait(QUIET_MS * 3); // already settled: another owner's slow client saves its old copy
  a.items.filter(i => i.type === "Bonus").forEach(i => { i.system.isactive = false; });
  await a.update({ "system.attributes.stamina.total": 3 });
  await settled();
  assert.deepEqual(a.stats, [5, 5, 0]);
});

test("the bonuses switch with the form, without waiting", async () => {
  const a = new Frog();
  tick(a, "dagon", true);
  await wait(QUIET_MS / 3);
  assert.equal(a.items.filter(i => i.type === "Bonus" && i.system.isactive).length, 3);
  await settled();
});

test("whole-actor saves can't switch forms, bonuses or old markers", () => {
  const a = new Frog();
  const [b] = a.items.filter(i => i.type === "Bonus");
  const tongue = a.items.getName("Frog Tongue");
  a.effects.set("live", {});
  const changes = {
    items: [{ _id: "dagon", system: { isactive: false } }, { _id: b.id, system: { isactive: false, value: 1 } }, { _id: tongue.id, system: { isactive: true } }],
    effects: [{ _id: "live", statuses: ["wca-form-dagon"] }, { _id: "gone", statuses: ["wca-form-anuran"] }, { _id: "other", statuses: ["prone"] }]
  };
  guardForms(a, changes);
  assert.deepEqual(changes.items.map(i => i.system), [{}, { value: 1 }, { isactive: true }]);
  assert.deepEqual(changes.effects.map(e => e._id), ["live", "other"]);
});

test("Rage above Willpower still comes off a form's social Attributes", () => {
  const a = new Frog({ rage: 8, willpower: 3 });
  a.system.settings.hasrage = true;
  a._addItem(bonus("dagon", "charisma", 1));
  a.items.get("dagon").system.isactive = true;
  a.items.filter(i => i.system.parentid === "dagon").forEach(i => { i.system.isactive = true; });
  assert.equal(formFixes(a).totals["system.attributes.charisma.total"], 2 + 1 - 5);
});

test("other powers, other actors and other users' clicks do nothing", async () => {
  const a = new Frog(), w = new Frog({ type: "Werewolf" }), other = new Frog();
  tick(a, a.items.getName("Frog Tongue").id, true);
  w.type = "Werewolf"; tick(w, "dagon", true);
  tick(other, "dagon", true, "someone-else");
  await settled();
  assert.deepEqual([a.writes, w.writes, other.writes], [0, 0, 0]);
});
