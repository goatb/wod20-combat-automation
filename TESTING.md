# Manual test checklist

Tick each case in a test world on Foundry v12.331 with `worldofdarkness` 4.2.12. Run the dice-related cases twice: once with Dice So Nice enabled and once without.

## Phase 1: attack → damage

### Setup
- [ ] The module enables without console errors. `socketlib` is listed as required.
- [ ] Each weapon row on the Combat tab (melee, natural, ranged) shows a crosshairs icon. Clicking the weapon name still opens the system's own dialog.
- [ ] The token HUD shows a crosshairs icon. With 2+ weapons it asks which one; with 1 it goes straight to the dialog.
- [ ] Macro `game.modules.get("wod20-combat-automation").api.attack(null, "Knife")` with a token controlled opens the knife attack.

### Pools and dialog
- [ ] Melee attack: the dialog shows attribute + Melee + accuracy, and the difficulty matches the weapon.
- [ ] Brawl/natural attack (e.g. compendium Strike, Kick, Claw): the pool uses Brawl.
- [ ] Firearms attack: the pool uses Firearms and the damage code shows the weapon's damage.
- [ ] A wounded attacker shows their wound penalty in the pool (e.g. "Hurt 1"). Wound penalty disappears with "ignoring pain" set.
- [ ] Changing the dice modifier, difficulty, difficulty modifier and offhand changes the card's pool and difficulty text.
- [ ] Willpower ticked: 1 temporary Willpower is spent and the card shows "+1 automatic success".
- [ ] Turning off the per-user "Show pre-roll dialog" setting rolls straight away with the filled-in values.
- [ ] Shift-click a weapon **name**: a combat card is posted with no dialog, and the system's dialog does not open. A plain click still opens the system's dialog.
- [ ] Shift-click the sheet crosshairs and the HUD crosshairs: no roll dialog (the HUD still asks which weapon if there are several).
- [ ] Shift-click **Roll damage**: rolls with no dialog, using the weapon's damage type.

### Dice rules (check the die faces on the card)
- [ ] A 10 on the attack counts as 2 successes (green outline).
- [ ] A 1 cancels a 10 first: both dice are struck through and the total drops by 2.
- [ ] No success dice plus a 1 → **Botch** (no damage button).
- [ ] Attack with 0 successes → **Failure**, "The attack missed", no damage button.
- [ ] On the damage roll, 1s are **not** struck through and a 10 counts as 1.
- [ ] Damage roll with 0 successes on a hit → card shows "Health levels: 1" with the minimum-damage note.
- [ ] The damage dialog's **Damage type** dropdown is pre-set from the weapon. Changing it changes the card's damage type and adds a "changed by hand" note.
- [ ] Extra attack successes add damage dice (e.g. 3 attack successes → "Extra successes 2").

### Permissions and roll modes
- [ ] A player attacking an NPC: only that player and the GM see the **Roll damage** button.
- [ ] The GM can click **Roll damage** on a player's card.
- [ ] Blind or private GM roll mode: the card is whispered and Dice So Nice respects it.
- [ ] Dice So Nice animates the attack roll on posting and the damage roll when it's added. Check that no roll animates twice.
- [ ] Without Dice So Nice, the card shows the faces and plays the dice sound.

### Edge cases
- [ ] No target: you get a notice and the card says "No target".
- [ ] Two targets: you get a warning and the first target is used.
- [ ] A weapon with difficulty "varies" defaults to 6 with a note.
- [ ] A weapon with no damage type set is treated as bashing with a note.
- [ ] Attacker on an **unlinked** NPC token: pools come from the token's own actor (change a stat on the token and check).

## Later phases (from the brief; filled in per phase)
- PC vs NPC, NPC vs PC; a player attacking an NPC they don't own (socket relay)
- Mortal vs lethal (armor only), ghoul vs lethal
- Vampire vs bashing (halved after soak), vampire vs aggravated with and without Fortitude
- Garou vs aggravated in breed form and other forms; metis
- Dodge vs melee (difficulty 6) and vs ranged (difficulty 8)
- Block with Melee and with Brawl vs melee, with a changed difficulty; block buttons unavailable vs ranged; Brawl block vs lethal without Fortitude/armor (claws/bites exempt)
- 1s cancelling on a soak roll
- Armor, armor-to-bashing conversion (lethal and bashing only, never aggravated), piercing/AP, armor vs fire/sun, armor-destroyed note
- Token bar updating after damage on a linked PC and an unlinked NPC
- Overflow past Incapacitated (book-style bashing → lethal upgrade, stops at max)
- A hit fully soaked to 0; Undo (unchanged actor and changed actor)
