import { MODULE_ID } from "./config.js";
import { roundCounts, saveRoundCounts } from "./rounds.js";
import { log } from "./logger.js";

/**
 * Blood spending for vampires and ghouls.
 * - spendBlood: every blood point the module spends goes through here, so the per-turn limit
 *   (the system's bloodpool.perturn, set from generation) is checked in combat. Over the limit
 *   the player is asked and can go ahead anyway; outside combat there is no limit.
 * - Blood buff (V20 p. 268): 1 blood raises a Physical Attribute by 1 for the scene, up to one dot
 *   over the generation maximum. Table rule: that extra dot lasts the scene only if the natural rating
 *   is already at the maximum; otherwise it lasts one round. Stored as system Bonus items
 *   (attribute_buff) flagged by the module, so the sheet, the system's rolls and the module's pools
 *   all see them. Buying more adds to the existing bonus.
 */

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;

export const PHYSICAL = ["strength", "dexterity", "stamina"];

/** Vampires and ghouls: anyone with a blood pool. */
export function hasBlood(actor) {
  return !!actor?.system?.advantages?.bloodpool && (actor.type === "Vampire" || actor.system.settings?.variant === "ghoul");
}

export function bloodInfo(actor) {
  const pool = actor.system.advantages?.bloodpool ?? {};
  const counts = roundCounts(actor);
  const perTurn = Math.max(1, num(pool.perturn));
  const spent = counts?.blood ?? 0;
  return { pool: num(pool.temporary), perTurn, spent, left: Math.max(0, perTurn - spent), inCombat: !!counts, counts };
}

function confirmOverLimit(actor, n, info) {
  return Dialog.confirm({
    title: t("WCA.Blood.LimitTitle"),
    content: `<p>${t("WCA.Blood.LimitText", { name: actor.name, n, spent: info.spent, perTurn: info.perTurn })}</p>`,
    defaultYes: false
  });
}

/**
 * Spend n blood. Returns true if it was spent.
 * @param {object} [options]
 * @param {boolean} [options.force]  skip the per-turn limit check (already confirmed or overridden)
 */
export async function spendBlood(actor, n, { force = false } = {}) {
  if (n <= 0) return true;
  const info = bloodInfo(actor);
  if (info.pool < n) {
    ui.notifications.warn(t("WCA.Blood.NotEnough", { name: actor.name, n, pool: info.pool }));
    return false;
  }
  const enforce = game.settings.get(MODULE_ID, "bloodLimit");
  if (enforce && info.inCombat && !force && info.spent + n > info.perTurn) {
    if (!await confirmOverLimit(actor, n, info)) return false;
  }
  await actor.update({ "system.advantages.bloodpool.temporary": info.pool - n });
  if (info.counts) {
    info.counts.blood = info.spent + n;
    await saveRoundCounts(actor, info.counts);
  }
  return true;
}

/* -------------------------------------------- */
/*  Blood buff                                  */
/* -------------------------------------------- */

/** Highest a trait can go for this generation (same table as the system); ghouls and others: 5. */
export function traitMax(actor) {
  if (actor.type !== "Vampire") return 5;
  const gen = num(actor.system.generation) - num(actor.system.generationmod);
  return { 7: 6, 6: 7, 5: 8, 4: 9 }[gen] ?? (gen > 0 && gen < 4 ? 10 : 5);
}

export function bloodBuffItems(actor) {
  return actor.items.filter(i => i.type === "Bonus" && i.getFlag(MODULE_ID, "bloodBuff"));
}

const isTemp = item => !!item.getFlag(MODULE_ID, "temp");

/** Current blood buffs per attribute, split into scene-long and one-round dots. */
export function bloodBuffs(actor) {
  const out = Object.fromEntries(PHYSICAL.map(k => [k, { scene: 0, temp: 0 }]));
  for (const i of bloodBuffItems(actor)) {
    const b = out[i.system.settingtype];
    if (b) b[isTemp(i) ? "temp" : "scene"] += num(i.system.value);
  }
  return out;
}

/**
 * Where n new dots go. Cap: generation max + 1 (never above 10).
 * Natural rating at max: the dots last the scene. Below max: dots up to the max last the scene,
 * the one above it lasts one round. With override the cap isn't checked.
 */
export function planBuff({ base, scene, temp, n, max, override = false }) {
  const cap = Math.min(10, max + 1);
  const over = base + scene + temp + n > cap;
  if (over && !override) return { error: true, cap };
  if (base >= max) return { toScene: n, toTemp: 0, cap };
  const toScene = Math.min(n, Math.max(0, max - base - scene));
  return { toScene, toTemp: n - toScene, cap };
}

/**
 * Get the new buff into the attribute totals. World actors: ask the system to recalculate.
 * Unlinked tokens (generic enemies): the system never recalculates them, so the module moves
 * each attribute's stored total by the change itself (kept in that token's own data).
 * @param {Record<string, number>} deltas  change per attribute key
 */
export async function recalcTotals(actor, deltas) {
  if (!actor.isToken) return actor.update({ "system.settings.isupdated": false });
  const update = {};
  for (const [k, d] of Object.entries(deltas)) {
    const attr = actor.system.attributes?.[k];
    if (attr && d) update[`system.attributes.${k}.total`] = num(attr.total ?? attr.value) + d;
  }
  if (Object.keys(update).length) await actor.update(update);
}

/** Per-attribute sum of the given buff items' values (negative, for removal). */
function removalDeltas(items) {
  const out = {};
  for (const i of items) out[i.system.settingtype] = (out[i.system.settingtype] ?? 0) - num(i.system.value);
  return out;
}

function attrLabel(actor, key) {
  const label = actor.system.attributes?.[key]?.label;
  return label ? game.i18n.localize(label) : key;
}

function buffDialog(actor) {
  const info = bloodInfo(actor);
  const buffs = bloodBuffs(actor);
  const max = traitMax(actor);
  const rows = PHYSICAL.map(k => {
    const base = num(actor.system.attributes?.[k]?.value);
    const b = buffs[k];
    const extra = (b.scene ? ` +${b.scene}` : "") + (b.temp ? ` +${b.temp} ${t("WCA.Blood.ThisRound")}` : "");
    return `<div class="form-group"><label>${attrLabel(actor, k)} (${base}${extra} / ${max})</label>`
      + `<input type="number" name="${k}" value="0" min="0" step="1"/></div>`;
  }).join("");
  const limit = info.inCombat
    ? t("WCA.Blood.LimitInfo", { left: info.left, perTurn: info.perTurn })
    : t("WCA.Blood.NoLimitInfo");
  const content = `<form class="wca-buff-form">
    <p>${t("WCA.Blood.Pool", { pool: info.pool })} ${limit}</p>
    ${rows}
    <div class="form-group"><label>${t("WCA.Blood.Override")}</label><input type="checkbox" name="override"/></div>
    <p class="notes">${t("WCA.Blood.BuffHint")}</p>
  </form>`;
  const anyBuff = bloodBuffItems(actor).length > 0;

  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    const read = html => {
      const root = html[0] ?? html;
      const amounts = Object.fromEntries(PHYSICAL.map(k => [k, Math.max(0, num(root.querySelector(`[name=${k}]`).value))]));
      return { action: "buff", amounts, override: root.querySelector("[name=override]").checked };
    };
    const buttons = {
      buff: { icon: '<i class="fa-solid fa-droplet"></i>', label: t("WCA.Blood.Spend"), callback: html => finish(read(html)) }
    };
    if (anyBuff) buttons.end = { icon: '<i class="fa-solid fa-xmark"></i>', label: t("WCA.Blood.End"), callback: () => finish({ action: "end" }) };
    buttons.cancel = { label: t("WCA.Dialog.Cancel"), callback: () => finish(null) };
    new Dialog({ title: t("WCA.Blood.BuffTitle", { name: actor.name }), content, buttons, default: "buff", close: () => finish(null) },
      { classes: ["dialog", "wca-dialog"] }).render(true);
  });
}

async function postNote(actor, token, text) {
  const whisper = [...new Set([
    ...ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    ...game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")).map(u => u.id)
  ])];
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token }),
    content: `<div class="wca-card wca-blood"><div class="wca-note">${text}</div></div>`,
    whisper
  });
}

/** HUD button: buy Physical dots with blood, or end the buffs. */
export async function bloodBuffPrompt(actor, token) {
  const choice = await buffDialog(actor);
  if (!choice) return;
  if (choice.action === "end") return endBloodBuffs(actor, token);

  const { amounts, override } = choice;
  const total = PHYSICAL.reduce((s, k) => s + amounts[k], 0);
  if (!total) return;

  // Generation maximum + 1 (overridable); the dot over the max may last only this round.
  const buffs = bloodBuffs(actor);
  const max = traitMax(actor);
  const plans = {};
  const over = [];
  for (const k of PHYSICAL) {
    if (!amounts[k]) continue;
    plans[k] = planBuff({ base: num(actor.system.attributes?.[k]?.value), ...buffs[k], n: amounts[k], max, override });
    if (plans[k].error) over.push(k);
  }
  if (over.length) {
    return ui.notifications.warn(t("WCA.Blood.OverMax", { names: over.map(k => attrLabel(actor, k)).join(", "), cap: Math.min(10, max + 1) }));
  }
  if (!await spendBlood(actor, total, { force: override })) return;

  const combat = game.combat?.started ? game.combat : null;
  const parts = [];
  const deltas = {};
  for (const [k, plan] of Object.entries(plans)) {
    deltas[k] = plan.toScene + plan.toTemp;
    if (plan.toScene) await addBuff(actor, k, plan.toScene, null);
    if (plan.toTemp) await addBuff(actor, k, plan.toTemp, { combatId: combat?.id ?? null, round: combat?.round ?? null });
    parts.push(plan.toTemp
      ? t("WCA.Blood.PartTemp", { attr: attrLabel(actor, k), n: plan.toScene + plan.toTemp, temp: plan.toTemp })
      : `${attrLabel(actor, k)} +${plan.toScene}`);
  }
  await recalcTotals(actor, deltas);
  await postNote(actor, token, t("WCA.Blood.Buffed", { name: actor.name, parts: parts.join(", "), n: total, left: num(actor.system.advantages.bloodpool.temporary) }));
}

/** Add dots to the scene buff item (temp null) or the one-round item for an attribute. */
async function addBuff(actor, key, n, temp) {
  const existing = bloodBuffItems(actor).find(i => i.system.settingtype === key && isTemp(i) === !!temp);
  const value = (existing ? num(existing.system.value) : 0) + n;
  const name = t(temp ? "WCA.Blood.BuffNameTemp" : "WCA.Blood.BuffName", { attr: attrLabel(actor, key), n: value });
  if (existing) {
    const update = { name, "system.value": value, "system.isactive": true };
    if (temp) update[`flags.${MODULE_ID}.temp`] = temp;
    return existing.update(update);
  }
  return actor.createEmbeddedDocuments("Item", [{
    name, type: "Bonus", img: `modules/${MODULE_ID}/icons/blood-buff.svg`,
    system: { type: "attribute_buff", settingtype: key, value, isactive: true },
    flags: { [MODULE_ID]: temp ? { bloodBuff: true, temp } : { bloodBuff: true } }
  }]);
}

/** One-round dots end when a later round starts (or in another combat). */
async function expireTempBuffs(actor, combat, token) {
  const expired = bloodBuffItems(actor).filter(i => {
    const tmp = i.getFlag(MODULE_ID, "temp");
    return tmp && (tmp.combatId !== combat.id || (tmp.round ?? 0) < combat.round);
  });
  if (!expired.length) return;
  const deltas = removalDeltas(expired);
  await actor.deleteEmbeddedDocuments("Item", expired.map(i => i.id));
  await recalcTotals(actor, deltas);
  await postNote(actor, token, t("WCA.Blood.TempEnded", { name: actor.name, attrs: expired.map(i => attrLabel(actor, i.system.settingtype)).join(", ") }));
}

export async function endBloodBuffs(actor, token = null, { quiet = false } = {}) {
  const items = bloodBuffItems(actor);
  if (!items.length) return;
  const deltas = removalDeltas(items);
  await actor.deleteEmbeddedDocuments("Item", items.map(i => i.id));
  await recalcTotals(actor, deltas);
  if (!quiet) await postNote(actor, token, t("WCA.Blood.Ended", { name: actor.name }));
}

/** Blood buffs last the scene: end them on every combatant when the combat ends (world setting). */
export function registerBloodHooks() {
  Hooks.on("updateCombat", (combat, changes) => {
    if (!("round" in changes) || !game.users.activeGM?.isSelf) return;
    const seen = new Set();
    for (const c of combat.combatants) {
      const actor = c.actor;
      if (!actor || seen.has(actor.uuid)) continue;
      seen.add(actor.uuid);
      expireTempBuffs(actor, combat, c.token).catch(err => log.error("expiring blood buffs failed", err));
    }
  });
  Hooks.on("deleteCombat", combat => {
    if (!game.users.activeGM?.isSelf) return;
    const endAll = game.settings.get(MODULE_ID, "bloodBuffEndsWithCombat");
    const seen = new Set();
    for (const c of combat.combatants) {
      const actor = c.actor;
      if (!actor || seen.has(actor.uuid)) continue;
      seen.add(actor.uuid);
      const run = endAll
        ? (bloodBuffItems(actor).length ? endBloodBuffs(actor, c.token) : null)
        : expireTempBuffs(actor, { id: null, round: Infinity }, c.token);
      run?.catch(err => log.error("ending blood buffs failed", err));
    }
  });
}
