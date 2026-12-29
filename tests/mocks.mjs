/**
 * Minimal Foundry VTT 12 / worldofdarkness 4.2.12 stand-ins for Node tests.
 *
 * Rule: only supply what Foundry v12 really has. 0.14.2 broke because code called a v13-only function
 * (foundry.utils.escapeHTML) and nothing caught it. foundry.utils here is frozen and holds only
 * functions that exist in v12; tests/v12-api.test.mjs checks the scripts against the same list.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LANG = JSON.parse(readFileSync(join(root, "lang/en.json"), "utf8"));
export const MODULE_ID = "wod20-combat-automation";

/* ---------------- foundry.utils (v12 subset) ---------------- */

const deepClone = v => (v === undefined ? v : structuredClone(v));
function getProperty(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setProperty(obj, path, value) {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = (o[k] ??= {});
  o[keys.at(-1)] = value;
  return true;
}
/** Functions the module may use: all exist in Foundry v12 (and v13). */
export const V12_UTILS = ["deepClone", "getProperty", "setProperty", "mergeObject", "duplicate", "randomID", "isEmpty", "expandObject", "flattenObject", "hasProperty"];

/* ---------------- documents ---------------- */

let idSeq = 0;
const newId = () => `mock${String(++idSeq).padStart(12, "0")}`;
const uuids = new Map();
const flagsApi = {
  getFlag(scope, key) { return this.flags?.[scope]?.[key]; },
  async setFlag(scope, key, value) { ((this.flags ??= {})[scope] ??= {})[key] = deepClone(value); return this; },
  async unsetFlag(scope, key) { if (this.flags?.[scope]) delete this.flags[scope][key]; return this; }
};

export class MockItem {
  constructor(data, { parent = null } = {}) {
    this._id = data._id ?? null;
    this.name = data.name;
    this.type = data.type;
    this.img = data.img ?? "icons/svg/item-bag.svg";
    this.system = deepClone(data.system ?? {});
    this.system.bonuslist ??= [];
    this.flags = deepClone(data.flags ?? {});
    this.parent = parent;
  }
  get id() { return this._id; }
  get actor() { return this.parent; }
  get uuid() { return `${this.parent?.uuid ?? ""}.Item.${this.id}`; }
  async update(changes) { for (const [k, v] of Object.entries(changes)) setProperty(this, k, v); this.parent?._recalc(); return this; }
  async delete() { return this.parent?.deleteEmbeddedDocuments("Item", [this.id]); }
  toObject() { return deepClone({ _id: this._id, name: this.name, type: this.type, system: this.system, flags: this.flags }); }
}
Object.assign(MockItem.prototype, flagsApi);

class Collection extends Map {
  find(fn) { for (const v of this.values()) if (fn(v)) return v; return undefined; }
  filter(fn) { return [...this.values()].filter(fn); }
  map(fn) { return [...this.values()].map(fn); }
  some(fn) { return [...this.values()].some(fn); }
  getName(n) { return this.find(v => v.name === n); }
  get size() { return super.size; }
  [Symbol.iterator]() { return this.values(); }
}

const ATTRS = ["strength", "dexterity", "stamina", "charisma", "manipulation", "appearance", "perception", "intelligence", "wits"];
const ABILS = ["alertness", "athletics", "brawl", "dodge", "melee", "medicine", "firearms", "occult"];

/**
 * An actor shaped like the worldofdarkness data. Attribute totals are recalculated as the system does
 * (value + bonus + active attribute_buff Bonus items) whenever the actor asks for it.
 */
export class MockActor {
  constructor({ name = "Actor", type = "Vampire", attributes = {}, abilities = {}, blood = 10, perturn = 10, willpower = 5,
    rage = null, gnosis = null, soak = null, items = [], isToken = false, breed = "", variant = "general" } = {}) {
    this._id = newId();
    this.name = name;
    this.type = type;
    this.isToken = isToken;
    this.isOwner = true;
    this.hasPlayerOwner = false;
    this.flags = {};
    this.statuses = new Set();
    this.system = {
      attributes: Object.fromEntries(ATTRS.map(k => [k, { value: attributes[k] ?? 2, bonus: 0, total: attributes[k] ?? 2, label: `wod.attributes.${k}` }])),
      abilities: Object.fromEntries(ABILS.map(k => [k, { value: abilities[k] ?? 0, label: `wod.abilities.${k}`, isvisible: k !== "dodge" }])),
      advantages: {
        willpower: { permanent: willpower, temporary: willpower, roll: willpower, label: "wod.advantages.willpower" },
        ...(type === "Vampire" ? { bloodpool: { temporary: blood, max: 10, perturn } } : {}),
        ...(rage !== null ? { rage: { permanent: rage, temporary: rage, roll: rage, label: "wod.advantages.rage" } } : {}),
        ...(gnosis !== null ? { gnosis: { permanent: gnosis, temporary: gnosis, roll: gnosis, label: "wod.advantages.gnosis" } } : {})
      },
      health: { damage: { bashing: 0, lethal: 0, aggravated: 0, woundpenalty: 0, woundlevel: "" } },
      settings: {
        variant,
        soak: soak ?? {
          bashing: { isrollable: true },
          lethal: { isrollable: type !== "Mortal" },
          aggravated: { isrollable: ["Werewolf", "Changing Breed"].includes(type) }
        }
      },
      conditions: {},
      breed
    };
    this.items = new Collection();
    for (const d of items) this._addItem(d);
    this._recalc();
    uuids.set(this.uuid, this);
  }
  get id() { return this._id; }
  get uuid() { return `Actor.${this._id}`; }
  get token() { return null; }
  getActiveTokens() { return []; }
  testUserPermission() { return true; }
  _addItem(d) {
    const item = new MockItem({ ...d, _id: d._id ?? newId() }, { parent: this });
    this.items.set(item.id, item);
    return item;
  }
  /** What the system's calculateTotals does for attributes. */
  _recalc() {
    for (const [k, a] of Object.entries(this.system.attributes)) {
      const buff = this.items.filter(i => i.type === "Bonus" && i.system.isactive && i.system.type === "attribute_buff" && i.system.settingtype === k)
        .reduce((s, i) => s + parseInt(i.system.value), 0);
      a.total = parseInt(a.value) + parseInt(a.bonus) + buff;
    }
  }
  async update(changes) {
    for (const [k, v] of Object.entries(changes)) setProperty(this, k, v);
    // The system recalculates world actors when isupdated is cleared; unlinked tokens never are.
    if (changes["system.settings.isupdated"] === false && !this.isToken) this._recalc();
    return this;
  }
  async createEmbeddedDocuments(type, data) { return data.map(d => this._addItem(d)); }
  async deleteEmbeddedDocuments(type, ids) { for (const id of ids) this.items.delete(id); return ids; }
  async toggleStatusEffect() {}
}
Object.assign(MockActor.prototype, flagsApi);

/* ---------------- chat messages ---------------- */

export const messages = new Collection();
export class MockMessage {
  constructor(data) {
    this._id = newId();
    Object.assign(this, deepClone({ ...data, rolls: [] }));
    this.updates = 0;
  }
  get id() { return this._id; }
  canUserModify() { return true; }
  async update(changes) {
    for (const [k, v] of Object.entries(changes)) if (k !== "rolls") setProperty(this, k, deepClone(v));
    this.updates += 1;
    return this;
  }
}
Object.assign(MockMessage.prototype, flagsApi);

/* ---------------- dice ---------------- */

/** Faces for the next rolls: push arrays; a roll with no queued faces rolls all 8s. */
export const faceQueue = [];
export class MockRoll {
  constructor(formula) { this.formula = formula; this.count = parseInt(formula); }
  async evaluate() {
    const queued = faceQueue.shift();
    const faces = Array.from({ length: this.count }, (_, i) => queued?.[i] ?? 8);
    this.dice = [{ results: faces.map(result => ({ result })) }];
    rollLog.push({ formula: this.formula, count: this.count, faces });
    return this;
  }
  toJSON() { return { formula: this.formula }; }
}
export const rollLog = [];

/* ---------------- dialogs ---------------- */

/** Button the next Dialog presses (key), or null to close it. Dialog.confirm answers `confirmAnswer`. */
export const dialogs = { next: [], confirmAnswer: true, shown: [] };
class MockDialog {
  constructor(data) { this.data = data; }
  render() {
    dialogs.shown.push({ title: this.data.title, buttons: Object.keys(this.data.buttons) });
    const key = dialogs.next.shift();
    queueMicrotask(() => {
      const b = key ? this.data.buttons[key] : null;
      if (b?.callback) b.callback([{ querySelector: () => null }]);
      else this.data.close?.();
    });
    return this;
  }
  static async confirm() { return dialogs.confirmAnswer; }
}

/* ---------------- globals ---------------- */

export const notes = { warn: [], info: [], error: [] };
const SETTINGS = {
  enabled: true, showRollDialog: false, autoSoakNpc: false, bloodLimit: true, soakDiff: 6,
  dodgeDiffMelee: 6, dodgeDiffRanged: 6, blockDiff: 6, blockArmedDiff: 8, debug: false,
  werewolfNaturalWeapons: false, werewolfNaturalWeaponNames: "bite, claw", trackAmmo: false,
  werewolfRageAttacks: false, disciplineIcons: false, celerityInitiative: false
};

export function format(key, data = {}) {
  const s = LANG[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in data ? String(data[k]) : `{${k}}`));
}

export function install() {
  globalThis.foundry = { utils: Object.freeze({ deepClone, getProperty, setProperty, mergeObject: Object.assign, duplicate: deepClone }) };
  globalThis.Handlebars = { escapeExpression: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;") };
  globalThis.game = {
    i18n: { localize: k => LANG[k] ?? k, format },
    settings: { get: (scope, key) => scope === "core" ? (key === "rollMode" ? "publicroll" : undefined) : SETTINGS[key] },
    user: { id: "gm", isGM: true, name: "GM", targets: new Set(), getFlag: () => undefined, setFlag: async () => {} },
    users: { activeGM: { isSelf: true }, filter: () => [] },
    combat: null,
    combats: new Collection(),
    messages,
    dice3d: null,
    system: { id: "worldofdarkness" }
  };
  globalThis.ui = {
    notifications: {
      warn: m => notes.warn.push(m), info: m => notes.info.push(m), error: m => notes.error.push(m)
    }
  };
  globalThis.CONFIG = {
    Item: { documentClass: MockItem },
    Actor: { documentClass: MockActor },
    worldofdarkness: {
      lowestDifficulty: 2,
      damageTypes: { bashing: "wod.health.bashing", lethal: "wod.health.lethal", aggravated: "wod.health.aggravated" }
    },
    sounds: { dice: "" },
    statusEffects: []
  };
  globalThis.Roll = MockRoll;
  globalThis.Dialog = MockDialog;
  globalThis.Hooks = { on() {}, once() {}, callAll() {} };
  globalThis.FormApplication = class {};
  globalThis.Item = MockItem;
  globalThis.Actor = MockActor;
  globalThis.canvas = { scene: { id: "scene1" }, hud: null, tokens: { controlled: [] }, templates: { placeables: [] } };
  globalThis.ChatMessage = {
    getSpeaker: () => ({}),
    getWhisperRecipients: () => [],
    applyRollMode: () => {},
    create: async data => {
      const m = new MockMessage(data);
      messages.set(m.id, m);
      return m;
    }
  };
  globalThis.fromUuidSync = uuid => uuids.get(uuid) ?? null;
  globalThis.renderTemplate = async () => "";
  globalThis.loadTemplates = async () => {};
}

/** Reset per-test state. */
export function reset() {
  faceQueue.length = 0;
  rollLog.length = 0;
  dialogs.next.length = 0;
  dialogs.shown.length = 0;
  dialogs.confirmAnswer = true;
  for (const k of Object.keys(notes)) notes[k].length = 0;
  messages.clear();
  game.combat = null;
  game.combats.clear();
}

/** A started combat with a round, so per-turn blood counts apply. */
export function startCombat(id = "combat1", round = 1) {
  const combat = { id, round, started: true, combatants: [] };
  game.combat = combat;
  game.combats.set(id, combat);
  return combat;
}

/** A target as startAttack takes it (a token document stand-in). */
export const asTarget = actor => ({ actor, uuid: null, name: actor.name, texture: { src: "" } });

/** Discipline Power item data. */
export const discipline = (name, value) => ({ name, type: "Power", system: { type: "wod.types.discipline", game: "vampire", value } });

/**
 * Press a card button through the module's own chat hook, with shift held (no dialogs), and wait for it to finish.
 * @returns the message
 */
export async function press(onRenderChatMessage, message, action, role = "either") {
  let handler = null;
  const el = {
    dataset: { wcaAction: action, wcaRole: role },
    addEventListener: (type, fn) => { handler = fn; },
    remove: () => {}
  };
  const root = { querySelectorAll: sel => (sel === "[data-wca-action]" ? [el] : []), querySelector: () => null };
  onRenderChatMessage(message, [root]);
  if (!handler) throw new Error(`no handler for ${action}`);
  const before = message.updates;
  handler({ preventDefault() {}, stopPropagation() {}, shiftKey: true });
  for (let i = 0; i < 200 && message.updates === before; i++) await new Promise(r => setImmediate(r));
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  return message;
}

export const cardState = message => message.getFlag(MODULE_ID, "combat");
