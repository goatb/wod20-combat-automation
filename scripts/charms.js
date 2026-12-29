import { MODULE_ID, successText } from "./config.js";
import { readEssence, writeEssence, readDamage, writeDamage } from "./health.js";
import { rollPool } from "./dice.js";
import { asGM, hasRelay, setSocketHandlers } from "./socket.js";
import { toggleMaterialize } from "./umbra.js";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => {
  const n = parseInt(v);
  return Number.isFinite(n) ? n : 0;
};

export const PACK_NAME = "wca-spirit-charms";

export function isCharm(item) {
  return item?.type === "Power" && item.system?.type === "wod.types.charm";
}

/** Charms the module knows by name when they weren't imported from its compendium (made by hand). */
const BY_NAME = [
  [/^atomic blast/i, { effect: "blast", essence: 1, multiplier: 2 }],
  [/^blast\b/i, { effect: "blast", essence: 1 }],
  [/^armou?r$/i, { effect: "armor", essence: 2 }],
  [/^city tree.s trunk/i, { effect: "armor", essence: 2, passiveSoak: 8 }],
  [/^freeze/i, { effect: "area", essence: 0, damage: "aggravated", lowerRage: true }],
  [/^healing$/i, { effect: "heal", essence: 0 }],
  [/^materiali[sz]e/i, { effect: "materialize", essence: 0 }],
  [/^umbraquake/i, { effect: "area", essence: 0, damage: "bashing", halfRage: true, note: "WCA.Area.QuakeNote" }]
];

/** What the module automates for a charm: { effect: "armor" | "blast" | "area", essence, ... }, or null. */
export function charmAutomation(item) {
  if (!isCharm(item)) return null;
  const flag = item.getFlag?.(MODULE_ID, "charm");
  if (flag?.effect) return flag;
  for (const [re, auto] of BY_NAME) if (re.test(item.name.trim())) return auto;
  return null;
}

/** Soak dice from Armor-type charms: Gnosis while active, plus any permanent soak (City Tree's Trunk). */
export function charmSoakParts(actor) {
  const parts = [];
  const gnosis = num(actor.system.advantages?.gnosis?.permanent);
  for (const item of actor.items ?? []) {
    const auto = charmAutomation(item);
    if (auto?.effect !== "armor") continue;
    if (auto.passiveSoak) parts.push({ label: item.name, value: auto.passiveSoak });
    if (item.system.isactive && gnosis) parts.push({ label: item.name, value: gnosis });
  }
  return parts;
}

/** Pay a charm's Essence. False (with a warning) when the spirit doesn't have enough. */
export async function spendCharmEssence(actor, item, cost) {
  if (!cost) return true;
  const have = readEssence(actor);
  if (have < cost) {
    ui.notifications.warn(t("WCA.Charm.NoEssence", { name: actor.name, charm: item.name, n: cost, have }));
    return false;
  }
  await writeEssence(actor, have - cost);
  return true;
}

/** Turn an Armor-type charm on (pays its Essence) or off. */
export async function toggleCharm(actor, item) {
  const auto = charmAutomation(item);
  if (!auto || !actor.isOwner) return;
  const on = !item.system.isactive;
  if (on && !(await spendCharmEssence(actor, item, num(auto.essence)))) return;
  await item.update({ "system.isactive": on });
  ui.notifications.info(t(on ? "WCA.Charm.On" : "WCA.Charm.Off", { name: actor.name, charm: item.name, n: num(auto.essence) }));
}

/** Buttons on the charm rows of a spirit's sheet: power toggle for Armor charms, attack for Blast charms. */
export function renderCharmButtons(sheet, root, { startBlast, startArea }) {
  const actor = sheet.actor;
  for (const chat of root.querySelectorAll(".send-chat[data-itemid]")) {
    const item = actor.items.get(chat.dataset.itemid);
    const auto = charmAutomation(item);
    if (!auto || chat.parentElement.querySelector(".wca-charm")) continue;
    const a = document.createElement("a");
    a.className = "wca-charm";
    if (auto.effect === "armor") {
      a.innerHTML = `<i class="icon fa-solid fa-shield${item.system.isactive ? "" : "-halved"}"></i>`;
      a.title = t(item.system.isactive ? "WCA.Charm.ArmorOff" : "WCA.Charm.ArmorOn", { n: num(auto.essence) });
      if (item.system.isactive) a.classList.add("active");
      a.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        toggleCharm(actor, item);
      });
    }
    else if (auto.effect === "materialize") {
      a.innerHTML = `<i class="icon fa-solid fa-${item.system.isactive ? "person" : "ghost"}"></i>`;
      a.title = t(item.system.isactive ? "WCA.Materialize.HintOff" : "WCA.Materialize.HintOn");
      if (item.system.isactive) a.classList.add("active");
      a.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        toggleMaterialize(actor, item);
      });
    }
    else if (auto.effect === "heal") {
      a.innerHTML = `<i class="icon fa-solid fa-hand-holding-heart"></i>`;
      a.title = t("WCA.Heal.CharmHint");
      a.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        healCharm({ actor, item, token: sheet.token?.object ?? null });
      });
    }
    else if (auto.effect === "area") {
      a.innerHTML = `<i class="icon fa-solid fa-circle-radiation"></i>`;
      a.title = t("WCA.Charm.AreaHint");
      a.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        startArea({ actor, item, token: sheet.token?.object ?? null });
      });
    }
    else {
      a.innerHTML = `<i class="icon fa-solid fa-burst"></i>`;
      a.title = t("WCA.Charm.BlastHint", { n: num(auto.essence) });
      a.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        startBlast({ actor, item, token: sheet.token?.object ?? null });
      });
    }
    chat.before(a);
  }
}

/* -------------------------------------------- */
/*  Healing (W20 p. 367)                        */
/* -------------------------------------------- */

const HEAL_ORDER = { lethal: ["lethal", "bashing"], aggravated: ["aggravated", "lethal", "bashing"] };

/** Heal up to `levels` health levels, worst first. Lethal mode can't touch aggravated wounds. */
export function healedDamage(damage, levels, mode) {
  const after = { ...damage };
  let left = levels;
  for (const k of HEAL_ORDER[mode] ?? HEAL_ORDER.lethal) {
    const n = Math.min(left, after[k]);
    after[k] -= n;
    left -= n;
  }
  return { after, healed: levels - left };
}

async function writeHealing(actorUuid, damage) {
  const actor = fromUuidSync(actorUuid);
  if (actor) await writeDamage(actor, damage);
}

function healModeDialog(actor) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    new Dialog({
      title: t("WCA.Heal.CharmTitle", { name: actor.name }),
      content: `<p>${t("WCA.Heal.CharmAsk")}</p>`,
      buttons: {
        lethal: { icon: '<i class="fa-solid fa-droplet"></i>', label: t("WCA.Heal.ModeLethal"), callback: () => finish("lethal") },
        aggravated: { icon: '<i class="fa-solid fa-fire"></i>', label: t("WCA.Heal.ModeAggravated"), callback: () => finish("aggravated") }
      },
      default: "lethal",
      close: () => finish(null)
    }, { classes: ["dialog", "wca-dialog"] }).render(true);
  });
}

/**
 * Healing charm: roll Gnosis (6 for lethal, 8 for aggravated); on a success each targeted token
 * heals health levels equal to the spirit's Gnosis. Once per scene per target: in combat, a target
 * this charm already healed is skipped.
 */
export async function healCharm({ actor, item, token = null }) {
  if (!actor?.isOwner || !item) return null;
  const targets = [...game.user.targets].map(tk => tk.actor ? { tk, actor: tk.actor } : null).filter(Boolean);
  if (!targets.length) return ui.notifications.warn(t("WCA.Heal.NoTarget")), null;
  const mode = await healModeDialog(actor);
  if (!mode) return null;
  const gnosis = num(actor.system.advantages?.gnosis?.permanent);
  const difficulty = mode === "aggravated" ? 8 : 6;

  const sceneKey = game.combat?.id ?? null;
  const used = sceneKey ? (item.getFlag(MODULE_ID, "healed")?.[sceneKey] ?? []) : [];
  const { roll, result } = await rollPool({ dice: gnosis, difficulty });
  const lines = [t("WCA.Heal.CharmRoll", { name: actor.name, charm: item.name, dice: gnosis, diff: difficulty, s: successText(result.total) })];
  const healedNow = [];
  for (const { tk, actor: target } of targets) {
    if (target.system?.settings?.variant === "spirit") { lines.push(t("WCA.Heal.NotSpirit", { name: tk.name })); continue; }
    if (used.includes(target.uuid)) { lines.push(t("WCA.Heal.Already", { name: tk.name })); continue; }
    if (result.total < 1) continue;
    const before = readDamage(target.system);
    const { after, healed } = healedDamage(before, gnosis, mode);
    healedNow.push(target.uuid);
    if (!healed) { lines.push(t("WCA.Heal.CharmNothing", { name: tk.name })); continue; }
    if (target.isOwner) await writeDamage(target, after);
    else if (hasRelay()) await asGM("healCharm", target.uuid, after);
    else { lines.push(t("WCA.Heal.NoRelay", { name: tk.name })); continue; }
    lines.push(t("WCA.Heal.CharmHealed", { name: tk.name, n: healed }));
  }
  if (result.total < 1) lines.push(t("WCA.Heal.CharmFailed"));
  if (sceneKey && healedNow.length) await item.setFlag(MODULE_ID, "healed", { [sceneKey]: [...used, ...healedNow] });
  const faces = (result.dice ?? []).map(d => `<span class="wca-die">${d.value ?? d}</span>`).join(" ");
  const chatData = {
    content: `<div class="wca-card wca-heal"><p>${lines.join("</p><p>")}</p><p>${faces}</p></div>`,
    speaker: ChatMessage.getSpeaker({ actor, token: token?.document ?? null }),
    rolls: roll ? [roll] : []
  };
  if (roll && !game.dice3d) chatData.sound = CONFIG.sounds.dice;
  return ChatMessage.create(chatData);
}

setSocketHandlers({ healCharm: writeHealing });

/* -------------------------------------------- */
/*  Compendium import                           */
/* -------------------------------------------- */

export function charmItemData(c) {
  const auto = c.automation ? { ...c.automation, essence: c.essence } : null;
  const cost = c.essence ? `<strong>${t("WCA.Charm.Cost", { n: c.essence })}</strong> ` : "";
  const roll = c.dice && c.difficulty < 0 ? ` <em>${t("WCA.Charm.VariesNote")}</em>` : "";
  return {
    name: c.name,
    type: "Power",
    img: { blast: "icons/svg/explosion.svg", armor: "icons/svg/shield.svg", area: "icons/svg/frozen.svg" }[c.automation?.effect] ?? "icons/svg/aura.svg",
    system: {
      game: "werewolf",
      type: "wod.types.charm",
      iscreated: true,
      isrollable: !!c.dice,
      dice1: c.dice,
      dice2: "",
      // The system reads -1 as "varies"; the sheet shows that, and its roll dialog lets the difficulty be set.
      difficulty: c.dice ? (c.difficulty < 0 ? 6 : c.difficulty) : 0,
      reference: c.source,
      description: `<p>${cost}${c.summary}${roll}</p><p><em>${c.group} · ${c.source}</em></p>`
    },
    flags: { [MODULE_ID]: { charm: auto, charmGroup: c.group } }
  };
}

/**
 * Build (or refresh) the world compendium "Spirit Charms (W20)" from the module's charm list.
 * Charms already in it are updated by name; anything else in the pack is left alone.
 */
export async function importCharms() {
  if (!game.user.isGM) return ui.notifications.warn(t("WCA.Charm.GMOnly"));
  const list = await (await fetch(`modules/${MODULE_ID}/data/charms.json`)).json();
  let pack = game.packs.get(`world.${PACK_NAME}`);
  if (!pack) {
    pack = await CompendiumCollection.createCompendium({ type: "Item", label: t("WCA.Charm.PackLabel"), name: PACK_NAME, package: "world" });
  }
  if (pack.locked) await pack.configure({ locked: false });
  const index = await pack.getIndex();
  const byName = new Map(index.map(e => [e.name, e._id]));
  const create = [];
  const update = [];
  for (const c of list) {
    const data = charmItemData(c);
    const id = byName.get(c.name);
    if (id) update.push({ ...data, _id: id });
    else create.push(data);
  }
  if (create.length) await Item.createDocuments(create, { pack: pack.collection });
  if (update.length) await Item.updateDocuments(update, { pack: pack.collection });
  ui.notifications.info(t("WCA.Charm.Imported", { n: create.length, m: update.length, pack: pack.title }));
  pack.render(true);
  return pack;
}

/** Settings button that runs the import. */
export class CharmImportMenu extends FormApplication {
  render() {
    importCharms().catch(err => {
      console.error(err);
      ui.notifications.error(t("WCA.Charm.ImportFailed"));
    });
    return this;
  }
}
