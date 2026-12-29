import {
  MODULE_ID, FLAG_KEY, CARD_VERSION, TEMPLATES, HOUSE_RULES, WEAPON_TYPES,
  DAMAGE_TYPES, HUMAN_TYPES, HALVES_BASHING, SHIFTER_TYPES, FIRE_MODES, RANGE_MODS, COVER_MODS, escapeHTML, successText
} from "./config.js";
import { rollPool, showDice, clampDifficulty } from "./dice.js";
import { promptRoll, formatPool } from "./roll-dialog.js";
import {
  describeWeapon, attackPool, damagePool, sumParts, damageAttribute,
  willpowerAvailable, spendWillpower, damageTypeLabel,
  defensePool, soakPlan, soakDifficulty, fortitude, equippedArmor, naturalWeaponRule, ammoInfo, fireModes
} from "./actor-data.js";
import { applyDisciplineMods, disciplineAttackFields, payDisciplineAttack, payBaal } from "./disciplines-combat.js";
import { isEnabled } from "./settings.js";
import { charmAutomation, spendCharmEssence } from "./charms.js";
import { asGM, hasRelay, setSocketHandlers } from "./socket.js";
import { readDamage, maxHealth, addWounds, writeDamage, deriveHealth, sameDamage, WOUND_TYPES, markDead, markStunned, usesEssence, readEssence, writeEssence } from "./health.js";
import { roundCounts, saveRoundCounts } from "./rounds.js";
import { spendRageForExtraAttack, rageOnHurt } from "./werewolf.js";
import { spendBlood } from "./blood.js";
import { spurAttackFields, paySpur, landSpur, takeBackSpur, setSpur } from "./spur.js";
import { attackAreaMods, defenseAreaMods, staminaPenalty, tenebrousImmune, powerActive, powerName } from "./obtenebration.js";
import { log } from "./logger.js";

const busy = new Set();
const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const setting = key => game.settings.get(MODULE_ID, key);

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
  // For an unlinked token (generic enemy) actorUuid is the token's own synthetic actor
  // (Scene.….Token.….Actor.…), so a deleted token resolves to null, never to the shared base actor.
  return ref.actorUuid ? fromUuidSync(ref.actorUuid) : null;
}

export function getCardState(message) {
  return message?.getFlag(MODULE_ID, FLAG_KEY) ?? null;
}

/**
 * Who may press a button.
 * - attacker: GM or an owner of the attacking actor
 * - defender: GM or an owner of the target; anyone when the card has no target (they act with their selected token)
 * - either:   attacker or defender
 * - gm:       GM only
 */
function canAct(state, role) {
  if (game.user.isGM) return true;
  const ownsAttacker = !!refActor(state.attacker)?.isOwner;
  const ownsDefender = state.target ? !!refActor(state.target)?.isOwner : true;
  if (role === "attacker") return ownsAttacker;
  if (role === "defender") return ownsDefender;
  if (role === "either") return ownsAttacker || ownsDefender;
  return false;
}

/**
 * The defending actor. Uses the card's target, or else the user's selected (controlled) token,
 * which then becomes the card's target. Returns null (after a notice) if there's no usable defender.
 */
function resolveDefender(state) {
  if (state.target) {
    const actor = refActor(state.target);
    if (!actor) return ui.notifications.warn(t("WCA.Notify.TargetMissing")), null;
    if (!game.user.isGM && !actor.isOwner) return ui.notifications.warn(t("WCA.Notify.NotOwner")), null;
    return actor;
  }
  const token = canvas.tokens?.controlled?.[0];
  if (!token?.actor) return ui.notifications.warn(t("WCA.Notify.SelectDefender")), null;
  // Defending with the attacker's own token is allowed (misclicks happen); the card just says so.
  if (token.document.uuid === state.attacker.tokenUuid) ui.notifications.info(t("WCA.Notify.DefenderIsAttacker"));
  if (!game.user.isGM && !token.actor.isOwner) return ui.notifications.warn(t("WCA.Notify.NotOwner")), null;
  state.target = combatantRef(token.actor, token);
  return token.actor;
}

/** The damage type on the card now: the hand-picked one, else the weapon's. */
function currentType(state) {
  return state.damageType ?? state.weapon.damage.type;
}

/** "Razor Claws: difficulty −1": changes already counted in a pool's difficulty, for the dialog and the card. */
function diffModNotes(pool) {
  return (pool.diffMods ?? []).map(m => t("WCA.Card.DiffMod", { label: m.label, value: m.value > 0 ? `+${m.value}` : `−${-m.value}` }));
}

/** Damage type dropdown for a roll dialog. */
function damageTypeField(state) {
  return {
    type: "select",
    name: "damageType",
    label: t("WCA.Card.DamageType"),
    value: currentType(state),
    options: DAMAGE_TYPES.map(value => ({ value, label: damageTypeLabel(value) }))
  };
}

function setType(state, value) {
  if (!DAMAGE_TYPES.includes(value)) return;
  state.damageType = value === state.weapon.damage.type ? null : value;
}

/**
 * Silver against a werewolf: the damage becomes aggravated (W20 p. 256).
 * Returns true when the rule applies, so the soak can skip Stamina.
 */
function applySilver(state, actor) {
  if (!state.weapon.silver || actor?.type !== "Werewolf") return false;
  if (currentType(state) !== "aggravated") {
    setType(state, "aggravated");
    state.notes = [...(state.notes ?? []), t("WCA.Card.SilverAgg")];
  }
  return true;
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

function resultView(result) {
  if (!result) return null;
  if (result.outcome === "botch") return { outcome: "botch", text: t("WCA.Card.Botch") };
  if (result.total > 0) return { outcome: "success", text: t("WCA.Card.Successes", { n: result.total }) };
  return { outcome: "failure", text: t("WCA.Card.Failure") };
}

function difficultyText(diff) {
  const extras = [];
  if (diff.mod) extras.push(`${diff.mod > 0 ? "+" : "−"}${Math.abs(diff.mod)} ${t("WCA.Card.Modifier")}`);
  if (diff.offhand) extras.push(`+1 ${t("WCA.Card.Offhand")}`);
  if (diff.fire) extras.push(`+${diff.fire} ${t(`WCA.Fire.${diff.fireMode}`)}`);
  if (diff.range) extras.push(`${diff.range > 0 ? "+" : "−"}${Math.abs(diff.range)} ${t(`WCA.Range.${diff.rangeKey}`)}`);
  if (diff.cover) extras.push(`+${diff.cover} ${t(`WCA.Cover.${diff.coverKey}`)}`);
  for (const m of diff.areaMods ?? []) extras.push(`${m.value > 0 ? "+" : "−"}${Math.abs(m.value)} ${m.label}`);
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

function rollSection(id, title, roll, extraNotes = [], result = undefined) {
  return {
    id,
    title,
    pool: formatPool(roll.parts, roll.dice),
    difficulty: difficultyText(roll.difficulty),
    dice: roll.result.dice.map(dieView),
    result: result === undefined ? resultView(roll.result) : result,
    notes: [...rollNotes(roll.result), ...extraNotes]
  };
}

function buildContext(state) {
  const sections = [];

  if (state.attack) {
    const notes = [];
    if (state.attack.piercing) notes.push(t("WCA.Card.PiercingNote", { n: state.attack.piercing }));
    if (state.attack.ammo) notes.push(t("WCA.Card.Ammo", state.attack.ammo));
    if (state.attack.spray) notes.push(t("WCA.Card.SprayShare", state.attack.spray));
    sections.push(rollSection("attack", t("WCA.Card.Attack"), state.attack, notes));
  }

  if (state.defense) {
    const d = state.defense;
    const notes = [];
    if (d.result?.outcome === "botch") notes.push(t("WCA.Card.DefenseBotch"));
    notes.push(d.net > 0 ? t("WCA.Card.NetSuccesses", { n: d.net }) : t("WCA.Card.Defended"));
    if (d.kind === "none") {
      sections.push({ id: "defense", title: t("WCA.Defense.none"), pool: "", dice: [], notes });
    }
    else {
      sections.push(rollSection("defense", `${t("WCA.Card.Defense")}: ${t(`WCA.Defense.${d.kind}`)}`, d, notes));
    }
  }

  if (state.damage) {
    const d = state.damage;
    const notes = [];
    if (d.minApplied) notes.push(t("WCA.Card.MinimumDamage", { n: HOUSE_RULES.minimumDamageOnHit }));
    if (d.poolRaised) notes.push(t("WCA.Card.MinimumPool", { n: HOUSE_RULES.minimumDamagePool }));
    notes.push(...(d.notes ?? []));
    const levels = { outcome: "success", text: t("WCA.Card.Levels", { n: d.successes }) };
    if (d.auto) sections.push({ id: "damage", title: t("WCA.Card.Damage"), pool: t("WCA.Burn.Auto", { n: d.successes }), dice: [], result: levels, notes });
    else sections.push(rollSection("damage", t("WCA.Card.Damage"), d, notes, levels));
  }

  if (state.soak) {
    const s = state.soak;
    const notes = [...s.notes];
    if (s.skipped) {
      sections.push({ id: "soak", title: t("WCA.Card.Soak"), pool: t("WCA.Card.SoakSkipped"), dice: [], notes });
    }
    else {
      sections.push(rollSection("soak", `${t("WCA.Card.Soak")} (${damageTypeLabel(s.type)})`, s, notes));
    }
  }

  if (state.wounds) {
    const w = state.wounds;
    const notes = [...w.notes];
    sections.push({
      id: "wounds",
      title: t("WCA.Card.Wounds"),
      pool: "",
      dice: [],
      result: { outcome: w.levels > 0 ? "botch" : "success", text: w.levels > 0 ? `${w.levels} ${damageTypeLabel(w.type)}` : t("WCA.Card.NoWounds") },
      notes
    });
  }

  if (state.applied?.essence) {
    const { from, to } = state.applied.essence;
    sections.push({
      id: "applied",
      title: t("WCA.Card.Applied", { name: state.target?.name ?? "" }),
      pool: t("WCA.Card.Essence", { from, to }),
      dice: [],
      result: { outcome: "botch", text: t("WCA.Card.EssenceLeft", { n: to }) },
      notes: to > 0 ? [] : [t(from > 0 ? "WCA.Card.Discorporated" : "WCA.Card.NoEssence")]
    });
  }
  else if (state.applied) {
    const ap = state.applied;
    const short = { bashing: "B", lethal: "L", aggravated: "A" };
    const notes = [];
    if (ap.upgraded) notes.push(t("WCA.Card.Upgraded", { n: ap.upgraded }));
    if (ap.lost) notes.push(t("WCA.Card.TrackFull", { n: ap.lost }));
    if (ap.stunned) notes.push(t("WCA.Card.Stunned"));
    if (ap.killed) notes.push(t("WCA.Card.Killed"));
    else if (ap.torpor) notes.push(t("WCA.Card.Torpor"));
    else if (ap.full) notes.push(t("WCA.Card.Incapacitated"));
    sections.push({
      id: "applied",
      title: t("WCA.Card.Applied", { name: state.target?.name ?? "" }),
      pool: WOUND_TYPES.map(k => `${short[k]} ${ap.before[k]} → ${ap.after[k]}`).join(" · "),
      dice: [],
      result: { outcome: "botch", text: ap.levelAfter ? `${game.i18n.localize(ap.levelAfter)}${ap.penaltyAfter > -99 ? ` (${ap.penaltyAfter})` : ""}` : t("WCA.Card.Healthy") },
      notes
    });
  }

  const buttons = [];
  const button = (action, role, label, icon, title = t("WCA.Card.ShiftHint"), arg = "") =>
    buttons.push({ action, role, label, title, arg, icon: `<i class="fa-solid ${icon}"></i>` });

  for (const a of state.armorBreak ?? []) {
    if (!a.done && ["apply", "applied", "done"].includes(state.step))
      button("destroy-armor", "defender", t("WCA.Card.DestroyArmor", { name: a.name }), "fa-shield-virus", t("WCA.Card.DestroyArmorHint"), a.id);
  }

  if (state.step === "defense") {
    button("defend-dodge", "defender", t("WCA.Defense.dodge"), "fa-person-running");
    if (!["ranged", "area"].includes(state.weapon.kind)) {
      button("defend-blockBrawl", "defender", t("WCA.Defense.blockBrawl"), "fa-hand-fist");
      button("defend-blockMelee", "defender", t("WCA.Defense.blockMelee"), "fa-shield-halved");
    }
    if (state.area) button("area-soak", "defender", t("WCA.Area.Soak"), "fa-shield-heart", t("WCA.Area.SoakHint"));
    else button("defend-none", "either", t("WCA.Defense.none"), "fa-forward", t("WCA.Card.NoDefenseHint"));
  }
  if (state.step === "damage") button("roll-damage", "attacker", t("WCA.Card.RollDamage"), "fa-burst");
  if (state.step === "apply") button("apply-damage", "defender", t("WCA.Card.ApplyDamage"), "fa-heart-crack", t("WCA.Card.ApplyHint"));
  if (state.step === "applied") button("undo-damage", "gm", t("WCA.Card.Undo"), "fa-rotate-left", t("WCA.Card.UndoHint"));
  if (state.step === "soak") {
    button("roll-soak", "defender", t("WCA.Card.RollSoak"), "fa-shield-heart");
    button("skip-soak", "gm", t("WCA.Card.SkipSoak"), "fa-forward", t("WCA.Card.SkipSoakHint"));
  }

  // Hand-picked damage type, while it can still matter.
  const damageTypes = (state.outcome === "hit" && ["defense", "damage", "soak"].includes(state.step))
    ? DAMAGE_TYPES.map(value => ({ value, label: damageTypeLabel(value), selected: value === currentType(state) }))
    : null;

  const notes = [...(state.notes ?? [])];
  if (state.damageType && state.damageType !== state.weapon.damage.type) {
    notes.push(t("WCA.Card.DamageTypeChanged", { from: damageTypeLabel(state.weapon.damage.type) }));
  }
  if (state.step === "defense" && !state.target) notes.push(t("WCA.Card.NoTargetHint"));
  if (state.step === "done" && state.outcome === "miss") notes.push(t("WCA.Card.Missed"));
  if (state.step === "done" && state.outcome === "botch") notes.push(t("WCA.Card.Botched"));
  if (state.rerolls?.length) notes.push(t("WCA.Card.Rerolled", { steps: state.rerolls.map(k => t(`WCA.Card.Step.${k}`)).join(", ") }));
  if (state.undone) notes.push(t("WCA.Card.Undone", { how: t(state.undone === "exact" ? "WCA.Card.UndoExact" : "WCA.Card.UndoDelta") }));

  return {
    step: state.step,
    attacker: state.attacker,
    target: state.target,
    weapon: { ...state.weapon, code: `${state.weapon.code}` },
    typeLabel: damageTypeLabel(currentType(state)),
    damageTypes,
    sections,
    notes,
    buttons
  };
}

async function renderCard(state) {
  return renderTemplate(TEMPLATES.card, buildContext(state));
}

/** Write a card update on this client (GM or the card's author). */
async function writeCard(message, state, rollData = null) {
  const update = {
    content: await renderCard(state),
    [`flags.${MODULE_ID}.${FLAG_KEY}`]: state
  };
  if (rollData) update.rolls = [...message.rolls.map(r => JSON.stringify(r)), JSON.stringify(rollData)];
  await message.update(update);
  return true;
}

/** Update a card, relaying through the GM when this user can't modify the message. */
async function updateCard(message, state, roll = null) {
  if (roll) await showDice(roll, message);
  const rollData = roll ? roll.toJSON() : null;
  if (message.canUserModify(game.user, "update")) return writeCard(message, state, rollData);
  if (!hasRelay()) {
    ui.notifications.warn(t("WCA.Notify.NoGM"));
    return false;
  }
  return asGM("updateCard", message.id, state, rollData);
}

/** GM side of the relay. */
async function gmUpdateCard(messageId, state, rollData) {
  const message = game.messages.get(messageId);
  if (!message || !getCardState(message)) return false;
  return writeCard(message, state, rollData);
}

/* -------------------------------------------- */
/*  Step 1: attack                              */
/* -------------------------------------------- */

/** "Long range (+2)" style option label; no number for a zero change. */
function modLabel(label, value) {
  return value ? `${label} (${value > 0 ? "+" : "−"}${Math.abs(value)})` : label;
}

function weaponCode(actor, weapon) {
  const parts = [];
  if (weapon.damage.attribute) parts.push(damageAttribute(actor, weapon).label);
  if (weapon.damage.bonus || !parts.length) parts.push(String(weapon.damage.bonus));
  return parts.join(" + ");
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

  const notes = [];
  if (weapon.silver) notes.push(t("WCA.Card.Silver"));
  const natural = naturalWeaponRule(actor, item);
  if (natural.hidden) return ui.notifications.warn(t("WCA.Notify.NaturalHomid", { weapon: item.name })), null;
  if (natural.lethal) {
    weapon.damage.type = "lethal";
    notes.push(t("WCA.Card.NaturalLethal"));
  }
  // V20 combat disciplines: Baal's Caress, Horrid Form, Skin of the Adder, discipline weapons (nothing spent yet).
  applyDisciplineMods(actor, item, weapon, notes);
  weapon.code = weaponCode(actor, weapon);

  token = token ?? actor.token ?? actor.getActiveTokens()[0] ?? null;

  const targetList = [...(targets ?? game.user.targets)].map(tokenDocOf).filter(Boolean);
  if (targetList.some(d => !d.actor)) return ui.notifications.warn(t("WCA.Notify.TargetNoActor")), null;

  const ammo = ammoInfo(item);
  if (ammo.tracked && ammo.value <= 0) return ui.notifications.warn(t("WCA.Notify.OutOfAmmo", { weapon: item.name })), null;
  const modes = fireModes(item, FIRE_MODES);

  const pool = attackPool(actor, weapon);
  const baseDice = sumParts(pool.parts);
  const dialogNotes = diffModNotes(pool);
  notes.push(...dialogNotes);
  // Smoke, Shroud of Night, Shadow Play (against the first target).
  const area = attackAreaMods(actor, tokenDocOf(token), targetList[0]?.actor ?? null, targetList[0] ?? null, weapon);
  const areaDiff = area.mods.reduce((s, m) => s + m.value, 0);
  for (const m of area.mods) dialogNotes.push(t("WCA.Dialog.AreaMod", { label: m.label, value: m.value }));
  for (const n of area.notes) {
    notes.push(n);
    ui.notifications.warn(n);
  }
  if (weapon.difficultyVaries) dialogNotes.push(t("WCA.Dialog.DifficultyVaries"));
  if (ammo.tracked) dialogNotes.push(t("WCA.Dialog.AmmoLoaded", { value: ammo.value, max: ammo.max }));

  const fields = [...disciplineAttackFields(actor, weapon), ...spurAttackFields(actor, weapon)];
  if (modes.length > 1) {
    fields.push({
      type: "select", name: "fireMode", label: t("WCA.Dialog.FireMode"), value: "single",
      options: modes.map(k => {
        const m = FIRE_MODES[k];
        const rounds = m.rounds === "magazine" ? t("WCA.Fire.Magazine") : t("WCA.Fire.Rounds", { n: m.rounds });
        const label = k === "single" ? t("WCA.Fire.single") : t("WCA.Fire.Option", { mode: t(`WCA.Fire.${k}`), dice: m.dice, diff: m.diff, rounds });
        return { value: k, label };
      })
    });
  }

  if (weapon.kind === "ranged") {
    fields.push({
      type: "select", name: "range", label: t("WCA.Dialog.Range"), value: "normal",
      options: Object.entries(RANGE_MODS).map(([k, v]) => ({ value: k, label: modLabel(t(`WCA.Range.${k}`), v) }))
    });
    fields.push({
      type: "select", name: "cover", label: t("WCA.Dialog.Cover"), value: "none",
      options: Object.entries(COVER_MODS).map(([k, v]) => ({ value: k, label: modLabel(t(`WCA.Cover.${k}`), v) }))
    });
  }

  const opts = await promptRoll({
    title: t("WCA.Dialog.AttackTitle", { weapon: weapon.name }),
    parts: pool.parts,
    baseDice,
    difficulty: clampDifficulty(pool.baseDifficulty),
    showOffhand: true,
    allowWillpower: true,
    willpowerAvailable: willpowerAvailable(actor),
    notes: dialogNotes,
    fields,
    skip: skipDialog
  });
  if (!opts) return null;

  // Feral Claws' blood, Taste of Death's spit: paid only once the attack is confirmed.
  if (!await payDisciplineAttack(actor, weapon, opts.fields, notes, { token })) return null;
  weapon.code = weaponCode(actor, weapon);

  const fireMode = modes.includes(opts.fields.fireMode) ? opts.fields.fireMode : "single";
  const fire = FIRE_MODES[fireMode];

  // Ammunition: burst needs 3 rounds, full auto and spray 10.
  let rounds = 0;
  if (ammo.tracked) {
    rounds = fire.rounds === "magazine" ? ammo.value : fire.rounds;
    if (ammo.value < rounds) return ui.notifications.warn(t("WCA.Notify.NotEnoughAmmo", { weapon: item.name, n: rounds, value: ammo.value })), null;
  }

  // Spur Claws: 1 Rage, or nothing if an earlier use hasn't hit yet.
  await paySpur(actor, weapon, opts.fields, notes);

  const parts = [...pool.parts];
  if (fire.dice) parts.push({ label: t(`WCA.Fire.${fireMode}`), value: fire.dice });
  if (opts.diceMod) parts.push({ label: t("WCA.Card.Modifier"), value: opts.diceMod });
  const dice = Math.max(0, sumParts(parts));

  const rangeKey = opts.fields.range in RANGE_MODS ? opts.fields.range : "normal";
  const coverKey = opts.fields.cover in COVER_MODS ? opts.fields.cover : "none";
  const difficulty = {
    base: opts.difficulty,
    mod: opts.diffMod,
    offhand: opts.offhand,
    fire: fire.diff,
    fireMode,
    range: RANGE_MODS[rangeKey],
    rangeKey,
    cover: COVER_MODS[coverKey],
    coverKey,
    areaMods: area.mods,
    final: clampDifficulty(opts.difficulty + opts.diffMod + (opts.offhand ? 1 : 0) + fire.diff + RANGE_MODS[rangeKey] + COVER_MODS[coverKey] + areaDiff)
  };

  let willpower = false;
  if (opts.willpower) {
    willpower = await spendWillpower(actor);
    if (!willpower) ui.notifications.warn(t("WCA.Notify.NoWillpower"));
  }

  // Werewolves pay 1 Rage for each attack after the first in a combat round.
  const counts = roundCounts(actor);
  const rage = await spendRageForExtraAttack(actor, counts);
  if (rage.warn) ui.notifications.warn(rage.warn);
  if (rage.note) notes.push(rage.note);
  if (counts) {
    counts.attacks += 1;
    await saveRoundCounts(actor, counts);
  }
  // Remembered for the token HUD's attack button.
  actor.setFlag(MODULE_ID, "lastWeapon", item.id).catch(() => {});

  const { roll, result } = await rollPool({
    dice, difficulty: difficulty.final, kind: "standard", willpower, autoSuccesses: pool.autoSuccesses
  });

  let ammoNote = null;
  if (ammo.tracked && rounds > 0) {
    await item.update({ "system.clip.value": ammo.value - rounds });
    ammoNote = { from: ammo.value, to: ammo.value - rounds, n: rounds };
  }

  if (weapon.damage.typeMissing) notes.push(t("WCA.Card.DamageTypeMissing"));
  // Black Metamorphosis: a body-to-body hit smothers the target's Stamina and soak (2 dice) for that attack.
  const metamorphosis = weapon.kind === "brawl" && powerActive(actor, "metamorphosis") ? powerName(actor, "metamorphosis") : null;
  const attackBase = { parts, dice, difficulty, piercing: Math.max(0, weapon.piercing), ammo: ammoNote, fireMode, metamorphosis };

  const makeState = (targetDoc, res, extraNotes = [], spray = null) => {
    const outcome = res.outcome === "botch" ? "botch" : (res.total > 0 ? "hit" : "miss");
    const cardNotes = [...notes, ...extraNotes];
    if (outcome === "hit" && !weapon.damage.isrollable) cardNotes.push(t("WCA.Card.NoDamageRoll"));
    return {
      version: CARD_VERSION,
      step: (outcome === "hit" && weapon.damage.isrollable) ? "defense" : "done",
      outcome,
      attacker: combatantRef(actor, token),
      target: targetDoc ? combatantRef(targetDoc.actor, targetDoc) : null,
      weapon,
      damageType: null,
      attack: { ...attackBase, result: res, spray },
      defense: null,
      damage: null,
      soak: null,
      wounds: null,
      notes: cardNotes
    };
  };

  // Spray with several targets: split the successes, one card per target hit.
  // Each target hit gets one success first, the rest are dealt round-robin (system rule);
  // targets beyond the number of successes are missed.
  if (fireMode === "spray" && targetList.length > 1 && result.total > 0) {
    const hitCount = Math.min(targetList.length, result.total);
    const shares = Array(hitCount).fill(1);
    for (let i = 0; i < result.total - hitCount; i++) shares[i % hitCount] += 1;
    const missed = targetList.slice(hitCount).map(d => d.name);
    const messages = [];
    for (let i = 0; i < hitCount; i++) {
      const res = { ...result, total: shares[i] };
      const extra = (i === 0 && missed.length) ? [t("WCA.Card.SprayMissed", { names: missed.join(", ") })] : [];
      const spray = { share: shares[i], total: result.total, hit: hitCount, targets: targetList.length };
      messages.push(await postCard(makeState(targetList[i], res, extra, spray), i === 0 ? roll : null, actor, token, targetList[i]));
    }
    return messages[0];
  }

  const extra = [];
  if (targetList.length > 1) {
    ui.notifications.warn(t("WCA.Notify.MultipleTargets"));
    extra.push(t("WCA.Card.MultipleTargets", { n: targetList.length, name: targetList[0].name }));
  }
  const targetDoc = targetList[0] ?? null;
  const state = makeState(targetDoc, result, extra);
  log.debug("attack", state);
  return postCard(state, roll, actor, token, targetDoc);
}

/** Atomic Blast: each damage success is worth more than one level. */
function multiplied(state, successes, notes) {
  const m = state.weapon.multiplier ?? 1;
  if (m <= 1) return successes;
  notes.push(t("WCA.Charm.Multiplied", { n: m, from: successes, to: successes * m }));
  return successes * m;
}

/**
 * A spirit's Blast charm (W20 p. 366): pay its Essence, then roll Rage for aggravated damage.
 * No attack roll and no dodge, so the card starts at the damage step.
 */
export async function startCharmBlast({ actor, item, token = null, targets = null } = {}) {
  if (!isEnabled() || !actor || !item) return null;
  if (!actor.isOwner) return ui.notifications.warn(t("WCA.Notify.NotOwner")), null;
  const auto = charmAutomation(item);
  if (auto?.effect !== "blast") return null;
  token = token ?? actor.token ?? actor.getActiveTokens()[0] ?? null;
  const targetList = [...(targets ?? game.user.targets)].map(tokenDocOf).filter(Boolean);
  if (targetList.some(d => !d.actor)) return ui.notifications.warn(t("WCA.Notify.TargetNoActor")), null;
  if (!(await spendCharmEssence(actor, item, auto.essence ?? 1))) return null;

  const temp = new CONFIG.Item.documentClass({
    name: item.name, img: item.img, type: "Ranged Weapon",
    system: { attack: { attribute: "willpower", ability: "", accuracy: 0, isrollable: false }, damage: { attribute: "rage", bonus: 0, type: "aggravated", isrollable: true }, difficulty: 6 }
  }, { parent: actor });
  const weapon = describeWeapon(temp);
  weapon.code = weaponCode(actor, weapon);
  weapon.multiplier = auto.multiplier ?? 1;

  const notes = [t("WCA.Charm.BlastCard", { n: auto.essence ?? 1 })];
  if (targetList.length > 1) {
    ui.notifications.warn(t("WCA.Notify.MultipleTargets"));
    notes.push(t("WCA.Card.MultipleTargets", { n: targetList.length, name: targetList[0].name }));
  }
  const targetDoc = targetList[0] ?? null;
  const state = {
    version: CARD_VERSION,
    step: "damage",
    outcome: "hit",
    attacker: combatantRef(actor, token),
    target: targetDoc ? combatantRef(targetDoc.actor, targetDoc) : null,
    weapon,
    damageType: null,
    attack: null,
    defense: null,
    damage: null,
    soak: null,
    wounds: null,
    notes
  };
  return postCard(state, null, actor, token, targetDoc);
}

async function postCard(state, roll, actor, token, targetDoc) {
  const chatData = {
    content: await renderCard(state),
    speaker: ChatMessage.getSpeaker({ actor, token: tokenDocOf(token) }),
    rolls: roll ? [roll] : [],
    flags: { [MODULE_ID]: { [FLAG_KEY]: state } }
  };
  if (roll && !game.dice3d) chatData.sound = CONFIG.sounds.dice;
  const rollMode = game.settings.get("core", "rollMode");
  ChatMessage.applyRollMode(chatData, rollMode);
  // A hidden roll still has to reach the defender, or they can't dodge or soak:
  // add the target's player owners to the whisper list.
  if (chatData.whisper?.length && targetDoc?.actor) {
    const owners = game.users.filter(u => !u.isGM && targetDoc.actor.testUserPermission(u, "OWNER")).map(u => u.id);
    chatData.whisper = [...new Set([...chatData.whisper, ...owners])];
  }
  log.debug("roll mode", rollMode, { whisper: chatData.whisper, blind: chatData.blind });
  return ChatMessage.create(chatData, { rollMode });
}

/* -------------------------------------------- */
/*  Area charms (Freeze, Umbraquake)            */
/* -------------------------------------------- */

const AREA_FLAG = "areaCharm";

export function getAreaState(message) {
  return message?.getFlag?.(MODULE_ID, AREA_FLAG) ?? null;
}

/**
 * Freeze or Umbraquake: roll the damage once and post an area card. No template on the map: anyone caught in it
 * presses "I'm in the area" on the card, which posts a card for their token where they dodge (each success takes
 * one off the damage) or take it, then soak and apply as usual.
 */
export async function startAreaCharm({ actor, item, token = null } = {}) {
  if (!isEnabled() || !actor || !item) return null;
  if (!actor.isOwner) return ui.notifications.warn(t("WCA.Notify.NotOwner")), null;
  const auto = charmAutomation(item);
  if (auto?.effect !== "area") return null;
  if (!(await spendCharmEssence(actor, item, auto.essence ?? 0))) return null;
  token = token ?? actor.token ?? actor.getActiveTokens()[0] ?? null;

  const rageKey = "system.advantages.rage.permanent";
  let rage = parseInt(foundry.utils.getProperty(actor, rageKey)) || 0;
  let rageLowered = null;
  // Freeze: the spirit's Rage drops by 1 for the scene, and the new Rage is the damage pool.
  if (auto.lowerRage) {
    rageLowered = { from: rage, to: Math.max(0, rage - 1) };
    rage = rageLowered.to;
    await actor.update({ [rageKey]: rage });
  }
  const dice = auto.halfRage ? Math.floor(rage / 2) : rage;
  const parts = [{ label: game.i18n.localize(actor.system.advantages?.rage?.label ?? "wod.advantages.rage") + (auto.halfRage ? " ÷ 2" : ""), value: dice }];
  const difficulty = { base: 6, mod: 0, offhand: false, final: 6 };
  const { roll, result } = await rollPool({ dice, difficulty: 6, kind: "damage" });
  const area = {
    attacker: combatantRef(actor, token),
    charm: item.name,
    img: item.img,
    type: auto.damage ?? "aggravated",
    note: auto.note ?? null,
    damage: { parts, dice, difficulty, result, successes: result.total, notes: [] },
    rageLowered,
    restored: false,
    entered: []
  };
  const chatData = {
    content: renderAreaCard(area),
    speaker: ChatMessage.getSpeaker({ actor, token: tokenDocOf(token) }),
    rolls: roll ? [roll] : [],
    flags: { [MODULE_ID]: { [AREA_FLAG]: area } }
  };
  if (roll && !game.dice3d) chatData.sound = CONFIG.sounds.dice;
  // Always public: everyone in the area has to see the card to press its button.
  return ChatMessage.create(chatData);
}

function renderAreaCard(area) {
  const esc = escapeHTML;
  const faces = (area.damage.result.dice ?? []).map(d => `<span class="wca-die">${d.value ?? d}</span>`).join(" ");
  const notes = [t("WCA.Area.Explain")];
  if (area.note) notes.push(t(area.note));
  if (area.entered.length) notes.push(t("WCA.Area.Entered", { names: area.entered.map(e => esc(e.name)).join(", ") }));
  return `<div class="wca-card wca-area">
    <header class="wca-weapon"><img src="${esc(area.img ?? "")}" alt=""/><span class="wca-weapon-name">${esc(area.charm)}</span>
      <span class="wca-weapon-code">${esc(damageTypeLabel(area.type))}</span></header>
    <p>${t("WCA.Area.Damage", { s: successText(area.damage.successes), dice: area.damage.dice })} ${faces}</p>
    ${notes.map(n => `<p class="wca-note">${n}</p>`).join("")}
    <div class="wca-buttons">
      <button type="button" data-wca-area="enter"><i class="fa-solid fa-person-falling-burst"></i> ${t("WCA.Area.Enter")}</button>
      <button type="button" data-wca-area="soak" title="${t("WCA.Area.SoakHint")}"><i class="fa-solid fa-shield-heart"></i> ${t("WCA.Area.Soak")}</button>
      ${area.rageLowered && !area.restored ? `<button type="button" data-wca-area="restore"><i class="fa-solid fa-rotate-left"></i> ${t("WCA.Area.Restore")}</button>` : ""}
    </div></div>`;
}

async function writeAreaCard(message, area) {
  if (message.canUserModify(game.user, "update")) {
    await message.update({ content: renderAreaCard(area), [`flags.${MODULE_ID}.${AREA_FLAG}`]: area });
    return true;
  }
  if (hasRelay()) return asGM("updateAreaCard", message.id, area);
  return false;
}

async function gmUpdateAreaCard(messageId, area) {
  const message = game.messages.get(messageId);
  if (!message || !getAreaState(message)) return false;
  await message.update({ content: renderAreaCard(area), [`flags.${MODULE_ID}.${AREA_FLAG}`]: area });
  return true;
}

/** No dodge on an area card: go to the soak step and roll it in the same click. */
async function soakAreaNow(message, { skipDialog = false } = {}) {
  await defend(message, "none");
  // Nothing left to do if the automatic NPC soak already rolled it (or the damage was 0).
  const current = game.messages.get(message.id);
  if (getCardState(current)?.step === "soak") await rollSoak(current, { skipDialog });
}

/**
 * "I'm in the area": a card for each of this user's selected tokens (or their character's token).
 * With soak (the "Just soak" button) each card skips the dodge and rolls soak right away.
 */
async function enterArea(message, { soak = false } = {}) {
  const area = getAreaState(message);
  if (!area) return;
  let tokens = (canvas.tokens?.controlled ?? []).filter(tk => tk.actor?.isOwner);
  if (!tokens.length && game.user.character) tokens = game.user.character.getActiveTokens().slice(0, 1);
  tokens = tokens.filter(tk => tk.document.uuid !== area.attacker.tokenUuid);
  if (!tokens.length) return ui.notifications.warn(t("WCA.Area.NoToken"));

  const fresh = tokens.filter(tk => !area.entered.some(e => e.tokenUuid === tk.document.uuid));
  if (!fresh.length) return ui.notifications.warn(t("WCA.Area.Already"));
  const attacker = refActor(area.attacker);
  const cards = [];
  for (const tk of fresh) {
    const state = {
      version: CARD_VERSION,
      step: "defense",
      outcome: "hit",
      attacker: area.attacker,
      target: combatantRef(tk.actor, tk),
      weapon: {
        name: area.charm, img: area.img, kind: "area", code: successText(area.damage.successes),
        silver: false, piercing: 0, damage: { attribute: "", bonus: 0, type: area.type, isrollable: true }
      },
      damageType: null,
      attack: null,
      area: { messageId: message.id, successes: area.damage.successes, damage: { ...area.damage, auto: true } },
      defense: null,
      damage: { ...area.damage, auto: true },
      soak: null,
      wounds: null,
      notes: soak ? [] : [t("WCA.Area.CardNote")]
    };
    cards.push(await postCard(state, null, attacker, null, tk.document));
  }
  area.entered = [...area.entered, ...fresh.map(tk => ({ tokenUuid: tk.document.uuid, name: tk.name }))];
  await writeAreaCard(message, area);
  return soak ? cards.filter(Boolean) : [];
}

/** Freeze: give the spirit its point of Rage back at the end of the scene. */
async function restoreAreaRage(message) {
  const area = getAreaState(message);
  if (!area?.rageLowered || area.restored) return;
  const actor = refActor(area.attacker);
  if (!actor?.isOwner) return ui.notifications.warn(t("WCA.Notify.NotOwner"));
  const now = parseInt(actor.system.advantages?.rage?.permanent) || 0;
  await actor.update({ "system.advantages.rage.permanent": now + (area.rageLowered.from - area.rageLowered.to) });
  area.restored = true;
  await writeAreaCard(message, area);
}

/** Dodge (or no defense) on a target's area card: what's left goes to soak. */
async function finishAreaDefense(message, state, dodged, roll) {
  const left = Math.max(0, state.area.successes - dodged);
  state.defense.net = left;
  state.damage = { ...state.area.damage, successes: left, notes: dodged ? [t("WCA.Area.Dodged", { n: dodged, from: state.area.successes, to: left })] : [] };
  state.outcome = left > 0 ? "hit" : "defended";
  state.step = left > 0 ? "soak" : "done";
  const ok = await updateCard(message, state, roll);
  if (ok && left > 0) await maybeAutoSoak(message.id, state);
  return ok;
}

function onRenderAreaCard(message, root) {
  const area = getAreaState(message);
  for (const el of root.querySelectorAll("[data-wca-area]")) {
    if (el.dataset.wcaArea === "restore" && !(game.user.isGM || refActor(area.attacker)?.isOwner)) {
      el.remove();
      continue;
    }
    el.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      const current = game.messages.get(message.id);
      if (!current) return;
      el.disabled = true;
      const kind = el.dataset.wcaArea;
      const skipDialog = !!event.shiftKey;
      let cards = [];
      runLocked(current, async () => {
        if (kind === "restore") await restoreAreaRage(current);
        else cards = await enterArea(current, { soak: kind === "soak" }) ?? [];
      }).then(async () => {
        // After the area card is released, so an open soak dialog doesn't block it.
        for (const c of cards) await runLocked(c, () => soakAreaNow(c, { skipDialog }));
      }).finally(() => { el.disabled = false; });
    });
  }
}

/**
 * Fire card (V20 p. 297): the size of the fire deals automatic levels of aggravated damage,
 * soaked at the difficulty set by its heat, without armor. Starts at the soak step.
 */
export async function postBurnCard(actor, token, burn) {
  if (!isEnabled() || !actor) return null;
  const img = "icons/svg/fire.svg";
  const state = {
    version: CARD_VERSION,
    step: "soak",
    outcome: "hit",
    attacker: { actorUuid: null, tokenUuid: null, name: t("WCA.Burn.Fire"), img },
    target: combatantRef(actor, token),
    weapon: {
      name: t("WCA.Burn.Fire"), img, kind: "fire", code: t("WCA.Burn.Code", { n: burn.levels, heat: burn.heat }),
      silver: false, damage: { attribute: "", bonus: 0, type: "aggravated", isrollable: true }
    },
    damageType: null,
    attack: null,
    defense: null,
    damage: { auto: true, parts: [], dice: 0, difficulty: { base: 6, mod: 0, final: 6 }, result: { dice: [], total: burn.levels }, successes: burn.levels, notes: [] },
    burn: { levels: burn.levels, heat: burn.heat },
    soak: null,
    wounds: null,
    notes: []
  };
  const message = await postCard(state, null, actor, token, tokenDocOf(token));
  if (message) await maybeAutoSoak(message.id, state);
  return message;
}

/* -------------------------------------------- */
/*  Step 2: defense                             */
/* -------------------------------------------- */

async function defend(message, kind, { skipDialog = false } = {}) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (state?.step !== "defense") return;
  // Area charm: the damage is already rolled; each dodge success takes one success off it.
  const attackSuccesses = state.area ? state.area.successes : state.attack.result.total;

  if (kind === "none") {
    state.defense = { kind: "none", net: attackSuccesses };
    if (state.area) return finishAreaDefense(message, state, 0, null);
    state.step = "damage";
    return updateCard(message, state);
  }

  if (kind !== "dodge" && ["ranged", "area"].includes(state.weapon.kind)) return ui.notifications.warn(t("WCA.Notify.CantBlockRanged"));

  const actor = resolveDefender(state);
  if (!actor) return;

  // Table rule: an unarmed block can stop a melee weapon, at a higher difficulty (world setting, default 8).
  const armedAttack = state.weapon.kind === "melee";
  const pool = defensePool(actor, kind);
  let baseDifficulty = kind === "dodge"
    ? setting(["ranged", "area"].includes(state.weapon.kind) ? "dodgeDiffRanged" : "dodgeDiffMelee")
    : setting("blockDiff");
  if (kind === "blockBrawl" && armedAttack) baseDifficulty = setting("blockArmedDiff");

  // Each defense after the first in a combat round loses one more die.
  const counts = roundCounts(actor);
  if (counts?.defenses) pool.parts.push({ label: t("WCA.Card.MultipleDefenses", { n: counts.defenses + 1 }), value: -counts.defenses });

  // Blind fighting in Shroud of Night (and similar areas): +2.
  const defTok = state.target?.tokenUuid ? fromUuidSync(state.target.tokenUuid) : null;
  const atkTok = state.attacker?.tokenUuid ? fromUuidSync(state.attacker.tokenUuid) : null;
  const areaMods = defenseAreaMods(actor, defTok, atkTok);
  const areaDiff = areaMods.reduce((s, m) => s + m.value, 0);

  const opts = await promptRoll({
    title: t("WCA.Dialog.DefenseTitle", { defense: t(`WCA.Defense.${kind}`), name: actor.name }),
    parts: pool.parts,
    baseDice: sumParts(pool.parts),
    difficulty: clampDifficulty(baseDifficulty + pool.diffBonus),
    allowWillpower: true,
    willpowerAvailable: willpowerAvailable(actor),
    notes: [t("WCA.Dialog.MultipleActionsHint"), ...diffModNotes(pool), ...areaMods.map(m => t("WCA.Dialog.AreaMod", { label: m.label, value: m.value }))],
    skip: skipDialog
  });
  if (!opts) return;

  const parts = [...pool.parts];
  if (opts.diceMod) parts.push({ label: t("WCA.Card.Modifier"), value: opts.diceMod });
  const dice = Math.max(0, sumParts(parts));
  const difficulty = { base: opts.difficulty, mod: opts.diffMod, offhand: false, areaMods, final: clampDifficulty(opts.difficulty + opts.diffMod + areaDiff) };

  let willpower = false;
  if (opts.willpower) {
    willpower = await spendWillpower(actor);
    if (!willpower) ui.notifications.warn(t("WCA.Notify.NoWillpower"));
  }

  const { roll, result } = await rollPool({ dice, difficulty: difficulty.final, kind: "standard", willpower, autoSuccesses: pool.autoSuccesses });
  if (counts) {
    counts.defenses += 1;
    await saveRoundCounts(actor, counts);
  }

  // A botched defense counts as a failure (0 successes); the GM decides anything worse.
  const defenseSuccesses = result.outcome === "botch" ? 0 : result.total;
  const net = Math.max(0, attackSuccesses - defenseSuccesses);

  state.defense = { kind, parts, dice, difficulty, result, net };
  state.notes = [...(state.notes ?? []), ...diffModNotes(pool).map(n => `${actor.name}: ${n}`)];
  if (state.area) return finishAreaDefense(message, state, defenseSuccesses, roll);
  if (net > 0) state.step = "damage";
  else {
    state.step = "done";
    state.outcome = "defended";
  }
  return updateCard(message, state, roll);
}

/* -------------------------------------------- */
/*  Step 3: damage                              */
/* -------------------------------------------- */

async function rollDamage(message, { skipDialog = false } = {}) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (state?.step !== "damage") return;

  const actor = refActor(state.attacker);
  if (!actor) return ui.notifications.warn(t("WCA.Notify.AttackerMissing"));

  // A Blast charm has no attack roll: no extra successes.
  const net = state.defense?.net ?? state.attack?.result.total ?? 1;
  const pool = damagePool(actor, state.weapon, net);

  const opts = await promptRoll({
    title: t("WCA.Dialog.DamageTitle", { weapon: state.weapon.name }),
    parts: pool.parts,
    baseDice: sumParts(pool.parts),
    difficulty: 6,
    fields: [
      damageTypeField(state),
      ...(pool.potence && actor.system.advantages?.bloodpool
        ? [{ type: "checkbox", name: "potenceBlood", label: t("WCA.Dialog.PotenceBlood", { n: pool.potence }), value: false }]
        : [])
    ],
    skip: skipDialog
  });
  if (!opts) return;
  // Baal's Caress: this step is only reached after a hit, so its blood is paid here (V20 p. 204).
  const baal = await payBaal(actor, state);
  setType(state, opts.fields.damageType);
  // No blood: the dialog's default (aggravated) wasn't a choice, so the weapon's own type stands.
  if (baal && !baal.paid && state.damageType === "aggravated") state.damageType = null;

  // V20: 1 blood point turns the Potence dice into automatic successes.
  let parts = [...pool.parts];
  let autoSuccesses = 0;
  const damageNotes = baal ? [baal.note] : [];
  if (opts.fields.potenceBlood) {
    if (await spendBlood(actor, 1)) {
      parts = parts.filter(p => !p.potence);
      autoSuccesses = pool.potence;
      damageNotes.push(t("WCA.Card.PotenceBlood", { n: pool.potence }));
    }
  }

  if (opts.diceMod) parts.push({ label: t("WCA.Card.Modifier"), value: opts.diceMod });
  const rawDice = sumParts(parts);
  const dice = Math.max(HOUSE_RULES.minimumDamagePool, rawDice);
  const difficulty = { base: opts.difficulty, mod: opts.diffMod, offhand: false, final: clampDifficulty(opts.difficulty + opts.diffMod) };

  const { roll, result } = await rollPool({ dice, difficulty: difficulty.final, kind: "damage", autoSuccesses });

  let successes = result.total;
  let minApplied = false;
  if (successes < HOUSE_RULES.minimumDamageOnHit) {
    successes = HOUSE_RULES.minimumDamageOnHit;
    minApplied = true;
  }

  successes = multiplied(state, successes, damageNotes);
  // This step is only reached after a hit. With no target yet, the soak step does it.
  await landSpur(state, refActor(state.target), damageNotes);
  state.damage = { parts, dice, difficulty, result, successes, minApplied, poolRaised: dice > rawDice, notes: damageNotes };
  state.step = "soak";

  const ok = await updateCard(message, state, roll);
  if (ok) await maybeAutoSoak(message.id, state);
}

/* -------------------------------------------- */
/*  Step 4: soak                                */
/* -------------------------------------------- */

/** Roll soak for GM-owned targets automatically when the world setting asks for it. */
async function maybeAutoSoak(messageId, state) {
  if (!setting("autoSoakNpc")) return;
  // Tell the GM why it didn't happen, so the setting never fails silently.
  const skip = key => {
    log.info("auto soak skipped:", key);
    if (game.user.isGM) ui.notifications.info(t(`WCA.Notify.AutoSoak${key}`));
  };
  const target = state.target ? refActor(state.target) : null;
  if (!target) return skip("NoTarget");
  if (target.hasPlayerOwner) return skip("PlayerOwned");
  try {
    if (game.user.isGM) await gmAutoSoak(messageId);
    else if (hasRelay()) await asGM("autoSoak", messageId);
    else log.info("auto soak skipped: no GM connected");
  }
  catch (err) {
    log.error("auto soak failed", err);
    ui.notifications.error(t("WCA.Notify.AutoSoakFailed"));
  }
}

async function gmAutoSoak(messageId) {
  const message = game.messages.get(messageId);
  if (!message) return false;
  log.info("auto soak for", getCardState(message)?.target?.name);
  await rollSoak(message, { skipDialog: true });
  return true;
}

function computeWounds(state, actor, soakTotal, type) {
  const notes = [];
  if (type === "ballistic") type = "lethal"; // bullets wound as lethal
  let levels = Math.max(0, state.damage.successes - soakTotal);
  if (type === "bashing" && actor && HALVES_BASHING.includes(actor.type) && levels > 0) {
    const halved = Math.floor(levels / 2);
    notes.push(t("WCA.Card.BashingHalved", { from: levels, to: halved }));
    levels = halved;
  }
  return { levels, type, notes };
}

async function rollSoak(message, { skipDialog = false } = {}) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (state?.step !== "soak") return;

  const actor = resolveDefender(state);
  if (!actor) return;

  const silver = applySilver(state, actor);
  const weaponRating = state.weapon.damage.bonus;
  const piercing = state.attack?.piercing ?? 0;
  const fireDefault = !!state.burn;
  const targetTok = state.target?.tokenUuid ? fromUuidSync(state.target.tokenUuid) : null;
  const staminaPen = staminaPenalty(actor, targetTok, { touchedBy: state.attack?.metamorphosis ?? null });
  const planFor = (type, fireOrSun) => soakPlan(actor, { type, piercing, weaponRating, silver, fireOrSun, staminaPenalty: staminaPen, natural: !!state.weapon.isNatural }, { HUMAN_TYPES, SHIFTER_TYPES });
  const preview = planFor(currentType(state), fireDefault);

  const soakBase = state.burn?.heat ?? setting("soakDiff");
  const difficultyFor = plan => clampDifficulty(soakDifficulty(soakBase, plan));
  const opts = await promptRoll({
    title: t("WCA.Dialog.SoakTitle", { name: actor.name, type: damageTypeLabel(preview.type) }),
    parts: preview.parts,
    baseDice: preview.dice,
    difficulty: difficultyFor(preview),
    // Fire ticked or unticked: Skin of the Adder's difficulty 5 doesn't apply to it.
    suggestDifficulty: f => difficultyFor(planFor(f.damageType, f.fireOrSun)),
    allowWillpower: true,
    willpowerAvailable: willpowerAvailable(actor),
    notes: [...preview.notes, t("WCA.Dialog.SoakTypeHint")],
    fields: [
      damageTypeField(state),
      { type: "checkbox", name: "fireOrSun", label: t("WCA.Dialog.FireOrSun"), value: fireDefault }
    ],
    skip: skipDialog
  });
  if (!opts) return;

  // Rebuild the pool if the damage type or fire/sunlight was changed in the dialog.
  setType(state, opts.fields.damageType);
  const plan = (!!opts.fields.fireOrSun !== fireDefault || currentType(state) !== preview.typeIn)
    ? planFor(currentType(state), !!opts.fields.fireOrSun)
    : preview;

  const parts = [...plan.parts];
  if (opts.diceMod) parts.push({ label: t("WCA.Card.Modifier"), value: opts.diceMod });
  const dice = Math.max(0, sumParts(parts));
  const difficulty = { base: opts.difficulty, mod: opts.diffMod, offhand: false, final: clampDifficulty(opts.difficulty + opts.diffMod) };

  let willpower = false;
  if (opts.willpower) {
    willpower = await spendWillpower(actor);
    if (!willpower) ui.notifications.warn(t("WCA.Notify.NoWillpower"));
  }

  const { roll, result } = await rollPool({ dice, difficulty: difficulty.final, kind: "soak", willpower });
  const soaked = result.total;

  const notes = [...plan.notes];
  await landSpur(state, actor, notes);
  // V20 p. 274: armor is destroyed when one attack's rolled damage is at least twice its rating.
  // Not done automatically: the card gets a button so the GM or the wearer confirms it.
  state.armorBreak = [];
  const rolled = state.damage.result?.total ?? 0;
  for (const a of plan.armor) {
    if (rolled >= 2 * a.rating) {
      notes.push(t("WCA.Card.ArmorDestroyed", { name: a.name }));
      if (a.id) state.armorBreak.push({ id: a.id, name: a.name, done: false });
    }
  }

  state.soak = { parts, dice, difficulty, result, type: plan.type, typeIn: plan.typeIn, converted: plan.converted, fireOrSun: !!opts.fields.fireOrSun, notes };
  state.wounds = computeWounds(state, actor, soaked, plan.type);
  tenebrousCheck(state, actor, !!opts.fields.fireOrSun);
  state.step = state.wounds.levels > 0 ? "apply" : "done";
  return updateCard(message, state, roll);
}

/** Tenebrous Form: immune to physical attacks; only fire and sunlight hurt (V20 p. 190). */
function tenebrousCheck(state, actor, fireOrSun) {
  if (!actor || !tenebrousImmune(actor, fireOrSun) || !state.wounds?.levels) return;
  state.wounds.notes.push(t("WCA.Obt.TenebrousImmune", { power: powerName(actor, "tenebrous"), n: state.wounds.levels }));
  state.wounds.levels = 0;
}

/** Confirmed by the GM or the wearer: the armor is unequipped and marked destroyed (kept on the sheet, so it can be undone by hand). */
async function destroyArmor(message, { arg } = {}) {
  const state = foundry.utils.deepClone(getCardState(message));
  const entry = state?.armorBreak?.find(a => a.id === arg && !a.done);
  if (!entry) return;
  const actor = state.target ? refActor(state.target) : null;
  const item = actor?.items?.get(entry.id);
  if (!item) return ui.notifications.warn(t("WCA.Card.ArmorGone", { name: entry.name }));
  const yes = await Dialog.confirm({
    title: t("WCA.Card.DestroyArmorTitle"),
    content: `<p>${t("WCA.Card.DestroyArmorAsk", { name: escapeHTML(item.name), actor: escapeHTML(actor.name) })}</p>`,
    defaultYes: false
  });
  if (!yes) return;
  const suffix = t("WCA.Card.DestroyedSuffix");
  await item.update({
    "system.isequipped": false,
    name: item.name.endsWith(suffix) ? item.name : `${item.name} ${suffix}`
  });
  entry.done = true;
  state.notes = [...(state.notes ?? []), t("WCA.Card.ArmorWasDestroyed", { name: entry.name, by: game.user.name })];
  return updateCard(message, state);
}

async function skipSoak(message) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (state?.step !== "soak" || !game.user.isGM) return;
  const actor = state.target ? refActor(state.target) : null;
  applySilver(state, actor);
  const type = currentType(state);
  const soakNotes = [];
  await landSpur(state, actor, soakNotes);
  state.soak = { skipped: true, type, typeIn: type, notes: soakNotes };
  state.wounds = computeWounds(state, actor, 0, type);
  tenebrousCheck(state, actor, !!state.burn);
  state.step = state.wounds.levels > 0 ? "apply" : "done";
  return updateCard(message, state);
}

/* -------------------------------------------- */
/*  Step 5: apply (owner approves) and Undo     */
/* -------------------------------------------- */

async function applyDamage(message) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (state?.step !== "apply" || !state.wounds?.levels) return;

  const actor = resolveDefender(state);
  if (!actor) return;

  if (usesEssence(actor)) {
    const from = readEssence(actor);
    const to = Math.max(0, from - state.wounds.levels);
    await writeEssence(actor, to);
    const gone = from > 0 && to === 0;
    state.applied = { actorUuid: actor.uuid, essence: { from, to }, markedDead: gone ? await markDead(actor, true) : false };
    state.undone = null;
    state.step = "applied";
    return updateCard(message, state);
  }

  const before = readDamage(actor.system);
  const max = maxHealth(actor.system);
  const { after, upgraded, lost } = addWounds(before, max, state.wounds.levels, state.wounds.type);
  const derivedBefore = deriveHealth(actor.system, before);
  const derived = await writeDamage(actor, after);

  // Table rule: only mortals and ghouls are stunned, by more wounds than their Stamina in one hit (V20 p. 279 / W20 p. 144).
  const stamina = parseInt(actor.system.attributes?.stamina?.total) || 0;
  const stunned = setting("stunMortals") && actor.type === "Mortal" && stamina > 0 && state.wounds.levels > stamina;
  if (stunned) await markStunned(actor, true);

  // Damage that didn't fit on a full track kills, except a vampire's bashing/lethal (torpor, GM's call).
  const vampireTorpor = actor.type === "Vampire" && state.wounds.type !== "aggravated";
  const killed = lost > 0 && !vampireTorpor;
  const markedDead = killed ? await markDead(actor, true) : false;

  state.applied = {
    actorUuid: actor.uuid,
    killed, markedDead, torpor: lost > 0 && vampireTorpor,
    before, after, upgraded, lost,
    levelBefore: derivedBefore.woundlevel,
    levelAfter: derived.woundlevel,
    penaltyAfter: derived.woundpenalty,
    stunned,
    full: after.bashing + after.lethal + after.aggravated >= max
  };
  state.undone = null;
  state.step = "applied";
  const ok = await updateCard(message, state);

  // Werewolf Rage from being hurt, or from a packmate being hurt (GM writes other players' actors).
  if (setting("werewolfRageGain")) {
    const ref = state.target ?? combatantRef(actor, null);
    const run = game.user.isGM ? rageOnHurt(ref) : (hasRelay() ? asGM("rageOnHurt", ref) : null);
    run?.catch(err => log.error("rage gain failed", err));
  }
  return ok;
}

/**
 * Hybrid Undo (GM only): if the actor's damage is still exactly what this card left, restore the snapshot.
 * Otherwise something else changed it since, so take off only this card's own change per type (never below 0) and warn.
 */
async function undoDamage(message) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (state?.step !== "applied" || !state.applied || !game.user.isGM) return;
  const actor = refActor(state.target);
  if (!actor) return ui.notifications.warn(t("WCA.Notify.TargetMissing"));

  if (state.applied.essence) {
    const { from, to } = state.applied.essence;
    const now = readEssence(actor);
    await writeEssence(actor, now + from - to);
    state.undone = now === to ? "exact" : "delta";
    if (now !== to) ui.notifications.warn(t("WCA.Notify.UndoChanged", { name: actor.name }));
    if (state.applied.markedDead) await markDead(actor, false);
    state.applied = null;
    state.step = "apply";
    return updateCard(message, state);
  }

  const { before, after } = state.applied;
  const current = readDamage(actor.system);
  let restored;
  if (sameDamage(current, after)) {
    restored = { ...before };
    state.undone = "exact";
  }
  else {
    restored = {};
    for (const k of WOUND_TYPES) restored[k] = Math.max(0, current[k] - (after[k] - before[k]));
    state.undone = "delta";
    ui.notifications.warn(t("WCA.Notify.UndoChanged", { name: actor.name }));
  }
  await writeDamage(actor, restored);
  if (state.applied.markedDead) await markDead(actor, false);
  if (state.applied.stunned) await markStunned(actor, false);

  state.applied = null;
  state.step = "apply";
  return updateCard(message, state);
}

/* -------------------------------------------- */
/*  Reroll (chat card right-click menu)         */
/* -------------------------------------------- */

const REROLL_STEPS = {
  attack: { role: "attacker", later: ["defense", "damage", "soak", "wounds", "applied"] },
  defense: { role: "defender", later: ["damage", "soak", "wounds", "applied"] },
  damage: { role: "attacker", later: ["soak", "wounds", "applied"] },
  soak: { role: "defender", later: ["wounds", "applied"] }
};

/** Steps of a card that can be rerolled by this user right now. */
export function rerollableSteps(message) {
  const state = getCardState(message);
  if (!state || state.step === "applied") return [];
  return Object.entries(REROLL_STEPS)
    .filter(([key, def]) => state[key]?.result && state[key].dice !== undefined && canAct(state, def.role))
    .filter(([key]) => !(key === "attack" && state.attack?.spray))
    .filter(([key]) => !(key === "damage" && state.damage?.auto))
    .map(([key]) => key);
}

/**
 * Reroll one step with the same pool, difficulty and Willpower (not spent again).
 * Later steps are cleared and the card continues from there.
 */
export async function rerollStep(message, key) {
  const state = foundry.utils.deepClone(getCardState(message));
  const def = REROLL_STEPS[key];
  if (!state || !def || !state[key]?.result) return;
  if (state.step === "applied") return ui.notifications.warn(t("WCA.Notify.UndoFirst"));

  const old = state[key];
  const kind = key === "damage" ? "damage" : (key === "soak" ? "soak" : "standard");
  const { roll, result } = await rollPool({
    dice: old.dice, difficulty: old.difficulty.final, kind,
    willpower: !!old.result.willpower, autoSuccesses: old.result.autoSuccesses ?? 0
  });
  if (key === "attack" || key === "defense") await takeBackSpur(state);
  state[key] = { ...old, result };
  for (const later of def.later) state[later] = null;
  state.undone = null;
  state.rerolls = [...(state.rerolls ?? []), key];

  if (key === "attack") {
    state.outcome = result.outcome === "botch" ? "botch" : (result.total > 0 ? "hit" : "miss");
    state.step = (state.outcome === "hit" && state.weapon.damage.isrollable) ? "defense" : "done";
  }
  else if (key === "defense") {
    const defended = result.outcome === "botch" ? 0 : result.total;
    if (state.area) {
      // Defense rerolled on an area card: the damage comes back, minus the new dodge.
      state.defense.net = Math.max(0, state.area.successes - defended);
      state.damage = { ...state.area.damage, successes: state.defense.net };
      state.outcome = state.defense.net > 0 ? "hit" : "defended";
      state.step = state.defense.net > 0 ? "soak" : "done";
    }
    else {
      state.defense.net = Math.max(0, state.attack.result.total - defended);
      state.outcome = state.defense.net > 0 ? "hit" : "defended";
      state.step = state.defense.net > 0 ? "damage" : "done";
    }
  }
  else if (key === "damage") {
    let successes = result.total;
    const minApplied = successes < HOUSE_RULES.minimumDamageOnHit;
    if (minApplied) successes = HOUSE_RULES.minimumDamageOnHit;
    successes = multiplied(state, successes, []);
    Object.assign(state.damage, { successes, minApplied });
    state.step = "soak";
  }
  else if (key === "soak") {
    const actor = refActor(state.target);
    const soaked = result.outcome === "botch" ? 0 : result.total;
    state.wounds = computeWounds(state, actor, soaked, state.soak.type);
    tenebrousCheck(state, actor, !!state.soak.fireOrSun);
    state.step = state.wounds.levels > 0 ? "apply" : "done";
  }

  return updateCard(message, state, roll);
}

/* -------------------------------------------- */
/*  Damage type picker on the card              */
/* -------------------------------------------- */

async function setDamageType(message, value) {
  const state = foundry.utils.deepClone(getCardState(message));
  if (!state || !DAMAGE_TYPES.includes(value)) return;
  if (!["defense", "damage", "soak"].includes(state.step)) return;
  setType(state, value);
  return updateCard(message, state);
}

/* -------------------------------------------- */
/*  Chat hooks                                  */
/* -------------------------------------------- */

const ACTIONS = {
  "defend-dodge": (m, o) => defend(m, "dodge", o),
  "defend-blockBrawl": (m, o) => defend(m, "blockBrawl", o),
  "defend-blockMelee": (m, o) => defend(m, "blockMelee", o),
  "defend-none": (m, o) => defend(m, "none", o),
  "area-soak": soakAreaNow,
  "roll-damage": rollDamage,
  "roll-soak": rollSoak,
  "skip-soak": skipSoak,
  "apply-damage": applyDamage,
  "undo-damage": undoDamage,
  "destroy-armor": destroyArmor
};

async function runLocked(message, fn) {
  if (busy.has(message.id)) return;
  busy.add(message.id);
  try {
    await fn();
  }
  catch (err) {
    log.error(err);
    ui.notifications.error(t("WCA.Notify.ActionFailed"));
  }
  finally {
    busy.delete(message.id);
  }
}

export function onRenderChatMessage(message, html) {
  if (getAreaState(message)) return onRenderAreaCard(message, html[0] ?? html);
  const state = getCardState(message);
  if (!state) return;
  const root = html[0] ?? html;

  for (const el of root.querySelectorAll("[data-wca-action]")) {
    if (!canAct(state, el.dataset.wcaRole)) {
      el.remove();
      continue;
    }
    el.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      const handler = ACTIONS[el.dataset.wcaAction];
      const current = game.messages.get(message.id);
      if (!handler || !current) return;
      // shift-click skips the pre-roll dialog
      const skipDialog = !!event.shiftKey;
      log.debug("card action", el.dataset.wcaAction, { skipDialog });
      el.disabled = true;
      runLocked(current, () => handler(current, { skipDialog, arg: el.dataset.wcaArg ?? "" })).finally(() => { el.disabled = false; });
    });
  }

  const select = root.querySelector('select[data-wca-field="damageType"]');
  if (select) {
    // Set the shown value from the card's data; don't rely on the "selected" attribute surviving in the stored HTML.
    select.value = currentType(state);
    if (!canAct(state, "attacker")) select.disabled = true;
    else {
      select.addEventListener("change", () => {
        const current = game.messages.get(message.id);
        if (current) runLocked(current, () => setDamageType(current, select.value));
      });
    }
  }
}

setSocketHandlers({ updateCard: gmUpdateCard, updateAreaCard: gmUpdateAreaCard, autoSoak: gmAutoSoak, rageOnHurt, setSpur });
