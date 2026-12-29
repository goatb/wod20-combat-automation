import { MODULE_ID, escapeHTML as esc } from "./config.js";
import { buildActorPack } from "./spirits.js";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

const load = file => fetch(`modules/${MODULE_ID}/data/${file}.json`).then(r => r.json());

/** Create or refresh an Item compendium: items with the same name are updated in place. */
async function upsertItemPack(name, label, list) {
  let pack = game.packs.get(`world.${name}`);
  if (!pack) pack = await CompendiumCollection.createCompendium({ type: "Item", label, name, package: "world" });
  if (pack.locked) await pack.configure({ locked: false });
  const index = await pack.getIndex();
  const byName = new Map(index.map(e => [e.name, e._id]));
  const create = [];
  const update = [];
  for (const data of list) {
    const id = byName.get(data.name);
    if (id) update.push({ ...data, _id: id });
    else create.push(data);
  }
  if (create.length) await Item.createDocuments(create, { pack: pack.collection });
  if (update.length) await Item.updateDocuments(update, { pack: pack.collection });
  ui.notifications.info(t("WCA.Lore.Imported", { pack: pack.title, n: create.length, m: update.length }));
  return pack;
}

/* -------------------------------------------- */
/*  Fetishes and talens (W20 pp. 221–229)       */
/* -------------------------------------------- */

export function fetishItemData(f) {
  const head = f.kind === "talen"
    ? t("WCA.Lore.TalenHead", { g: f.gnosis })
    : t("WCA.Lore.FetishHead", { level: f.level, g: f.gnosis });
  const description = `<p><strong>${esc(head)}</strong> ${esc(f.summary)}</p><p><em>${esc(f.source)}</em></p>`;
  if (f.kind === "weapon") {
    const w = f.weapon;
    return {
      name: f.name,
      type: "Melee Weapon",
      img: "icons/svg/sword.svg",
      system: {
        iscreated: true, ismagical: true, isweapon: true, istwohanded: !!w.twohanded, reference: f.source, description,
        attack: { attribute: "dexterity", ability: w.ability ?? "melee", accuracy: 0, isrollable: true },
        damage: { attribute: "strength", bonus: w.bonus, type: w.type, isrollable: true },
        difficulty: w.difficulty
      },
      flags: { [MODULE_ID]: { silver: !!w.silver, fetish: { level: f.level, gnosis: f.gnosis } } }
    };
  }
  return {
    name: f.name,
    type: "Fetish",
    img: f.kind === "talen" ? "icons/svg/item-bag.svg" : "icons/svg/aura.svg",
    system: {
      iscreated: true, ismagical: true,
      type: f.kind === "talen" ? "wod.types.talen" : "wod.types.fetish",
      level: f.level, gnosis: f.gnosis, difficulty: f.gnosis,
      isrollable: f.kind !== "talen",
      reference: f.source, description
    },
    flags: { [MODULE_ID]: { fetish: { level: f.level, gnosis: f.gnosis, kind: f.kind } } }
  };
}

export async function importFetishes() {
  return upsertItemPack("wca-fetishes", t("WCA.Lore.FetishPack"), (await load("fetishes")).map(fetishItemData));
}

/* -------------------------------------------- */
/*  Rites (W20 pp. 202–220)                     */
/* -------------------------------------------- */

export function riteItemData(r) {
  const lines = [esc(r.summary)];
  if (r.dice1) {
    const pool = [r.dice1, r.dice2].filter(Boolean).map(k => k[0].toUpperCase() + k.slice(1)).join(" + ");
    lines.push(t("WCA.Lore.RiteRoll", { pool, diff: r.difficulty < 0 ? t("WCA.Lore.Varies") : r.difficulty }));
  }
  if (r.difficultyNote) lines.push(esc(r.difficultyNote));
  if (r.gnosis) lines.push(t("WCA.Lore.RiteGnosis", { g: esc(r.gnosis) }));
  lines.push(t("WCA.Lore.RiteHelpers"));
  return {
    name: r.name,
    type: "Power",
    system: {
      iscreated: true,
      game: "werewolf",
      type: "wod.types.rite",
      level: String(r.level),
      value: r.level,
      category: r.category,
      dice1: r.dice1, dice2: r.dice2,
      // "Varies" (-1) can't be rolled by the system: roll at 7 and adjust in the roll dialog.
      difficulty: r.dice1 ? (r.difficulty < 0 ? 7 : r.difficulty) : 0,
      isrollable: !!r.dice1,
      reference: r.source,
      description: `<p><strong>${t(`WCA.Lore.RiteType.${r.category}`)}${r.level ? ` · ${t("WCA.Lore.Level", { n: r.level })}` : ""}</strong></p>`
        + lines.map(l => `<p>${l}</p>`).join("") + `<p><em>${esc(r.source)}</em></p>`
    },
    flags: { [MODULE_ID]: { rite: { category: r.category } } }
  };
}

export async function importRites() {
  return upsertItemPack("wca-rites", t("WCA.Lore.RitePack"), (await load("rites")).map(riteItemData));
}

/* -------------------------------------------- */
/*  Fomori and Wyrm beasts (Book of the Wyrm)   */
/* -------------------------------------------- */

export function fomorUpdateData(f) {
  const u = {
    "system.advantages.willpower.permanent": f.willpower,
    "system.advantages.willpower.temporary": f.willpower,
    "system.notes": `${f.note ? `<p>${esc(f.note)}</p>` : ""}<p><em>${esc(f.source)}</em></p>`,
    // Without a sheet type the system asks for one every time the sheet opens.
    "system.settings.variant": "general",
    "system.settings.variantsheet": "",
    "system.settings.haswillpower": true,
    "system.settings.powers.haspowers": true,
    "system.settings.isupdated": false,
    [`flags.${MODULE_ID}.fomor`]: true
  };
  for (const [k, v] of Object.entries(f.attributes)) u[`system.attributes.${k}.value`] = v;
  for (const [k, v] of Object.entries(f.abilities)) {
    u[`system.abilities.${k}.value`] = v;
    u[`system.abilities.${k}.isvisible`] = true;
  }
  for (const key of ["rage", "gnosis"]) {
    if (!f[key]) continue;
    u[`system.settings.has${key}`] = true;
    u[`system.advantages.${key}.permanent`] = f[key];
    u[`system.advantages.${key}.temporary`] = f[key];
  }
  return u;
}

export function fomorItems(f) {
  const items = f.powers.map(p => ({
    name: p.name,
    type: "Power",
    system: { iscreated: true, game: "werewolf", type: "wod.types.power", description: p.summary ? `<p>${esc(p.summary)}</p>` : "" }
  }));
  for (const w of f.weapons) {
    items.push({
      name: w.name,
      type: "Melee Weapon",
      img: "icons/svg/sword.svg",
      system: {
        iscreated: true, isnatural: true, isequipped: true,
        attack: { attribute: "dexterity", ability: "brawl", accuracy: 0, isrollable: true },
        damage: { attribute: "strength", bonus: w.bonus, type: w.type, isrollable: true },
        difficulty: 6
      }
    });
  }
  return items;
}

export async function importFomori() {
  if (!game.user.isGM) return ui.notifications.warn(t("WCA.Charm.GMOnly"));
  return buildActorPack({
    name: "wca-fomori",
    label: t("WCA.Lore.FomoriPack"),
    entries: await load("fomori"),
    type: f => f.actorType,
    update: fomorUpdateData,
    items: fomorItems
  });
}

/** One button for the three: fetishes and talens, rites, fomori. */
export async function importLore() {
  if (!game.user.isGM) return ui.notifications.warn(t("WCA.Charm.GMOnly"));
  await importFetishes();
  await importRites();
  await importFomori();
}

export class LoreImportMenu extends FormApplication {
  render() {
    importLore().catch(err => {
      console.error(err);
      ui.notifications.error(t("WCA.Lore.ImportFailed"));
    });
    return this;
  }
}
