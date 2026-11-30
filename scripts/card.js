import { MODULE_ID, FLAG_KEY, CARD_VERSION, TEMPLATES, HOUSE_RULES, WEAPON_TYPES } from "./config.js";
import { rollPool, showDice, clampDifficulty } from "./dice.js";
import { promptRoll, formatPool } from "./roll-dialog.js";
import {
  describeWeapon, attackPool, damagePool, sumParts, getAttribute,
  willpowerAvailable, spendWillpower, damageTypeLabel
} from "./actor-data.js";
import { isEnabled } from "./settings.js";
import { log } from "./logger.js";

const busy = new Set();
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

/* -------------------------------------------- */
/*  References to combatants                    */
/* -------------------------------------------- */

function tokenDocOf(token) {
  if (!token) return null;
  return token.document ?? token;
}

function combatantRef(actor, token) {
  const doc = tokenDocOf(token);
  return {
    actorUuid: actor.uuid,
    tokenUuid: doc?.uuid ?? null,
    name: doc?.name ?? actor.name,
    img: doc?.texture?.src ?? actor.img
  };
}

/** Resolve a stored combatant to its actor (the token's synthetic actor for unlinked tokens). */
export function refActor(ref) {
  if (!ref) return null;
  if (ref.tokenUuid) {
    const token = fromUuidSync(ref.tokenUuid);
    if (token?.actor) return token.actor;
  }
  return ref.actorUuid ? fromUuidSync(ref.actorUuid) : null;
}

export function getCardState(message) {
  return message?.getFlag(MODULE_ID, FLAG_KEY) ?? null;
}

function canAct(state, role) {
  if (game.user.isGM) return true;
  const ref = role === "target" ? state.target : state.attacker;
  return !!refActor(ref)?.isOwner;
}

/* -------------------------------------------- */
/*  Rendering                                   */
/* -------------------------------------------- */

function dieView(d) {
  const cls = [`wca-${d.status}`];
  let title = "";
  if (d.cancelled) {
    cls.push("wca-cancelled");
    title = d.status === "one" ? t("WCA.Card.DieCancels") : t("WCA.Card.DieCancelled");
  }
  return { value: d.value, cls: cls.join(" "), title };
}

function resultView(result, kind) {
  if (!result) return null;
  if (result.outcome === "botch") return { outcome: "botch", text: t("WCA.Card.Botch") };
  if (kind === "damage") return { outcome: "success", text: t("WCA.Card.Levels", { n: result.total }) };
  if (result.total > 0) return { outcome: "success", text: t("WCA.Card.Successes", { n: result.total }) };
  return { outcome: "failure", text: t("WCA.Card.Failure") };
}

function difficultyText(diff) {
  const extras = [];
  if (diff.mod) extras.push(`${diff.mod > 0 ? "+" : "−"}${Math.abs(diff.mod)} ${t("WCA.Card.Modifier")}`);
  if (diff.offhand) extras.push(`+1 ${t("WCA.Card.Offhand")}`);
  const breakdown = extras.length ? ` (${diff.base} ${extras.join(" ")})` : "";
  return `${t("WCA.Card.Difficulty")} ${diff.final}${breakdown}`;
}

function rollNotes(result) {
  const notes = [];
  if (result.willpower) notes.push(t("WCA.Card.WillpowerUsed"));
  if (result.autoSuccesses) notes.push(t("WCA.Card.AutoSuccesses", { n: result.autoSuccesses }));
  if (result.pool === 0) notes.push(t("WCA.Card.ZeroDice"));
  return notes;
}

function buildContext(state) {
  const sections = [];

  if (state.attack) {
    const a = state.attack;
    sections.push({
      id: "attack",
      title: t("WCA.Card.Attack"),
      pool: formatPool(a.parts, a.dice),
      difficulty: difficultyText(a.difficulty),
      dice: a.result.dice.map(dieView),
      result: resultView(a.result, "standard"),
      notes: rollNotes(a.result)
    });
  }

  if (state.damage) {
    const d = state.damage;
    const notes = [];
    if (d.minApplied) notes.push(t("WCA.Card.MinimumDamage", { n: HOUSE_RULES.minimumDamageOnHit }));
    if (d.poolRaised) notes.push(t("WCA.Card.MinimumPool", { n: HOUSE_RULES.minimumDamagePool }));
    if (d.weaponType && d.type !== d.weaponType) notes.push(t("WCA.Card.DamageTypeChanged", { from: damageTypeLabel(d.weaponType) }));
    sections.push({
      id: "damage",
      title: `${t("WCA.Card.Damage")} (${damageTypeLabel(d.type)})`,
      pool: formatPool(d.parts, d.dice),
      difficulty: difficultyText(d.difficulty),
      dice: d.result.dice.map(dieView),
      result: { outcome: "success", text: t("WCA.Card.Levels", { n: d.successes }) },
      notes
    });
  }

  const buttons = [];
  if (state.step === "damage") {
    buttons.push({ action: "roll-damage", role: "attacker", label: t("WCA.Card.RollDamage"), title: t("WCA.Card.ShiftHint"), icon: '<i class="fa-solid fa-burst"></i>' });
  }

  const notes = [...(state.notes ?? [])];
  if (state.step === "done" && state.outcome === "miss") notes.push(t("WCA.Card.Missed"));
  if (state.step === "done" && state.outcome === "botch") notes.push(t("WCA.Card.Botched"));

  return {
    step: state.step,
    attacker: state.attacker,
    target: state.target,
    weapon: state.weapon,
    sections,
    notes,
    buttons
  };
}

async function renderCard(state) {
  return renderTemplate(TEMPLATES.card, buildContext(state));
}

async function updateCard(message, state, roll = null) {
  if (!message.canUserModify(game.user, "update")) {
    // Phase 3 relays this through socketlib to the GM.
    ui.notifications.warn(t("WCA.Notify.CannotUpdateCard"));
    return false;
  }
  if (roll) await showDice(roll, message);
  const update = {
    content: await renderCard(state),
    [`flags.${MODULE_ID}.${FLAG_KEY}`]: state
  };
  if (roll) update.rolls = [...message.rolls.map(r => JSON.stringify(r)), JSON.stringify(roll)];
  await message.update(update);
  return true;
}

/* -------------------------------------------- */
/*  Step 1: attack                              */
/* -------------------------------------------- */

function weaponCode(actor, weapon) {
  const parts = [];
  if (weapon.damage.attribute) parts.push(getAttribute(actor, weapon.damage.attribute).label);
  if (weapon.damage.bonus || !parts.length) parts.push(String(weapon.damage.bonus));
  return `${parts.join(" + ")} ${damageTypeLabel(weapon.damage.type)}`;
}

/**
 * Start an attack and post its card.
 * @param {object} args
 * @param {Actor} args.actor     attacking actor (synthetic token actor for unlinked tokens)
 * @param {Item}  args.item      Melee Weapon or Ranged Weapon owned by the actor
 * @param {Token|TokenDocument} [args.token]   attacking token (defaults to the actor's active token)
 * @param {Array<Token|TokenDocument>} [args.targets] defaults to the user's current targets
 * @param {boolean} [args.skipDialog]
 */
export async function startAttack({ actor, item, token = null, targets = null, skipDialog = false } = {}) {
  if (!isEnabled()) return null;
  if (!actor) return ui.notifications.warn(t("WCA.Notify.NoActor")), null;
  if (!actor.isOwner) return ui.notifications.warn(t("WCA.Notify.NotOwner")), null;
  if (!item || !WEAPON_TYPES.includes(item.type)) return ui.notifications.warn(t("WCA.Notify.NoWeapon")), null;

  const weapon = describeWeapon(item);
  if (!weapon.attack.isrollable) return ui.notifications.warn(t("WCA.Notify.NoAttackRoll")), null;
  weapon.code = weaponCode(actor, weapon);

  token = token ?? actor.token ?? actor.getActiveTokens()[0] ?? null;

  const targetList = [...(targets ?? game.user.targets)].map(tokenDocOf).filter(Boolean);
  if (targetList.length > 1) ui.notifications.warn(t("WCA.Notify.MultipleTargets"));
  const targetDoc = targetList[0] ?? null;
  if (!targetDoc) ui.notifications.info(t("WCA.Notify.NoTarget"));
  if (targetDoc && !targetDoc.actor) return ui.notifications.warn(t("WCA.Notify.TargetNoActor")), null;

  const pool = attackPool(actor, weapon);
  const baseDice = sumParts(pool.parts);
  const dialogNotes = [];
  if (weapon.difficultyVaries) dialogNotes.push(t("WCA.Dialog.DifficultyVaries"));

  const opts = await promptRoll({
    title: t("WCA.Dialog.AttackTitle", { weapon: weapon.name }),
    parts: pool.parts,
    baseDice,
    difficulty: clampDifficulty(pool.baseDifficulty),
    showOffhand: true,
    allowWillpower: true,
    willpowerAvailable: willpowerAvailable(actor),
    notes: dialogNotes,
    skip: skipDialog
  });
  if (!opts) return null;

  const parts = [...pool.parts];
  if (opts.diceMod) parts.push({ label: t("WCA.Card.Modifier"), value: opts.diceMod });
  const dice = Math.max(0, sumParts(parts));

  const difficulty = {
    base: opts.difficulty,
    mod: opts.diffMod,
    offhand: opts.offhand,
    final: clampDifficulty(opts.difficulty + opts.diffMod + (opts.offhand ? 1 : 0))
  };

  let willpower = false;
  if (opts.willpower) {
    willpower = await spendWillpower(actor);
    if (!willpower) ui.notifications.warn(t("WCA.Notify.NoWillpower"));
  }

  const { roll, result } = await rollPool({
    dice, difficulty: difficulty.final, kind: "standard", willpower, autoSuccesses: pool.autoSuccesses
  });

  const outcome = result.outcome === "botch" ? "botch" : (result.total > 0 ? "hit" : "miss");
  const notes = [];
  if (weapon.damage.typeMissing) notes.push(t("WCA.Card.DamageTypeMissing"));
  if (outcome === "hit" && !weapon.damage.isrollable) notes.push(t("WCA.Card.NoDamageRoll"));

  const state = {
    version: CARD_VERSION,
    step: (outcome === "hit" && weapon.damage.isrollable) ? "damage" : "done",
    outcome,
    attacker: combatantRef(actor, token),
    target: targetDoc ? combatantRef(targetDoc.actor, targetDoc) : null,
    weapon,
    attack: { parts, dice, difficulty, result },
    damage: null,
    notes
  };

  log.debug("attack", state);

  const chatData = {
    content: await renderCard(state),
    speaker: ChatMessage.getSpeaker({ actor, token: tokenDocOf(token) }),
    rolls: roll ? [roll] : [],
    flags: { [MODULE_ID]: { [FLAG_KEY]: state } }
  };
  if (roll && !game.dice3d) chatData.sound = CONFIG.sounds.dice;
  ChatMessage.applyRollMode(chatData, game.settings.get("core", "rollMode"));
  return ChatMessage.create(chatData);
}

/* -------------------------------------------- */
/*  Step 2 (Phase 1): damage                    */
/* -------------------------------------------- */

async function rollDamage(message, { skipDialog = false } = {}) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (state?.step !== "damage") return;

  const actor = refActor(state.attacker);
  if (!actor) return ui.notifications.warn(t("WCA.Notify.AttackerMissing"));

  // Phase 1: no defense step yet, so net successes are the attack successes.
  const net = state.attack.result.total;
  const pool = damagePool(actor, state.weapon, net);
  const baseDice = sumParts(pool.parts);

  const opts = await promptRoll({
    title: t("WCA.Dialog.DamageTitle", { weapon: state.weapon.name }),
    parts: pool.parts,
    baseDice,
    difficulty: 6,
    showDifficulty: true,
    damageType: state.weapon.damage.type,
    skip: skipDialog
  });
  if (!opts) return;

  const parts = [...pool.parts];
  if (opts.diceMod) parts.push({ label: t("WCA.Card.Modifier"), value: opts.diceMod });
  const rawDice = sumParts(parts);
  const dice = Math.max(HOUSE_RULES.minimumDamagePool, rawDice);
  const difficulty = { base: opts.difficulty, mod: opts.diffMod, offhand: false, final: clampDifficulty(opts.difficulty + opts.diffMod) };

  const { roll, result } = await rollPool({ dice, difficulty: difficulty.final, kind: "damage" });

  let successes = result.total;
  let minApplied = false;
  if (successes < HOUSE_RULES.minimumDamageOnHit) {
    successes = HOUSE_RULES.minimumDamageOnHit;
    minApplied = true;
  }

  state.damage = {
    parts, dice, difficulty,
    type: opts.damageType || state.weapon.damage.type,
    weaponType: state.weapon.damage.type,
    result, successes, minApplied, poolRaised: dice > rawDice
  };
  state.step = "done";

  await updateCard(message, state, roll);
}

/* -------------------------------------------- */
/*  Chat hooks                                  */
/* -------------------------------------------- */

const ACTIONS = {
  "roll-damage": rollDamage
};

export function onRenderChatMessage(message, html) {
  const state = getCardState(message);
  if (!state) return;

  html.find("[data-wca-action]").each((_, el) => {
    if (!canAct(state, el.dataset.wcaRole)) el.remove();
  });

  html.find("[data-wca-action]").on("click", async event => {
    event.preventDefault();
    const button = event.currentTarget;
    const handler = ACTIONS[button.dataset.wcaAction];
    const current = game.messages.get(message.id);
    if (!handler || !current || busy.has(current.id)) return;

    busy.add(current.id);
    button.disabled = true;
    try {
      // shift-click skips the pre-roll dialog
      await handler(current, { skipDialog: event.shiftKey });
    }
    catch (err) {
      log.error(err);
      ui.notifications.error(t("WCA.Notify.ActionFailed"));
    }
    finally {
      busy.delete(current.id);
      button.disabled = false;
    }
  });
}
