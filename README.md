# WoD20 Combat Automation

A Foundry VTT add-on for the **World of Darkness 20th** system (`worldofdarkness` 4.2.12, Foundry v12). Each attack becomes one chat card that moves through the steps of a fight. Every dice pool is read from the actor and the weapon.

> **Status: Phase 1 (0.1.x).** Attack → damage on a single target. Defense, soak, applying damage, Undo and the token-bar fix arrive in later phases.

## Install

1. In Foundry go to **Add-on Modules → Install Module**.
2. Paste this manifest URL and click **Install**:
   `https://github.com/goatb/wod20-combat-automation/releases/latest/download/module.json`
3. Install **socketlib** too; it's required. **Dice So Nice** is optional.
4. Enable the module in your world.

The module doesn't change any system files. The system's own weapon dialogs keep working as before.

## Making an attack

1. Select your token and **target** the enemy (press `T` while hovering over the enemy, or right-click it).
2. Click the **crosshairs** icon in one of these places:
   - on a weapon row of the character sheet's Combat tab;
   - on the token HUD (it asks which weapon if there's more than one);
   - from a macro: `game.modules.get("wod20-combat-automation").api.attack(actor, "Knife")`.
     With no actor, it uses your controlled token. With no weapon name, it asks.
3. A pre-roll dialog shows the filled-in pool, e.g. "Dexterity 3 + Firearms 2 + Accuracy 1 = 6 dice", and the weapon's difficulty. You can change:
   - the dice modifier;
   - the difficulty and the difficulty modifier;
   - offhand (+1 difficulty);
   - Willpower (+1 success; spends 1 temporary Willpower).
4. The card posts the attack roll. On a hit, **Roll damage** appears for the attacker's owner (and the GM). The damage pool is the damage attribute + the weapon bonus + one die per attack success beyond the first. The damage dialog has a **Damage type** dropdown, pre-set from the weapon, for changing the type by hand. The card notes when it was changed.

### Quick rolls (shift-click)
Shift-click skips the pre-roll dialog and rolls with the filled-in values:
- **Shift-click a weapon name** on the sheet. This starts a combat card instead of the system's own dialog; a normal click still opens the system dialog.
- **Shift-click the crosshairs icon** on the sheet or the token HUD. On the HUD, the weapon picker still appears if the character has more than one weapon.
- **Shift-click Roll damage** on the card.

### Where the numbers come from
| Part | Read from |
|---|---|
| Attack pool | weapon attack attribute (`.total`) + ability (or custom secondary ability) + accuracy + wound penalty, plus the system's Bonus-item dice and ability buffs |
| Attack difficulty | weapon difficulty + Bonus-item difficulty modifiers ("varies" weapons default to 6) |
| Damage pool | damage attribute + weapon damage bonus + extra successes; wound penalty only if the system's *use penalty on damage* setting is on |
| Wound penalty | `system.health.damage.woundpenalty`, skipped while the character ignores pain or is in frenzy |

## House rules
Configured in one place: `HOUSE_RULES` in `scripts/config.js`.

- **Non-damage rolls** (attack, dodge, block, soak…):
  - every 10 is **two successes**, no specialty needed;
  - each 1 cancels a success, and **a 1 cancels a 10 first** (the whole 10);
  - a botch is no success dice plus at least one 1. Willpower prevents a botch.
- **Damage rolls:** 1s don't cancel, a 10 is one success, and they never botch.
- A successful attack always does **at least 1 damage**. That point can still be soaked.
- Damage pools are never lower than 1 die (V20).

The system's own dice settings (1s, tens, specialty, exploding dice) are ignored for module rolls. The module still uses the system's **lowest difficulty** and **wound penalty on damage** settings.

## Settings
| Setting | Scope | Default |
|---|---|---|
| Enable combat automation | world | on |
| Show pre-roll dialog | per user | on |
| Auto-roll soak for GM-owned NPCs | world | off (used from Phase 2) |
| Debug logging | per user | off |

## Known limitations (Phase 1)
- Single target only: if several are selected, only the first is used.
- No defense, soak or applying damage yet; the card ends after the damage roll.
- Only the card's author or a GM can advance a card. The socketlib relay comes in Phase 3.
- Specialties have no effect (10s are always doubled on non-damage rolls).
- Changeling chimerical damage is ignored.

See [TESTING.md](TESTING.md) for the manual test checklist.
