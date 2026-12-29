# Changelog

## 0.16.2
- Creature forms (Anuran, Dagon and the other Mockery Breed forms) now change the Attributes when ticked, and change them back when unticked, on unlinked tokens too. The system switched the form's bonuses off again right after switching them on.

## 0.16.1
- Creature forms get token icons: tick Anuran or Dagon on an Anurana's sheet and the token shows it. Also for Samsa, Kerasi, War Wolves and Yeren. New setting **Creature form token icons** (on).

## 0.16.0
- Razor Claws preset corrected: +2 damage dice and -1 attack difficulty on claws (it was +1 die and no difficulty change). A Gift whose effects box you edited keeps your numbers; use **Reset to preset** to get the new ones.
- Spur Claws: claw attacks by a character with the Gift offer "Spur Claws: 1 Rage" in the attack dialog. On a hit the claws stay in the target, who has +2 difficulty on attacks and defenses until someone clicks the claws button on their token HUD. A miss keeps the Rage for the next claw attack.
- Gift effects box: new **Attack difficulty** and **Spur Claws attack option** fields.

## 0.15.1
- Soak dialog: with Skin of the Adder on, ticking "Fire or sunlight" now updates the difficulty shown. A difficulty you type in is kept.

## 0.15.0
- V20 combat disciplines: Feral Claws, Tongue of the Asp, Skin of the Adder, Baal's Caress, Taste of Death, Horrid Form and Chiropteran Marauder (wing claws). See the README's "Combat disciplines (V20)".
- Discipline weapons (Feral Claws, Tongue of the Asp, Taste of Death, Wing claws) are listed in the weapon picker when the discipline rating is high enough, without being added to the sheet.
- New token HUD buttons for vampires: Feral Claws (paw), Baal's Caress (skull), Skin of the Adder (dragon), Horrid Form / Chiropteran Marauder (spider).
- Melee weapon sheets have an **Edged** box, used by Baal's Caress.
- Skin of the Adder doesn't lower the soak difficulty of fire or sunlight.
- Fixed: switching any power on or off (Horrid Form, for example) could light the Celerity, Potence or Fortitude token markers. Each marker now follows only its own discipline.
- Node tests in `tests/` (`node --test`), including a check that the scripts use no Foundry v13-only functions.

## 0.14.6
- Fixed: with "Keep character sheets unlocked" on, sheets could stay locked with the lock button hidden, so powers and other items couldn't be edited or deleted.

## 0.14.5
- Imported fomori get the "general" sheet type, so the system no longer asks for one when you open them, and their powers section is switched on. Run the import again to update the ones you have.
- The import notification no longer calls fomori "spirits".
- Chat messages say "1 success" instead of "1 successes".

## 0.14.4
- Area charms (Freeze, Umbraquake): a "Just soak" button on the area card and on each target's card skips the dodge and rolls soak in one click.
- Freeze's area card no longer mentions the spirit's Rage going down.
- The Celerity extra actions message no longer says how much blood is left.

## 0.14.3
- Fixed on Foundry v12: "Import fetishes, rites, fomori" stopped with `foundry.utils.escapeHTML is not a function` (a v13-only function). The same call is fixed in stepping sideways, talens, Celerity extra actions, area charm cards and the Destroy armor button.
- Fomori natural weapons use the sword icon.

Earlier versions: see the [releases page](https://github.com/goatb/wod20-combat-automation/releases).
