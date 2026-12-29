/** Token markers for Celerity, Potence, Fortitude and the blood buff: each follows only its own items. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { install, reset, MockActor, MockItem, dialogs, discipline } from "./mocks.mjs";

install();
const hooks = {};
Hooks.on = (name, fn) => { (hooks[name] ??= []).push(fn); };
const get = game.settings.get;
game.settings.get = (scope, key) => ["disciplineIcons", "creatureFormIcons"].includes(key) ? true : get(scope, key);
for (const id of ["celerity", "potence", "fortitude", "bloodbuff", "form-anuran", "form-dagon", "form-crinos"]) CONFIG.statusEffects.push({ id: `wca-${id}` });

const { registerEffectHooks } = await import("../scripts/effects.js");
const dc = await import("../scripts/disciplines-combat.js");
registerEffectHooks();
beforeEach(() => reset());

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
const fire = (name, ...args) => (hooks[name] ?? []).forEach(fn => fn(...args));

/** An actor whose items fire Foundry's item hooks, and whose status changes are slow enough to overlap. */
class LiveActor extends MockActor {
  added = [];
  async createEmbeddedDocuments(type, data) {
    const made = await super.createEmbeddedDocuments(type, data);
    made.forEach(i => fire("createItem", i, {}, game.user.id));
    return made;
  }
  async deleteEmbeddedDocuments(type, ids) {
    const gone = ids.map(id => this.items.get(id));
    await super.deleteEmbeddedDocuments(type, ids);
    gone.forEach(i => fire("deleteItem", i, {}, game.user.id));
    return ids;
  }
  async toggleStatusEffect(id, { active }) {
    await new Promise(r => setImmediate(r));
    if (active) { this.added.push(id); this.statuses.add(id); }
    else this.statuses.delete(id);
  }
}
const setActive = async (item, on) => { await item.update({ "system.isactive": on }); fire("updateItem", item, {}, {}, game.user.id); await settle(); };
const active = (name, v) => { const d = discipline(name, v); d.system.isactive = true; return d; };
const power = (name, parentid) => ({ name, type: "Power", system: { type: "wod.types.disciplinepower", parentid, isactive: false } });
const vampire = () => new LiveActor({ type: "Vampire", items: [active("Celerity", 2), active("Fortitude", 2), discipline("Vicissitude", 6)] });

test("Horrid Form from the HUD doesn't light Celerity or Fortitude, on or off", async () => {
  const a = vampire();
  dialogs.next.push("horrid");
  await dc.formPrompt(a, null); await settle();
  assert.deepEqual(a.added, []);
  dialogs.next.push("end");
  await dc.formPrompt(a, null); await settle();
  assert.deepEqual(a.added, []);
});

test("ticking Horrid Form on the sheet doesn't light them either", async () => {
  const a = vampire();
  const horrid = a._addItem(power("[4] Horrid Form", a.items.getName("Vicissitude").id));
  await setActive(horrid, true);
  await setActive(horrid, false);
  assert.deepEqual(a.added, []);
});

test("each marker still follows its own discipline and its powers", async () => {
  const a = vampire();
  const cel = a.items.getName("Celerity");
  await setActive(cel, true);
  assert.deepEqual([...a.statuses], ["wca-celerity"]);
  await setActive(cel, false);
  assert.deepEqual([...a.statuses], []);
  const p = a._addItem(power("[1] Celerity", cel.id));
  await setActive(p, true);
  assert.deepEqual([...a.statuses], ["wca-celerity"]);
  await setActive(p, false);
  assert.deepEqual([...a.statuses], []);
});

test("blood buff on two Attributes at once: one marker, gone when both end", async () => {
  const a = vampire();
  const buff = k => ({ name: k, type: "Bonus", system: { type: "attribute_buff", settingtype: k, value: 1, isactive: true }, flags: { "wod20-combat-automation": { bloodBuff: true } } });
  const items = await a.createEmbeddedDocuments("Item", [buff("strength"), buff("stamina")]); await settle();
  assert.deepEqual(a.added, ["wca-bloodbuff"]);
  await a.deleteEmbeddedDocuments("Item", items.map(i => i.id)); await settle();
  assert.equal(a.statuses.size, 0);
});

const shape = (name, parentType = "wod.types.power") => ({ name, type: "Power", system: { type: parentType, isactive: false } });

test("a Creature's form marker follows its checkbox; other powers do nothing", async () => {
  const a = new LiveActor({ type: "Creature", items: [shape("Shapechange - Anuran"), shape("Shapechange - Dagon"), shape("Frog Tongue")] });
  const [anuran, dagon, tongue] = ["Shapechange - Anuran", "Shapechange - Dagon", "Frog Tongue"].map(n => a.items.getName(n));
  await setActive(tongue, true);
  assert.deepEqual([...a.statuses], []);
  await setActive(anuran, true);
  assert.deepEqual([...a.statuses], ["wca-form-anuran"]);
  await setActive(anuran, false);
  await setActive(dagon, true);
  assert.deepEqual([...a.statuses], ["wca-form-dagon"]);
  await a.deleteEmbeddedDocuments("Item", [dagon.id]); await settle();
  assert.deepEqual([...a.statuses], []);
});

test("a Werewolf's item named like a form gets no module marker", async () => {
  const a = new LiveActor({ type: "Werewolf", items: [shape("Shapechange - Crinos")] });
  await setActive(a.items.getName("Shapechange - Crinos"), true);
  assert.deepEqual(a.added, []);
});
