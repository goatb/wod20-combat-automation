import { MODULE_ID } from "./config.js";

/**
 * Per-round action counts, kept in an actor flag and reset when the combat round changes.
 * Only tracked while a combat is running; outside combat there is no "round" to count in.
 */
export function currentRound() {
  const combat = game.combat;
  if (!combat?.started) return null;
  return { id: combat.id, round: combat.round };
}

/** This round's counts for an actor, or null outside combat. */
export function roundCounts(actor) {
  const now = currentRound();
  if (!now || !actor) return null;
  const f = actor.getFlag(MODULE_ID, "round");
  if (!f || f.id !== now.id || f.round !== now.round) return { ...now, attacks: 0, defenses: 0, rage: 0, blood: 0 };
  return { attacks: 0, defenses: 0, rage: 0, blood: 0, ...f };
}

export async function saveRoundCounts(actor, counts) {
  if (!counts || !actor) return;
  await actor.setFlag(MODULE_ID, "round", counts);
}
