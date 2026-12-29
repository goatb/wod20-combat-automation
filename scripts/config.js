export const MODULE_ID = "wod20-combat-automation";
export const FLAG_KEY = "combat";
export const CARD_VERSION = 2;

export const TEMPLATES = {
  card: `modules/${MODULE_ID}/templates/combat-card.hbs`,
  rollDialog: `modules/${MODULE_ID}/templates/roll-dialog.hbs`
};

/**
 * Table house rules. These override the system's own dice settings for rolls made by this module.
 * Change them here; nothing else in the module hardcodes them.
 *
 * - standard: attack, dodge, block and every other roll not listed below
 * - damage:   damage rolls
 * - soak:     soak rolls
 */
export const HOUSE_RULES = {
  standard: {
    tenSuccesses: 2,          // a 10 counts as this many successes (no specialty needed)
    onesCancel: true,         // each 1 cancels one success die
    onesCancelTensFirst: true,// a 1 removes a 10 (all its successes) before an ordinary success
    canBotch: true            // 0 successes with at least one 1 left over (not used up cancelling) = botch
  },
  damage: {
    tenSuccesses: 1,
    onesCancel: false,
    onesCancelTensFirst: false,
    canBotch: false
  },
  // Soak rolls: like damage, 1s and 10s are nothing special and they can't botch.
  soak: {
    tenSuccesses: 1,
    onesCancel: false,
    onesCancelTensFirst: false,
    canBotch: false
  },
  // A successful attack always does at least this much damage, whatever the damage roll (it can still be soaked).
  minimumDamageOnHit: 1,
  // V20 p. 272: damage dice pools are never lower than one die.
  minimumDamagePool: 1,
  maxDifficulty: 10
};

export const WEAPON_TYPES = ["Melee Weapon", "Ranged Weapon"];

/** "ballistic" (bullets) is the module's own type: armor uses its ballistic rating, everything else treats it as lethal. */
export const DAMAGE_TYPES = ["bashing", "lethal", "ballistic", "aggravated"];

/** Actor types the module treats as human: aggravated damage is recorded as lethal (V20 p. 285). */
export const HUMAN_TYPES = ["Mortal", "Mage", "Hunter"];

/** Actor types whose bashing damage is halved after soak (V20 p. 285). Ghouls are Mortals, so they aren't halved. */
export const HALVES_BASHING = ["Vampire"];

/** Actor types with a breed form (W20 p. 255): no aggravated soak in breed form unless metis. */
export const SHIFTER_TYPES = ["Werewolf", "Changing Breed"];

/**
 * Table rule for werewolf bites and claws: the forms in which they stay aggravated
 * (everywhere else they do lethal; in Homid they can't be used). Matched by name.
 */
export const NATURAL_AGG_FORMS = {
  bite: ["crinos", "hispo"],
  default: ["crinos"]
};

/**
 * Fire modes for ranged weapons (the numbers the system's own weapon dialog uses).
 * rounds: bullets used per attack; "magazine" empties whatever is loaded.
 * Only modes ticked on the weapon's sheet (system.mode.hasburst / hasfullauto / hasspray) are offered.
 */
export const FIRE_MODES = {
  single:   { dice: 0,  diff: 0, rounds: 1 },
  burst:    { dice: 3,  diff: 1, rounds: 3, flag: "hasburst" },
  fullauto: { dice: 10, diff: 2, rounds: 10, flag: "hasfullauto" },
  spray:    { dice: 10, diff: 2, rounds: 10, flag: "hasspray" }
};

/** Range for ranged attacks, picked in the attack dialog (table values: difficulty change). */
export const RANGE_MODS = { normal: 0, pointBlank: -2, short: -1, long: 2 };

/** Target's cover against ranged attacks (V20 p. 278: difficulty increase). */
export const COVER_MODS = { none: 0, light: 1, good: 2, superior: 3 };

/** Fire (V20 p. 297): soak difficulty by heat, automatic levels per turn by size. */
export const FIRE_HEAT = { candle: 3, torch: 5, bunsen: 7, electrical: 8, chemical: 9, molten: 10 };
export const FIRE_SIZE = { torch: 1, bonfire: 2, inferno: 3 };

/** Escape text for HTML. foundry.utils.escapeHTML only exists from Foundry v13; v12 uses Handlebars' own. */
export const escapeHTML = s => (foundry.utils.escapeHTML ?? Handlebars.escapeExpression)(String(s ?? ""));

/** "1 success" / "3 successes" for chat text. */
export const successText = n => game.i18n.format(n === 1 ? "WCA.SuccessOne" : "WCA.SuccessMany", { n });
