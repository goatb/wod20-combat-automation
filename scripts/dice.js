import { HOUSE_RULES } from "./config.js";

/** Difficulty bounds: the system's lowest-difficulty setting up to 10. */
export function clampDifficulty(difficulty) {
  const lowest = Number(CONFIG.worldofdarkness?.lowestDifficulty) || 2;
  const value = Math.round(Number(difficulty));
  if (!Number.isFinite(value)) return 6;
  return Math.min(HOUSE_RULES.maxDifficulty, Math.max(lowest, value));
}

/**
 * Pure evaluation of a set of d10 faces under the house rules.
 * @param {number[]} faces
 * @param {number} difficulty
 * @param {"standard"|"damage"} kind
 * @param {{willpower?: boolean, autoSuccesses?: number}} extra
 */
export function evaluateFaces(faces, difficulty, kind = "standard", { willpower = false, autoSuccesses = 0 } = {}) {
  const rules = HOUSE_RULES[kind] ?? HOUSE_RULES.standard;

  const dice = faces.map(value => ({
    value,
    // "ten" marks a 10 that is worth extra successes; on damage rolls a 10 is an ordinary success.
    status: value === 1 ? "one" : value >= difficulty ? ((value === 10 && rules.tenSuccesses > 1) ? "ten" : "success") : "fail",
    cancelled: false
  }));

  const tens = dice.filter(d => d.status === "ten");
  const plain = dice.filter(d => d.status === "success");
  const ones = dice.filter(d => d.status === "one");

  if (rules.onesCancel) {
    const tenPool = [...tens];
    const plainPool = [...plain];
    for (const one of ones) {
      const victim = rules.onesCancelTensFirst
        ? (tenPool.pop() ?? plainPool.pop())
        : (plainPool.pop() ?? tenPool.pop());
      if (!victim) break;
      victim.cancelled = true;
      one.cancelled = true;
    }
  }

  const rolledSuccesses = dice.reduce((sum, d) => {
    if (d.cancelled) return sum;
    if (d.status === "ten") return sum + rules.tenSuccesses;
    if (d.status === "success") return sum + 1;
    return sum;
  }, 0);

  const bonus = Math.max(0, Number(autoSuccesses) || 0) + (willpower ? 1 : 0);
  const total = rolledSuccesses + bonus;

  // Botch: nothing left after cancelling and at least one 1 that didn't cancel anything
  // (covers "no successes rolled + a 1" and "more 1s than successes"). Willpower or automatic successes prevent it.
  const leftoverOnes = ones.filter(d => !d.cancelled).length;
  let outcome = total > 0 ? "success" : "failure";
  if (rules.canBotch && total === 0 && leftoverOnes > 0) outcome = "botch";

  return {
    kind,
    difficulty,
    dice,
    rolledSuccesses,
    autoSuccesses: Math.max(0, Number(autoSuccesses) || 0),
    willpower,
    total,
    outcome
  };
}

/**
 * Roll a pool of d10s with a Foundry Roll (so Dice So Nice and roll modes work) and evaluate it.
 * Returns { roll, result } — roll is null when the pool is 0 dice.
 */
export async function rollPool({ dice, difficulty, kind = "standard", willpower = false, autoSuccesses = 0 }) {
  const count = Math.max(0, Math.floor(Number(dice) || 0));
  const diff = clampDifficulty(difficulty);
  let roll = null;
  let faces = [];

  if (count > 0) {
    roll = await new Roll(`${count}d10`).evaluate();
    faces = roll.dice[0].results.map(r => r.result);
  }

  const result = evaluateFaces(faces, diff, kind, { willpower, autoSuccesses });
  result.pool = count;
  return { roll, result };
}

/** Show a roll with Dice So Nice for a card that already exists (DSN only animates new messages on its own). */
export async function showDice(roll, message) {
  if (!roll || !game.dice3d) return;
  const whisper = message?.whisper?.length ? message.whisper : null;
  const blind = !!message?.blind;
  try {
    await game.dice3d.showForRoll(roll, game.user, true, whisper, blind, message?.id);
  }
  catch (err) {
    console.warn("wod20-combat-automation | Dice So Nice failed", err);
  }
}
