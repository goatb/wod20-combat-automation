# Handoff: V20 combat disciplines (review before building)

**Status:** plan and code sketches only. Nothing here is in the module yet. The user already has the physical disciplines in a compendium that you transcribed, so this asks you to check the plan against that compendium and build it.

**Rules source:** V20 core. PDF pages are given as index (printed page ≈ index + 1).

## Already done in the module (don't redo)
- **Celerity**
  - Each dot adds a die to Dexterity attacks, dodge and initiative.
  - New in 0.14.0 (`scripts/celerity.js`): extra actions.
    - A token HUD bolt button spends 1 blood per action, up to Celerity, outside the per-turn blood limit.
    - Each extra action becomes its own combatant turn at the end of the order, with initiative `init − 1000·k`. So everyone's first extra action comes before anyone's second, and higher initiative goes first.
    - The extra turns are deleted when the round changes.
    - Dots spent on actions are taken off the Dexterity dice that round (`celerityDice()` in `actor-data.js`).
- **Potence and Fortitude.** Potence adds damage (and Strength rolls). Fortitude adds soak, including aggravated damage.
- **Blood buffs, blood heal, blood limits.** See `scripts/blood.js` and `scripts/effects.js`.
- **Obtenebration.** Shroud of Night, Arms of the Abyss tentacles, Black Metamorphosis.

**Your compendium's layout (from the user):** one item per discipline, plus one power item per level, or per power where a level has more than one.
- The module reads the discipline item: a `Power` with `system.type === "wod.types.discipline"`, the name `celerity`, `potence` or `fortitude` (lower-cased, trimmed), and the rating in `system.value`. Please check your discipline items match.
- For the powers below, the rating test (e.g. Protean ≥ 2) uses the discipline item. If you'd rather key off the power items (e.g. a "Feral Claws" power exists), add a `hasPower(actor, name)` helper and use it in `disciplineWeapons()` and the HUD toggles. Tell the user which you chose.

## Proposed: discipline weapons and toggles
One new file, `scripts/disciplines-combat.js`, with three hooks into existing code (the code is below).

| Power (V20 index page) | Rule | Proposed automation |
|---|---|---|
| Protean •• Feral Claws (206) | 1 blood, lasts a scene. Strength + 1 aggravated. | Pseudo-weapon in the weapon picker for Protean ≥ 2. 1 blood on its first use each combat. **Decided:** Garou soak it like each other's claws and bites (normal aggravated soak, breed-form rule included), so no special soak rule. |
| Serpentis •• Tongue of the Asp (216) | Strength aggravated, difficulty 6. On a wound, can drink next turn. | Pseudo-weapon for Serpentis ≥ 2. |
| Serpentis ••• Skin of the Adder (216) | 1 blood + 1 Willpower. Soak difficulty 5. Stamina soaks aggravated damage from claws and fangs. Bite +1 die. | HUD toggle (actor flag `adder`). `soakPlan`: −1 soak difficulty; Stamina allowed against aggravated damage when the weapon is natural. |
| Quietus •••• Baal's Caress (210) | The weapon does aggravated damage; 1 blood per hit. | HUD toggle (flag `baal`). Edged melee attacks become aggravated. **Decided:** spend the blood automatically on each hit (see the damage-step hook below). |
| Quietus ••••• Taste of Death (210) | Spit range 10 ft × (Strength + Potence). Stamina + Athletics, difficulty 6. 2 aggravated dice per blood point spewed. | Pseudo-weapon (Stamina + Athletics). Before the attack, ask how much blood, spend it, and set damage to 0 attribute + 2 × blood. |
| Vicissitude •••• Horrid Form (248) | 2 blood. +3 Strength, Dexterity and Stamina. Social Attributes 0. Brawl damage +1. | HUD toggle that makes three `attribute_buff` Bonus items (as blood buffs do, flag `horridForm`, removed on toggle off), plus +1 brawl damage. |
| Vicissitude ••••• • Chiropteran Marauder (248) | Horrid Form + flight. Wing claws Strength + 2 aggravated (Strength + Medicine, difficulty 6, to extend them). | Pseudo-weapon while Horrid Form is on and Vicissitude ≥ 6. |
| Vicissitude ••• Bonecraft, attack use (248) | Strength + Medicine, difficulty 7. Each success is 1 lethal level, no soak listed. | Leave to the system roll; apply damage by hand (or a direct-damage card). |
| Thaumaturgy, Path of Blood ••••• Cauldron of Blood (219) | Each success is 1 aggravated level; soaked with Fortitude only. | Direct-damage card with a Fortitude-only soak. Optional. |
| Thaumaturgy, Lure of Flames (221) | Fire by level (size and heat). | Could feed the module's existing burning rules (`toggleBurning` in `effects.js`). Optional. |

Not proposed (not combat dice, or too situational): Mist Form, Earth Meld, Flesh of Marble (elder), Inward Focus (elder), Blood of Acid, Breath of the Dragon.

## Code sketch

```js
// scripts/disciplines-combat.js
import { MODULE_ID } from "./config.js";
import { disciplineRating } from "./actor-data.js";
import { spendBlood } from "./blood.js";

const pseudo = (actor, name, system, key) => new CONFIG.Item.documentClass({
  name, type: "Melee Weapon",
  system: { isnatural: true, difficulty: 6, ...system },
  flags: { [MODULE_ID]: { discWeapon: key } }
}, { parent: actor });

/** Extra weapons the picker lists for this actor. */
export function disciplineWeapons(actor) {
  const out = [];
  const brawl = (bonus, type, extra = {}) => ({
    attack: { attribute: "dexterity", ability: "brawl", accuracy: 0, isrollable: true },
    damage: { attribute: "strength", bonus, type, isrollable: true }, ...extra });
  if (disciplineRating(actor, "protean") >= 2) out.push(pseudo(actor, "Feral Claws", brawl(1, "aggravated"), "feralClaws"));
  if (disciplineRating(actor, "serpentis") >= 2) out.push(pseudo(actor, "Tongue of the Asp", brawl(0, "aggravated"), "asp"));
  if (disciplineRating(actor, "quietus") >= 5) out.push(pseudo(actor, "Taste of Death", {
    attack: { attribute: "stamina", ability: "athletics", accuracy: 0, isrollable: true },
    damage: { attribute: "", bonus: 0, type: "aggravated", isrollable: true }, isnatural: false }, "tasteOfDeath"));
  if (disciplineRating(actor, "vicissitude") >= 6 && actor.getFlag(MODULE_ID, "horridForm"))
    out.push(pseudo(actor, "Wing Claws", brawl(2, "aggravated"), "marauder"));
  return out;
}

/**
 * Called from startAttack after describeWeapon(). It may change `weapon`, push to `notes`,
 * and pay blood. Returns false to cancel the attack.
 */
export async function prepareDisciplineAttack(actor, item, weapon, notes) {
  const key = item.getFlag?.(MODULE_ID, "discWeapon");
  if (key === "feralClaws") {
    const paid = actor.getFlag(MODULE_ID, "feralPaid");
    if (paid !== (game.combat?.id ?? "scene")) {
      if (!await spendBlood(actor, 1)) return false;
      await actor.setFlag(MODULE_ID, "feralPaid", game.combat?.id ?? "scene");
    }
  }
  if (key === "tasteOfDeath") {
    const n = await askBlood(actor);              // small dialog, 1..pool
    if (!n || !await spendBlood(actor, n)) return false;
    weapon.damage.attribute = "";
    weapon.damage.bonus = 2 * n;
    notes.push(`Taste of Death: ${n} blood, ${2 * n} aggravated dice.`);
  }
  if (actor.getFlag(MODULE_ID, "baal") && weapon.kind === "melee" && !weapon.isNatural) {
    weapon.damage.type = "aggravated";
    weapon.baal = true;                       // blood is paid when it hits, see below
    notes.push("Baal's Caress: aggravated; 1 blood per hit.");
  }
  if (actor.getFlag(MODULE_ID, "horridForm") && weapon.kind === "brawl") weapon.damage.bonus += 1;
  return true;
}
```

**Hook points in existing code**
1. `scripts/ui-hooks.js` → `pickWeapon()`: `const all = [...attackWeapons(actor), ...disciplineWeapons(actor)].filter(...)`. Pseudo-weapons are fine: the card stores a `describeWeapon()` snapshot, as it does for the spirit attack.
2. `scripts/card.js` → `startAttack()`: after `const weapon = describeWeapon(item);` call `if (!await prepareDisciplineAttack(actor, item, weapon, notes)) return null;`. The card state keeps the whole `weapon` object, so `state.weapon.baal` survives.
   - **Baal's Caress blood:** in `rollDamage()`, the step that only runs after a hit, add: `if (state.weapon.baal && !state.baalPaid) { await spendBlood(attacker, 1, { force: true }); state.baalPaid = true; state.notes.push("Baal's Caress: 1 blood spent."); }`. If the attacker has no blood left, drop the type back to the weapon's own and note it. Each card is one attack, so this is one blood per hit; multiple targets mean multiple cards.
3. `scripts/actor-data.js` → `soakPlan(actor, hit, …)`:
   - Add `natural = false` to `hit`. (No Feral Claws rule: Garou soak it normally.)
   - Skin of the Adder: `const adder = !!actor.getFlag?.(MODULE_ID, "adder");`. Let Stamina soak aggravated damage when `adder && natural`, and return `diffMod - (adder ? 1 : 0)`.
   - In `card.js` both `soakPlan(...)` calls (around lines 1061 and 1082) get `natural: !!state.weapon.isNatural`.
4. HUD toggles go next to `addEffectHudButtons()` in `ui-hooks.js`: Baal's Caress (Quietus ≥ 4), Skin of the Adder (Serpentis ≥ 3: 1 blood + 1 Willpower) and Horrid Form (Vicissitude ≥ 4: 2 blood). Reuse `blood.js` `addBuff`-style `attribute_buff` items for Horrid Form; `recalcTotals` there needs exporting.

## Decisions from the user
- Disciplines: one item per discipline, plus one power item per level (or per power where a level has several).
- Feral Claws: Garou soak them like Garou claws and bites. No special rule.
- Baal's Caress: spend the blood automatically on each hit.

## Tests to add (scratchpad mocks, same style as `area-test.mjs`)
- Feral Claws: listed only at Protean ≥ 2; first attack spends 1 blood, the second doesn't; a werewolf target soaks with Stamina as usual.
- Baal's Caress: a hit spends 1 blood at the damage step; a miss spends none; with 0 blood the hit isn't aggravated.
- Taste of Death: 3 blood gives 6 aggravated dice with no Strength part.
- Skin of the Adder: soak difficulty 5; Stamina is in the pool against an aggravated bite.
- Horrid Form: three +3 Bonus items on, removed off, +1 brawl damage.
