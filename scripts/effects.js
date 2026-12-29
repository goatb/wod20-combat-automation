import { MODULE_ID, FIRE_HEAT, FIRE_SIZE } from "./config.js";
import { celerity } from "./actor-data.js";
import { giftIgnoresPain, giftInitiative, isSpurred } from "./gifts.js";
import { readDamage, writeDamage, clearExpiredStuns } from "./health.js";
import { postBurnCard } from "./card.js";
import { hasBlood, spendBlood, bloodBuffPrompt, bloodBuffItems } from "./blood.js";
import { clearSpur } from "./spur.js";
import { log } from "./logger.js";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;

function whisperTo(actor) {
  return [...new Set([
    ...ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    ...game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")).map(u => u.id)
  ])];
}

export async function postNote(actor, token, cls, text) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token }),
    content: `<div class="wca-card ${cls}"><div class="wca-note">${text}</div></div>`,
    whisper: whisperTo(actor)
  });
}

/* -------------------------------------------- */
/*  Celerity on initiative (V20 p. 271)         */
/* -------------------------------------------- */

/**
 * Celerity dots add to the initiative rating. Added in memory each time the actor's data is prepared,
 * so the system's initiative roll and the sheet both see it. The system rebuilds the stored total from
 * Dexterity + Wits whenever it recalculates, so the extra never piles up in the saved data.
 * Unlinked tokens also get their own wound penalty here (see below).
 * Runs during "setup", before the world's actors are prepared.
 */
export function registerCelerityInitiative() {
  const proto = CONFIG.Actor.documentClass?.prototype;
  if (!proto) return;
  const original = proto.prepareDerivedData;
  proto.prepareDerivedData = function (...args) {
    const out = original.apply(this, args);
    try {
      const init = this.system?.initiative;
      if (init && game.settings.get(MODULE_ID, "celerityInitiative")) {
        const cel = celerity(this);
        if (cel) init.total = num(init.total) + cel;
      }
      if (init) {
        // Gifts such as Spirit of the Fray.
        const gift = giftInitiative(this);
        if (gift) init.total = num(init.total) + gift;

        // The wound penalty already inside the system's total. Unlinked tokens (generic enemies) keep the
        // base actor's total, with the base actor's penalty in it; the system never recalculates them.
        const pen = a => Math.min(0, Math.max(-10, num(a?._source?.system?.health?.damage?.woundpenalty ?? a?.system?.health?.damage?.woundpenalty)));
        if (!this.system.conditions?.isignoringpain && this.system.settings?.variant !== "spirit") {
          const unlinked = this.isToken && this.token?.delta?._source?.system?.initiative === undefined;
          const base = unlinked ? this.token.baseActor : null;
          const included = base ? pen(base) : pen(this);
          // Resist Pain and similar Gifts: take the penalty out; otherwise use this token's own penalty.
          const wanted = giftIgnoresPain(this) ? 0 : pen(this);
          if (base || wanted !== included) init.total = num(init.total) + wanted - included;
        }
      }
    }
    catch (err) {
      log.error("celerity initiative failed", err);
    }
    return out;
  };
}

/* -------------------------------------------- */
/*  Healing with blood                          */
/* -------------------------------------------- */


/**
 * V20: 1 blood heals 1 bashing or lethal level. Heals lethal first; shift-click heals bashing first.
 */
export async function bloodHeal(actor, token, { bashingFirst = false } = {}) {
  const damage = readDamage(actor.system);
  if (damage.bashing + damage.lethal < 1) return ui.notifications.info(t("WCA.Heal.Nothing", { name: actor.name }));
  if (!await spendBlood(actor, 1)) return;
  const blood = num(actor.system.advantages.bloodpool.temporary) + 1;

  const order = bashingFirst ? ["bashing", "lethal"] : ["lethal", "bashing"];
  const healed = order.find(k => damage[k] > 0);
  await writeDamage(actor, { ...damage, [healed]: damage[healed] - 1 });
  const type = game.i18n.localize(CONFIG.worldofdarkness?.damageTypes?.[healed] ?? healed);
  await postNote(actor, token, "wca-heal", t("WCA.Heal.Done", { name: actor.name, type, left: blood - 1 }));
}

/* -------------------------------------------- */
/*  Burning (V20 p. 297)                        */
/* -------------------------------------------- */

export function burning(actor) {
  return actor?.getFlag(MODULE_ID, "burning") ?? null;
}

async function setBurningIcon(actor, active) {
  if (!CONFIG.statusEffects?.some(e => e.id === "burning") || typeof actor.toggleStatusEffect !== "function") return;
  if (actor.statuses?.has("burning") === active) return;
  await actor.toggleStatusEffect("burning", { active });
}

function burnDialog(actor) {
  const opts = (obj, prefix, suffix) => Object.entries(obj)
    .map(([k, v]) => `<option value="${k}">${t(`${prefix}.${k}`)} (${t(suffix, { n: v })})</option>`).join("");
  const content = `<form class="wca-burn-form">
    <div class="form-group"><label>${t("WCA.Burn.Size")}</label><select name="size">${opts(FIRE_SIZE, "WCA.Burn.SizeOpt", "WCA.Burn.Levels")}</select></div>
    <div class="form-group"><label>${t("WCA.Burn.Heat")}</label><select name="heat">${opts(FIRE_HEAT, "WCA.Burn.HeatOpt", "WCA.Burn.SoakDiff")}</select></div>
    <div class="form-group"><label>${t("WCA.Burn.Now")}</label><input type="checkbox" name="now" checked/></div>
    <p class="notes">${t("WCA.Burn.Hint")}</p>
  </form>`;
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    new Dialog({
      title: t("WCA.Burn.Title", { name: actor.name }),
      content,
      buttons: {
        ok: {
          icon: '<i class="fa-solid fa-fire"></i>',
          label: t("WCA.Burn.Ignite"),
          callback: html => {
            const root = html[0] ?? html;
            const size = root.querySelector("[name=size]").value;
            const heat = root.querySelector("[name=heat]").value;
            finish({ levels: FIRE_SIZE[size], heat: FIRE_HEAT[heat], now: root.querySelector("[name=now]").checked });
          }
        },
        cancel: { label: t("WCA.Dialog.Cancel"), callback: () => finish(null) }
      },
      default: "ok",
      close: () => finish(null)
    }, { classes: ["dialog", "wca-dialog"] }).render(true);
  });
}

/** Set an actor on fire (dialog) or put the fire out. */
export async function toggleBurning(actor, token) {
  if (burning(actor)) {
    await actor.unsetFlag(MODULE_ID, "burning");
    await setBurningIcon(actor, false);
    return postNote(actor, token, "wca-burn", t("WCA.Burn.Out", { name: actor.name }));
  }
  const choice = await burnDialog(actor);
  if (!choice) return;
  const burn = { levels: choice.levels, heat: choice.heat };
  await actor.setFlag(MODULE_ID, "burning", burn);
  await setBurningIcon(actor, true);
  if (choice.now) await postBurnCard(actor, token, burn);
}

/** New round: a fire card for every burning combatant. */
async function burnCombatants(combat) {
  const seen = new Set();
  for (const c of combat.combatants) {
    const actor = c.actor;
    if (!actor || c.isDefeated || seen.has(actor.uuid)) continue;
    seen.add(actor.uuid);
    const burn = burning(actor);
    if (burn) await postBurnCard(actor, c.token, burn);
  }
}

/* -------------------------------------------- */
/*  Physical discipline icons                   */
/* -------------------------------------------- */

const PHYSICAL_DISCIPLINES = ["celerity", "potence", "fortitude"];
/** Creature forms (the Mockery Breeds). The system marks forms on Werewolf actors only; Crinos reuses its icon. */
const CREATURE_FORMS = {
  anuran: null, dagon: null, ungeziefer: null, bandia: null, kiforu: null, faru: null,
  crinos: "systems/worldofdarkness/assets/img/werewolf/form/form_crinos.svg"
};
const POWER_TYPES = ["wod.types.disciplinepower", "wod.types.disciplinepathpower"];

/** Token status icons the module adds to the core list (init). */
export function registerStatusEffects() {
  const add = (id, name, img) => {
    if (!CONFIG.statusEffects.some(e => e.id === id)) CONFIG.statusEffects.push({ id, name, img });
  };
  for (const d of PHYSICAL_DISCIPLINES) add(`wca-${d}`, `WCA.Status.${d}`, `modules/${MODULE_ID}/icons/${d}.svg`);
  for (const [f, img] of Object.entries(CREATURE_FORMS)) add(`wca-form-${f}`, `wod.shapes.${f}`, img ?? `modules/${MODULE_ID}/icons/form-${f}.svg`);
  add("wca-bloodbuff", "WCA.Status.bloodbuff", `modules/${MODULE_ID}/icons/blood-buff.svg`);
  add("wca-shadowplay", "WCA.Status.shadowplay", `modules/${MODULE_ID}/icons/shadow-play.svg`);
  add("wca-spurred", "WCA.Status.spurred", `modules/${MODULE_ID}/icons/spur-claws.svg`);
}

/**
 * A physical discipline is "on" when its discipline item, or one of its powers (linked by parentid),
 * is switched active on the sheet.
 */
function activeDisciplines(actor) {
  const on = new Set();
  const powers = actor.items.filter(i => i.type === "Power");
  for (const name of PHYSICAL_DISCIPLINES) {
    const disc = powers.find(i => i.system?.type === "wod.types.discipline" && i.name.trim().toLowerCase() === name);
    if (!disc) continue;
    if (disc.system.isactive || powers.some(i => POWER_TYPES.includes(i.system?.type) && i.system.parentid === disc.id && i.system.isactive)) on.add(name);
  }
  return on;
}

export async function setIcon(actor, id, active) {
  if (!CONFIG.statusEffects.some(e => e.id === id) || typeof actor.toggleStatusEffect !== "function") return;
  if (!!actor.statuses?.has(id) === active) return;
  await actor.toggleStatusEffect(id, { active });
}

/**
 * The one icon a changed item can affect: its own physical discipline, or the blood buff. Null for everything else,
 * so switching on Horrid Form (or adding its Bonus items) never touches the Celerity or Fortitude icons.
 */
function iconFor(actor, item) {
  if (item.type === "Bonus") return item.getFlag(MODULE_ID, "bloodBuff") ? "bloodbuff" : null;
  const disc = POWER_TYPES.includes(item.system?.type) ? actor.items.get(item.system.parentid) : item;
  if (disc?.system?.type !== "wod.types.discipline") return null;
  const name = disc.name.trim().toLowerCase();
  return PHYSICAL_DISCIPLINES.includes(name) ? name : null;
}

/** The form a Creature's "Shapechange - <Form>" power stands for, by its English or translated name; null for other items. */
export function creatureForm(actor, item) {
  if (actor.type !== "Creature" || item.type !== "Power" || item.system?.type !== "wod.types.power") return null;
  const name = item.name.match(/\s[-–]\s*([^-–]+)$/)?.[1].trim().toLowerCase();
  if (!name) return null;
  return Object.keys(CREATURE_FORMS).find(f => name === f || name === t(`wod.shapes.${f}`).toLowerCase()) ?? null;
}

/** Icon changes run one at a time per actor: several items changing at once must not add the same icon twice. */
const iconQueue = new Map();

function queueIcon(actor, id, isOn) {
  const run = () => setIcon(actor, id, isOn());
  const next = (iconQueue.get(actor.uuid) ?? Promise.resolve()).then(run);
  const settled = next.catch(() => {}).then(() => { if (iconQueue.get(actor.uuid) === settled) iconQueue.delete(actor.uuid); });
  iconQueue.set(actor.uuid, settled);
  return next;
}

export function syncDisciplineIcon(actor, item) {
  if (!actor || !game.settings.get(MODULE_ID, "disciplineIcons")) return Promise.resolve();
  const icon = iconFor(actor, item);
  if (!icon) return Promise.resolve();
  return queueIcon(actor, `wca-${icon}`, () => icon === "bloodbuff" ? bloodBuffItems(actor).length > 0 : activeDisciplines(actor).has(icon));
}

/** A Creature's form marker follows the form's checkbox on the sheet. */
export function syncFormIcon(actor, item) {
  if (!actor || !game.settings.get(MODULE_ID, "creatureFormIcons")) return Promise.resolve();
  const form = creatureForm(actor, item);
  if (!form) return Promise.resolve();
  return queueIcon(actor, `wca-form-${form}`, () => actor.items.some(i => i.system?.isactive && creatureForm(actor, i) === form));
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

export function registerEffectHooks() {
  // The user who changed the item syncs the icons (they own the actor).
  const onItem = (item, userId) => {
    const actor = item.parent;
    if (!(actor instanceof Actor) || !["Power", "Bonus"].includes(item.type) || userId !== game.user.id) return;
    syncDisciplineIcon(actor, item).catch(err => log.error("discipline icons failed", err));
    syncFormIcon(actor, item).catch(err => log.error("form icons failed", err));
  };
  Hooks.on("createItem", (item, options, userId) => onItem(item, userId));
  Hooks.on("updateItem", (item, changes, options, userId) => onItem(item, userId));
  Hooks.on("deleteItem", (item, options, userId) => onItem(item, userId));

  Hooks.on("updateCombat", (combat, changes) => {
    if (!("round" in changes) || !game.users.activeGM?.isSelf) return;
    (async () => {
      await clearExpiredStuns(combat);
      if (combat.round >= 2) await burnCombatants(combat);
    })().catch(err => log.error("round effects failed", err));
  });
  Hooks.on("deleteCombat", combat => {
    if (!game.users.activeGM?.isSelf) return;
    clearExpiredStuns(combat, { all: true }).catch(err => log.error("stun cleanup failed", err));
    // With the fight over there's time to pull Spur Claws out.
    (async () => {
      for (const c of combat.combatants) if (isSpurred(c.actor)) await clearSpur(c.actor);
    })().catch(err => log.error("spur cleanup failed", err));
  });
}

/** Token HUD buttons: blood healing (vampires, ghouls) and burning. */
export function addEffectHudButtons(actor, token, column) {
  if (hasBlood(actor)) {
    const heal = document.createElement("div");
    heal.className = "control-icon wca-hud-heal";
    heal.title = t("WCA.Heal.Tooltip");
    heal.innerHTML = '<i class="fa-solid fa-droplet"></i>';
    heal.addEventListener("click", event => {
      event.preventDefault();
      bloodHeal(actor, token.document, { bashingFirst: event.shiftKey }).catch(err => log.error("blood heal failed", err));
    });
    column.append(heal);

    const buff = document.createElement("div");
    buff.className = `control-icon wca-hud-buff${bloodBuffItems(actor).length ? " active" : ""}`;
    buff.title = t("WCA.Blood.BuffTooltip");
    buff.innerHTML = `<img src="modules/${MODULE_ID}/icons/blood-buff.svg" width="36" height="36" alt=""/>`;
    buff.addEventListener("click", event => {
      event.preventDefault();
      bloodBuffPrompt(actor, token.document).then(() => canvas.hud?.token?.render()).catch(err => log.error("blood buff failed", err));
    });
    column.append(buff);
  }
  const fire = document.createElement("div");
  fire.className = `control-icon wca-hud-burn${burning(actor) ? " active" : ""}`;
  fire.title = t(burning(actor) ? "WCA.Burn.TooltipOut" : "WCA.Burn.Tooltip");
  fire.innerHTML = '<i class="fa-solid fa-fire"></i>';
  fire.addEventListener("click", event => {
    event.preventDefault();
    toggleBurning(actor, token.document).then(() => canvas.hud?.token?.render()).catch(err => log.error("burning failed", err));
  });
  column.append(fire);
}
