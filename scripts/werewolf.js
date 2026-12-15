import { MODULE_ID } from "./config.js";
import { breedInfo, activeForm, getAttribute } from "./actor-data.js";
import { readDamage, writeDamage } from "./health.js";
import { rollPool } from "./dice.js";
import { log } from "./logger.js";
import { staminaPenalty } from "./obtenebration.js";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;

export function isWerewolf(actor) {
  return actor?.type === "Werewolf";
}

/* -------------------------------------------- */
/*  Rage for extra attacks (W20 p. 266)         */
/* -------------------------------------------- */

/**
 * A werewolf's second and later attacks in a round each cost 1 Rage,
 * up to half the character's permanent Rage (rounded up) in extra actions per turn.
 * @returns {Promise<{spent: boolean, note: string|null, warn: string|null}>}
 */
export async function spendRageForExtraAttack(actor, counts) {
  const none = { spent: false, note: null, warn: null };
  if (!game.settings.get(MODULE_ID, "werewolfRageActions") || !isWerewolf(actor) || !counts || counts.attacks < 1) return none;
  const rage = actor.system.advantages?.rage ?? {};
  const cap = Math.ceil(num(rage.permanent) / 2);
  const temp = num(rage.temporary);
  if (counts.rage >= cap) {
    const warn = t("WCA.Rage.Cap", { cap });
    return { spent: false, note: warn, warn };
  }
  if (temp < 1) {
    const warn = t("WCA.Rage.Empty");
    return { spent: false, note: warn, warn };
  }
  await actor.update({ "system.advantages.rage.temporary": temp - 1 });
  counts.rage += 1;
  return { spent: true, note: t("WCA.Rage.Spent", { n: counts.rage, cap, left: temp - 1 }), warn: null };
}

/* -------------------------------------------- */
/*  Rage gain (table rule)                      */
/* -------------------------------------------- */

/** +1 temporary Rage, up to permanent Rage. Returns true if it went up. */
async function gainRage(actor) {
  const rage = actor.system.advantages?.rage;
  if (!rage) return false;
  const temp = num(rage.temporary);
  if (temp >= num(rage.permanent)) return false;
  await actor.update({ "system.advantages.rage.temporary": temp + 1 });
  return true;
}

function ownerIds(actor) {
  return game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")).map(u => u.id);
}

/** One whispered chat line listing who gained Rage and why. */
async function postRageGain(actors, reason) {
  if (!actors.length) return;
  const names = actors.map(a => a.name).join(", ");
  await ChatMessage.create({
    content: `<div class="wca-card wca-rage"><div class="wca-note">${t("WCA.Rage.Gained", { names, reason: t(reason) })}</div></div>`,
    whisper: [...new Set([...ChatMessage.getWhisperRecipients("GM").map(u => u.id), ...actors.flatMap(ownerIds)])]
  });
}

/** Werewolf actors among a combat's combatants, each once. */
function combatWerewolves(combat) {
  const seen = new Map();
  for (const c of combat?.combatants ?? []) {
    if (c.isDefeated || !isWerewolf(c.actor)) continue;
    seen.set(c.actor.uuid, c.actor);
  }
  return [...seen.values()];
}

/**
 * GM side, after damage is applied to an actor: a hurt werewolf gains 1 Rage,
 * and when a player character is hurt, every other player-owned werewolf in the combat (packmates) gains 1.
 */
export async function rageOnHurt(ref) {
  if (!game.settings.get(MODULE_ID, "werewolfRageGain") || !ref) return false;
  // Token first: an unlinked token (generic enemy) has its own synthetic actor.
  const hurt = (ref.tokenUuid ? fromUuidSync(ref.tokenUuid)?.actor : null) ?? (ref.actorUuid ? fromUuidSync(ref.actorUuid) : null);
  if (!hurt) return false;
  const gained = [];
  if (isWerewolf(hurt) && await gainRage(hurt)) gained.push(hurt);
  await postRageGain(gained, "WCA.Rage.ReasonHurt");

  if (!hurt.hasPlayerOwner || !game.combat) return true;
  const pack = [];
  for (const actor of combatWerewolves(game.combat)) {
    if (actor.uuid === hurt.uuid || !actor.hasPlayerOwner) continue;
    if (await gainRage(actor)) pack.push(actor);
  }
  await postRageGain(pack, "WCA.Rage.ReasonPack");
  return true;
}

/** Each new round: every werewolf combatant gains 1 Rage. */
async function rageEachRound(combat) {
  const gained = [];
  for (const actor of combatWerewolves(combat)) {
    if (await gainRage(actor)) gained.push(actor);
  }
  await postRageGain(gained, "WCA.Rage.ReasonRound");
}

/* -------------------------------------------- */
/*  Regeneration (W20 p. 256)                   */
/* -------------------------------------------- */

/** Can this werewolf regenerate in its current form? Metis: any form. Homid/lupus breeds: not in breed form. */
export function canRegenerate(actor) {
  if (!isWerewolf(actor)) return false;
  const { form, isMetis } = breedInfo(actor);
  if (isMetis || !form) return true;
  return activeForm(actor) !== form;
}

/**
 * Each new combat round: every werewolf combatant that can regenerate and has bashing or lethal damage
 * rolls Stamina (difficulty 8, reflexive). Success heals the worst level (lethal before bashing).
 * A botch is just a failure (table rule).
 */
async function regenerateCombatants(combat) {
  const seen = new Set();
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor || seen.has(actor.uuid) || combatant.isDefeated) continue;
    seen.add(actor.uuid);
    if (!canRegenerate(actor)) continue;
    const damage = readDamage(actor.system);
    if (damage.bashing + damage.lethal < 1) continue;

    const stamina = getAttribute(actor, "stamina");
    // Shroud of Night and other Obtenebration smothering take dice off Stamina pools.
    const pen = staminaPenalty(actor, combatant.token);
    const dice = Math.max(0, stamina.value - (pen?.value ?? 0));
    const { roll, result } = await rollPool({ dice, difficulty: 8, kind: "standard" });
    let text;
    if (result.total > 0) {
      const healed = damage.lethal > 0 ? "lethal" : "bashing";
      await writeDamage(actor, { ...damage, [healed]: damage[healed] - 1 });
      text = t("WCA.Regen.Healed", { type: game.i18n.localize(CONFIG.worldofdarkness?.damageTypes?.[healed] ?? healed) });
    }
    else text = t("WCA.Regen.Failed");

    const faces = result.dice.map(d => d.value).join(", ");
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor, token: combatant.token }),
      content: `<div class="wca-card wca-regen"><div class="wca-section"><div class="wca-section-title"><span>${t("WCA.Regen.Title")}</span></div>`
        + `<div class="wca-pool">${t("WCA.Regen.Pool", { n: dice, faces: faces || "—", successes: result.total })}${pen ? ` (${pen.label} −${pen.value})` : ""}</div>`
        + `<div class="wca-note">${text}</div></div></div>`,
      rolls: roll ? [roll] : [],
      whisper: [...new Set([
        ...ChatMessage.getWhisperRecipients("GM").map(u => u.id),
        ...game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")).map(u => u.id)
      ])]
    });
  }
}

export function registerWerewolfHooks() {
  Hooks.on("updateCombat", (combat, changes) => {
    if (!("round" in changes) || !game.users.activeGM?.isSelf) return;
    if (combat.round < 2) return;
    if (game.settings.get(MODULE_ID, "werewolfRageGain")) rageEachRound(combat).catch(err => log.error("rage gain failed", err));
    if (game.settings.get(MODULE_ID, "werewolfRegen")) regenerateCombatants(combat).catch(err => log.error("regeneration failed", err));
  });
  // Clears the old "botch stops regeneration" flag left by versions before 0.8.1.
  Hooks.on("deleteCombat", combat => {
    if (!game.users.activeGM?.isSelf) return;
    for (const c of combat.combatants) {
      if (c.actor?.getFlag(MODULE_ID, "noRegen")) c.actor.unsetFlag(MODULE_ID, "noRegen").catch(() => {});
    }
  });
}
