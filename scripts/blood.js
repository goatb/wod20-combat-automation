import { MODULE_ID } from "./config.js";
import { roundCounts, saveRoundCounts } from "./rounds.js";
import { log } from "./logger.js";

/**
 * Blood spending for vampires and ghouls.
 * - spendBlood: every blood point the module spends goes through here, so the per-turn limit
 *   (the system's bloodpool.perturn, set from generation) is checked in combat. Over the limit
 *   the player is asked and can go ahead anyway; outside combat there is no limit.
 * - Blood buff (V20): 1 blood raises a Physical Attribute by 1 for the scene. Stored as a system
 *   Bonus item (attribute_buff) flagged by the module, so the sheet, the system's rolls and the
 *   module's pools all see it. Buying more adds to the existing bonus.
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

export function bloodBuffs(actor) {
  const out = Object.fromEntries(PHYSICAL.map(k => [k, 0]));
  for (const i of bloodBuffItems(actor)) {
    if (i.system.settingtype in out) out[i.system.settingtype] += num(i.system.value);
  }
  return out;
}

/** Ask the system to recalculate totals (it only does this for world actors, not unlinked tokens). */
async function recalcTotals(actor) {
  if (actor.isToken) return;
  await actor.update({ "system.settings.isupdated": false });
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
    return `<div class="form-group"><label>${attrLabel(actor, k)} (${base}${buffs[k] ? ` +${buffs[k]}` : ""} / ${max})</label>`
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

  // Generation maximum (overridable).
  const buffs = bloodBuffs(actor);
  const max = traitMax(actor);
  const over = PHYSICAL.filter(k => amounts[k] && num(actor.system.attributes?.[k]?.value) + buffs[k] + amounts[k] > max);
  if (over.length && !override) {
    return ui.notifications.warn(t("WCA.Blood.OverMax", { names: over.map(k => attrLabel(actor, k)).join(", "), max }));
  }
  if (!await spendBlood(actor, total, { force: override })) return;

  const parts = [];
  for (const k of PHYSICAL) {
    const n = amounts[k];
    if (!n) continue;
    const existing = bloodBuffItems(actor).find(i => i.system.settingtype === k);
    const value = (existing ? num(existing.system.value) : 0) + n;
    const name = t("WCA.Blood.BuffName", { attr: attrLabel(actor, k), n: value });
    if (existing) await existing.update({ name, "system.value": value, "system.isactive": true });
    else {
      await actor.createEmbeddedDocuments("Item", [{
        name, type: "Bonus", img: `modules/${MODULE_ID}/icons/blood-buff.svg`,
        system: { type: "attribute_buff", settingtype: k, value, isactive: true },
        flags: { [MODULE_ID]: { bloodBuff: true } }
      }]);
    }
    parts.push(`${attrLabel(actor, k)} +${n}`);
  }
  await recalcTotals(actor);
  await postNote(actor, token, t("WCA.Blood.Buffed", { name: actor.name, parts: parts.join(", "), n: total, left: num(actor.system.advantages.bloodpool.temporary) }));
}

export async function endBloodBuffs(actor, token = null, { quiet = false } = {}) {
  const items = bloodBuffItems(actor);
  if (!items.length) return;
  await actor.deleteEmbeddedDocuments("Item", items.map(i => i.id));
  await recalcTotals(actor);
  if (!quiet) await postNote(actor, token, t("WCA.Blood.Ended", { name: actor.name }));
}

/** Blood buffs last the scene: end them on every combatant when the combat ends (world setting). */
export function registerBloodHooks() {
  Hooks.on("deleteCombat", combat => {
    if (!game.users.activeGM?.isSelf || !game.settings.get(MODULE_ID, "bloodBuffEndsWithCombat")) return;
    const seen = new Set();
    for (const c of combat.combatants) {
      const actor = c.actor;
      if (!actor || seen.has(actor.uuid)) continue;
      seen.add(actor.uuid);
      if (bloodBuffItems(actor).length) {
        endBloodBuffs(actor, c.token).catch(err => log.error("ending blood buffs failed", err));
      }
    }
  });
}
