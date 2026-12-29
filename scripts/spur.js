import { MODULE_ID } from "./config.js";
import { spurGift, isSpurred, SPUR_DIFFICULTY } from "./gifts.js";
import { asGM, hasRelay } from "./socket.js";
import { postNote, setIcon } from "./effects.js";
import { log } from "./logger.js";

/**
 * Spur Claws (Ahroun Gift): 1 Rage, and the next claw attack that hits leaves the claws in the victim, who has
 * +2 difficulty on every action until they take a full turn to pull them out.
 *
 * The attacker's flag "spurPrimed" means the Rage is paid and no claw attack has hit since.
 * The victim's flag "spurred" is the penalty (read by attackPool and defensePool).
 */
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;

const primed = actor => !!actor?.getFlag?.(MODULE_ID, "spurPrimed");

/** Checkbox on the attack dialog. Already ticked while an earlier use is still waiting for a hit. */
export function spurAttackFields(actor, weapon) {
  const gift = spurGift(actor, weapon);
  if (!gift) return [];
  const ready = primed(actor);
  const label = ready ? t("WCA.Spur.FieldPrimed", { name: gift.name })
    : t("WCA.Spur.Field", { name: gift.name, rage: num(actor.system.advantages?.rage?.temporary) });
  return [{ type: "checkbox", name: "spurClaws", label, value: ready }];
}

/** Pay the Rage once the attack is confirmed. Without Rage it's an ordinary claw attack. */
export async function paySpur(actor, weapon, fields, notes) {
  if (!fields?.spurClaws) return;
  const gift = spurGift(actor, weapon);
  if (!gift) return;
  if (primed(actor)) notes.push(t("WCA.Spur.StillPrimed", { name: gift.name }));
  else {
    const rage = num(actor.system.advantages?.rage?.temporary);
    if (rage < 1) {
      const warn = t("WCA.Spur.NoRage", { name: gift.name });
      ui.notifications.warn(warn);
      notes.push(warn);
      return;
    }
    await actor.update({ "system.advantages.rage.temporary": rage - 1 });
    await actor.setFlag(MODULE_ID, "spurPrimed", true);
    notes.push(t("WCA.Spur.Paid", { name: gift.name }));
  }
  weapon.spur = gift.name;
}

/** Write both actors. Runs on the GM's client when the user doesn't own them. */
export async function setSpur(attackerUuid, targetUuid, landed, already = false) {
  const attacker = fromUuidSync(attackerUuid);
  const target = fromUuidSync(targetUuid);
  if (landed) {
    if (target) {
      await target.setFlag(MODULE_ID, "spurred", true);
      await setIcon(target, "wca-spurred", true);
    }
    await attacker?.unsetFlag(MODULE_ID, "spurPrimed");
  }
  else {
    if (target && !already) await clearSpur(target);
    await attacker?.setFlag(MODULE_ID, "spurPrimed", true);
  }
  return true;
}

async function writeSpur(attackerUuid, targetUuid, landed, already) {
  const mine = [attackerUuid, targetUuid].every(u => fromUuidSync(u)?.isOwner !== false);
  if (game.user.isGM || mine) return setSpur(attackerUuid, targetUuid, landed, already);
  if (hasRelay()) return asGM("setSpur", attackerUuid, targetUuid, landed, already);
  return false;
}

/** The attack hit: the claws stay in the target. Once per card; `notes` gets the card line. */
export async function landSpur(state, target, notes) {
  if (!state.weapon?.spur || state.spurLanded || !target) return;
  const already = isSpurred(target);
  if (!await writeSpur(state.attacker.actorUuid, target.uuid, true, already)) {
    notes.push(t("WCA.Spur.NoGM", { n: SPUR_DIFFICULTY }));
    return;
  }
  state.spurLanded = { targetUuid: target.uuid, already };
  notes.push(t("WCA.Spur.Landed", { name: target.name, n: SPUR_DIFFICULTY }));
}

/** Attack or defense rerolled: the claws come back out, still paid for, until the new result is known. */
export async function takeBackSpur(state) {
  const landed = state.spurLanded;
  if (!landed) return;
  await writeSpur(state.attacker.actorUuid, landed.targetUuid, false, landed.already);
  state.spurLanded = null;
}

export async function clearSpur(actor) {
  if (isSpurred(actor)) await actor.unsetFlag(MODULE_ID, "spurred");
  await setIcon(actor, "wca-spurred", false);
}

/** Token HUD button on a victim: pull the claws out. */
export function addSpurHudButton(actor, token, column) {
  if (!isSpurred(actor)) return;
  const button = document.createElement("div");
  button.className = "control-icon wca-hud-spur active";
  button.title = t("WCA.Spur.Tooltip", { n: SPUR_DIFFICULTY });
  button.innerHTML = `<img src="modules/${MODULE_ID}/icons/spur-claws.svg" width="36" height="36" alt=""/>`;
  button.addEventListener("click", event => {
    event.preventDefault();
    clearSpur(actor)
      .then(() => postNote(actor, token.document, "wca-spur", t("WCA.Spur.PulledOut", { name: actor.name })))
      .then(() => canvas.hud?.token?.render())
      .catch(err => log.error("pulling out the claws failed", err));
  });
  column.append(button);
}
