import { MODULE_ID } from "./config.js";
import { celerity } from "./actor-data.js";
import { hasBlood } from "./blood.js";
import { asGM, hasRelay, setSocketHandlers } from "./socket.js";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => {
  const n = parseInt(v);
  return Number.isFinite(n) ? n : 0;
};

/*
 * V20 p. 150: at the start of a turn a vampire can spend 1 blood per extra action, up to her Celerity
 * (this may go past her Generation's per-turn limit). Dots used for actions don't add dice to Dexterity
 * that turn. Extra actions are physical and come after everyone's normal actions; among them, the higher
 * initiative goes first. The module adds each extra action to the combat tracker as its own turn at the
 * end of the order (first extra actions of everyone, then second ones, and so on) and removes them when
 * the round ends.
 */

const EXTRA = "celerityExtra";

/** Extra actions this actor took this round (0 outside combat). */
export function celerityActionsThisRound(actor) {
  const combat = game.combat;
  const f = actor?.getFlag?.(MODULE_ID, "celerity");
  if (!combat?.started || !f || f.combatId !== combat.id || f.round !== combat.round) return 0;
  return num(f.n);
}

function combatantOf(actor, token) {
  const combat = game.combat;
  if (!combat) return null;
  const tokenId = token?.id ?? token?.document?.id ?? actor.token?.id ?? null;
  return combat.combatants.find(c => !c.getFlag(MODULE_ID, EXTRA) && (tokenId ? c.tokenId === tokenId : c.actorId === actor.id)) ?? null;
}

/** GM side: add n extra turns for a combatant at the end of the order. */
async function gmAddTurns(combatId, combatantId, from, n) {
  const combat = game.combats.get(combatId);
  const base = combat?.combatants.get(combatantId);
  if (!base) return false;
  const init = Number(base.initiative ?? 0);
  const data = [];
  for (let k = from + 1; k <= from + n; k++) {
    data.push({
      tokenId: base.tokenId, sceneId: base.sceneId, actorId: base.actorId,
      name: t("WCA.Celerity.TurnName", { name: base.name, n: k }),
      img: base.img,
      hidden: base.hidden,
      // Below every normal turn; first extra actions before second ones; higher initiative first.
      initiative: init - 1000 * k,
      flags: { [MODULE_ID]: { [EXTRA]: { round: combat.round, of: combatantId, n: k } } }
    });
  }
  await combat.createEmbeddedDocuments("Combatant", data);
  return true;
}

/** GM side: drop extra turns from earlier rounds. */
async function gmClearTurns(combat) {
  const old = combat.combatants.filter(c => {
    const f = c.getFlag(MODULE_ID, EXTRA);
    return f && f.round !== combat.round;
  });
  if (old.length) await combat.deleteEmbeddedDocuments("Combatant", old.map(c => c.id));
}

setSocketHandlers({ celerityTurns: gmAddTurns });

/** Ask how many extra actions, pay the blood and add the turns. */
export async function celerityActions(actor, token = null) {
  const cel = celerity(actor);
  if (!actor?.isOwner || cel < 1) return null;
  const combat = game.combat;
  if (!combat?.started) return ui.notifications.warn(t("WCA.Celerity.NoCombat")), null;
  const base = combatantOf(actor, token);
  if (!base) return ui.notifications.warn(t("WCA.Celerity.NotInCombat", { name: actor.name })), null;
  const used = celerityActionsThisRound(actor);
  const room = cel - used;
  if (room < 1) return ui.notifications.warn(t("WCA.Celerity.AllUsed", { name: actor.name, n: cel })), null;
  const pool = num(actor.system.advantages?.bloodpool?.temporary);

  const options = Array.from({ length: room }, (_, i) => i + 1).map(n => `<option value="${n}">${n}</option>`).join("");
  const n = await new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    new Dialog({
      title: t("WCA.Celerity.Title", { name: actor.name }),
      content: `<form><div class="form-group"><label>${t("WCA.Celerity.How")}</label><select name="n">${options}</select></div>
        <p class="notes">${t("WCA.Celerity.Hint", { cel, used, pool })}</p></form>`,
      buttons: {
        ok: { icon: '<i class="fa-solid fa-bolt"></i>', label: t("WCA.Celerity.Take"), callback: html => finish(num((html[0] ?? html).querySelector("[name=n]").value)) },
        cancel: { label: t("WCA.Dialog.Cancel"), callback: () => finish(0) }
      },
      default: "ok",
      close: () => finish(0)
    }, { classes: ["dialog", "wca-dialog"] }).render(true);
  });
  if (!n) return null;
  if (pool < n) return ui.notifications.warn(t("WCA.Blood.NotEnough", { name: actor.name, n, pool })), null;

  // Celerity blood can go past the per-turn limit, so it isn't counted against it.
  await actor.update({ "system.advantages.bloodpool.temporary": pool - n });
  await actor.setFlag(MODULE_ID, "celerity", { combatId: combat.id, round: combat.round, n: used + n });
  if (game.user.isGM) await gmAddTurns(combat.id, base.id, used, n);
  else if (hasRelay()) await asGM("celerityTurns", combat.id, base.id, used, n);
  else ui.notifications.warn(t("WCA.Celerity.NoRelay"));

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token: token?.document ?? null }),
    content: `<div class="wca-card wca-celerity"><div class="wca-note">${t("WCA.Celerity.Done", { name: foundry.utils.escapeHTML(actor.name), n, total: used + n, dex: Math.max(0, cel - used - n), left: pool - n })}</div></div>`
  });
  return n;
}

export function addCelerityHudButton(actor, token, column) {
  if (!hasBlood(actor) || celerity(actor) < 1 || !game.combat?.started) return;
  const used = celerityActionsThisRound(actor);
  const b = document.createElement("div");
  b.className = `control-icon wca-hud-celerity${used ? " active" : ""}`;
  b.title = t("WCA.Celerity.Tooltip", { used, cel: celerity(actor) });
  b.innerHTML = '<i class="fa-solid fa-bolt"></i>';
  b.addEventListener("click", event => {
    event.preventDefault();
    celerityActions(actor, token).then(() => canvas.hud?.token?.render()).catch(err => console.error(`${MODULE_ID} | celerity failed`, err));
  });
  column.append(b);
}

export function registerCelerityHooks() {
  Hooks.on("updateCombat", (combat, change) => {
    if (!("round" in change) || game.users.activeGM?.id !== game.user.id) return;
    gmClearTurns(combat).catch(err => console.error(`${MODULE_ID} | celerity cleanup failed`, err));
  });
}
