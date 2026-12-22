import { MODULE_ID } from "./config.js";
import { charmItemData } from "./charms.js";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

export const SPIRIT_PACK = "wca-spirits";

/** The same settings the system's own "spirit" variant sets on a Creature. */
const SPIRIT_SETTINGS = {
  "system.settings.variant": "spirit",
  "system.settings.variantsheet": "",
  "system.settings.haswillpower": true,
  "system.settings.hasrage": true,
  "system.settings.hasgnosis": true,
  "system.settings.hasessence": true,
  "system.settings.haspath": false,
  "system.settings.hasbloodpool": false,
  "system.settings.hasvirtue": false,
  "system.settings.powers.haspowers": true,
  "system.settings.powers.hasgifts": true,
  "system.settings.powers.hascharms": true,
  "system.settings.soak.bashing.isrollable": true,
  "system.settings.soak.lethal.isrollable": true,
  "system.settings.soak.aggravated.isrollable": true
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Wait (briefly) for the system's own create/update steps on an actor to finish. */
async function waitFor(test, ms = 4000) {
  for (let waited = 0; waited < ms; waited += 100) {
    if (test()) return true;
    await sleep(100);
  }
  return test();
}

function trait(key, value) {
  return {
    [`system.advantages.${key}.permanent`]: value,
    [`system.advantages.${key}.temporary`]: value,
    [`system.advantages.${key}.max`]: Math.max(10, value)
  };
}

/** Data for one spirit's actor update (traits, Essence, notes, flags). */
export function spiritUpdateData(s) {
  const lines = [];
  if (s.essenceRange) lines.push(t("WCA.Spirit.EssenceRange", { range: s.essenceRange }));
  if (s.note) lines.push(s.note);
  lines.push(`${s.group} · ${s.source}`);
  return {
    ...SPIRIT_SETTINGS,
    ...trait("willpower", s.willpower),
    ...trait("rage", s.rage),
    ...trait("gnosis", s.gnosis),
    "system.advantages.essence.temporary": s.essence,
    "system.advantages.essence.max": s.essence,
    "system.notes": lines.map(l => `<p>${l}</p>`).join(""),
    "system.settings.isupdated": false,
    [`flags.${MODULE_ID}.spiritGroup`]: s.group
  };
}

/** Charm items for one spirit: from the module's charm list, plus its own special Charms. */
export function spiritCharmItems(s, charmsByName) {
  const items = [];
  for (const entry of s.charms) {
    const name = typeof entry === "string" ? entry : entry.name;
    const c = charmsByName.get(name);
    if (!c) continue;
    const data = charmItemData(c);
    if (entry.label) data.name = entry.label;
    items.push(data);
  }
  for (const x of s.extraCharms ?? []) {
    items.push(charmItemData({ name: x.name, group: t("WCA.Spirit.Special"), dice: "", difficulty: 0, essence: 0, source: s.source, summary: x.summary }));
  }
  return items;
}

/**
 * Build (or refresh) the world compendium "Spirits (W20)" from the core book's spirit statlines.
 * Each spirit is made as a world actor first so the system sets up its sheet, then copied into the pack.
 */
export async function importSpirits() {
  if (!game.user.isGM) return ui.notifications.warn(t("WCA.Charm.GMOnly"));
  const [core, more, charms] = await Promise.all(["spirits", "spirits-more", "charms"].map(f =>
    fetch(`modules/${MODULE_ID}/data/${f}.json`).then(r => r.json())));
  const charmsByName = new Map(charms.map(c => [c.name, c]));
  return buildActorPack({
    name: SPIRIT_PACK,
    label: t("WCA.Spirit.PackLabel"),
    entries: [...core, ...more],
    type: "Creature",
    update: spiritUpdateData,
    items: s => spiritCharmItems(s, charmsByName)
  });
}

/**
 * Build (or refresh) a world Actor compendium. Each entry is made as a world actor first so the
 * system runs its own setup on it, then updated, given its items, copied into the pack and deleted.
 * Entries already in the pack (same name) are replaced; anything else in it is left alone.
 */
export async function buildActorPack({ name, label, entries, type, update, items }) {
  let pack = game.packs.get(`world.${name}`);
  if (!pack) pack = await CompendiumCollection.createCompendium({ type: "Actor", label, name, package: "world" });
  if (pack.locked) await pack.configure({ locked: false });
  const index = await pack.getIndex();
  const old = index.filter(e => entries.some(s => s.name === e.name)).map(e => e._id);

  ui.notifications.info(t("WCA.Spirit.Working", { n: entries.length, pack: label }));
  const made = [];
  for (const s of entries) {
    let actor;
    try {
      actor = await Actor.create({ name: s.name, type: typeof type === "function" ? type(s) : type, prototypeToken: { name: s.name, actorLink: false } });
      await waitFor(() => actor.system.settings?.iscreated);
      await actor.update(update(s));
      await waitFor(() => actor.system.settings?.isupdated !== false, 3000);
      const list = items(s);
      if (list.length) await actor.createEmbeddedDocuments("Item", list);
      made.push(actor.toCompendium(pack));
    } catch (err) {
      console.error(`${MODULE_ID} | import failed for ${s.name}`, err);
    } finally {
      await actor?.delete();
    }
  }
  if (old.length) await Actor.deleteDocuments(old, { pack: pack.collection });
  if (made.length) await Actor.createDocuments(made, { pack: pack.collection });
  ui.notifications.info(t("WCA.Spirit.Imported", { n: made.length, m: old.length, pack: pack.title }));
  pack.render(true);
  return pack;
}

/** Settings button that runs the import. */
export class SpiritImportMenu extends FormApplication {
  render() {
    importSpirits().catch(err => {
      console.error(err);
      ui.notifications.error(t("WCA.Spirit.ImportFailed"));
    });
    return this;
  }
}
