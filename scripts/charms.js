import { MODULE_ID } from "./config.js";
import { readEssence, writeEssence } from "./health.js";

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
