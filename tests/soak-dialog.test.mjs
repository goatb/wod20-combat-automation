/** The soak dialog's difficulty follows "Fire or sunlight" while Skin of the Adder is on. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { install, reset, MockActor, cardState, discipline, asTarget, press } from "./mocks.mjs";

install();
const get = game.settings.get;
let showDialog = false;
game.settings.get = (scope, key) => key === "showRollDialog" ? showDialog : get(scope, key);

/** A dialog with a form: `script(form, change)` fills it in, then Roll is pressed. */
let script = null;
globalThis.Dialog = class {
  constructor(data) { this.data = data; }
  render() {
    const listeners = [];
    const form = {
      elements: { difficulty: { value: "5" }, diceMod: { value: "0" }, diffMod: { value: "0" }, "field-damageType": { value: "aggravated" }, "field-fireOrSun": { checked: false } },
      addEventListener: (type, fn) => listeners.push(fn)
    };
    const html = [{ querySelector: () => form }];
    this.data.render?.(html);
    script(form, name => listeners.forEach(fn => fn({ target: { name } })));
    this.data.buttons.roll.callback(html);
    return this;
  }
};

const { startAttack, onRenderChatMessage } = await import("../scripts/card.js");
const dc = await import("../scripts/disciplines-combat.js");
beforeEach(() => { reset(); showDialog = false; });

const bite = { name: "Bite", type: "Melee Weapon", system: { isnatural: true, isequipped: true, difficulty: 6, attack: { attribute: "dexterity", ability: "brawl", accuracy: 0, isrollable: true }, damage: { attribute: "strength", bonus: 1, type: "aggravated", isrollable: true } } };

/** Click Roll soak without shift, so the dialog opens. */
async function soakWithDialog(message) {
  let handler;
  const el = { dataset: { wcaAction: "roll-soak", wcaRole: "defender" }, addEventListener: (t, fn) => { handler = fn; }, remove() {} };
  onRenderChatMessage(message, [{ querySelectorAll: s => s === "[data-wca-action]" ? [el] : [], querySelector: () => null }]);
  showDialog = true;
  handler({ preventDefault() {}, stopPropagation() {}, shiftKey: false });
  for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r));
  return cardState(message).soak;
}
async function bitten() {
  const a = new MockActor({ items: [discipline("Serpentis", 3), discipline("Fortitude", 2)] });
  await dc.toggleAdder(a, null);
  const biter = new MockActor({ name: "Biter", attributes: { dexterity: 4 }, abilities: { brawl: 3 }, items: [bite] });
  const m = await startAttack({ actor: biter, item: biter.items.getName("Bite"), targets: [asTarget(a)], skipDialog: true });
  if (cardState(m).step === "defense") await press(onRenderChatMessage, m, "defend-none");
  await press(onRenderChatMessage, m, "roll-damage", "attacker");
  return m;
}
const tick = (form, change, on) => { form.elements["field-fireOrSun"].checked = on; change("field-fireOrSun"); };

test("ticking fire shows 6 and rolls at 6; unticking goes back to 5", async () => {
  const seen = [];
  script = (form, change) => { tick(form, change, true); seen.push(+form.elements.difficulty.value); };
  assert.equal((await soakWithDialog(await bitten())).difficulty.final, 6);
  showDialog = false;
  script = (form, change) => { tick(form, change, true); tick(form, change, false); seen.push(+form.elements.difficulty.value); };
  assert.equal((await soakWithDialog(await bitten())).difficulty.final, 5);
  assert.deepEqual(seen, [6, 5]);
});

test("a typed difficulty is kept, even 5 with fire ticked", async () => {
  script = (form, change) => { form.elements.difficulty.value = "7"; tick(form, change, true); };
  assert.equal((await soakWithDialog(await bitten())).difficulty.final, 7);
  showDialog = false;
  script = (form, change) => { tick(form, change, true); form.elements.difficulty.value = "5"; };
  assert.equal((await soakWithDialog(await bitten())).difficulty.final, 5);
});
