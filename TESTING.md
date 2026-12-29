# Manual test checklist

Tick each case in a test world on Foundry v12.331 with `worldofdarkness` 4.2.12. Run the dice-related cases twice: once with Dice So Nice enabled and once without.

## Phase 1: attack → damage

Re-test with **Show pre-roll dialog** turned back on.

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
- [ ] No success dice plus a 1 → **Botch** (no damage button). More 1s than successes (e.g. 1, 1, 1, 6, 9) → **Botch**. Equal 1s and successes → Failure.
- [ ] Attack with 0 successes → **Failure**, "The attack missed", no damage button.
- [ ] On the damage roll, 1s are **not** struck through and a 10 counts as 1 with **no** green outline.
- [ ] Damage roll with 0 successes on a hit → card shows "Health levels: 1" with the minimum-damage note.
- [ ] The card's **Damage type** dropdown is pre-set from the weapon. Changing it updates the card and adds a "changed by hand" note. A player who doesn't own the attacker sees it greyed out.
- [ ] Extra attack successes add damage dice (e.g. 3 attack successes → "Extra successes 2").

### Permissions and roll modes
- [ ] A player attacking an NPC: only that player and the GM see the **Roll damage** button.
- [ ] The GM can click **Roll damage** on a player's card.
- [ ] Blind or private GM roll mode, checked from a **second player's** screen: the card doesn't appear in their chat. (Dice So Nice may still animate dice for everyone unless its "hide 3D dice on secret rolls" setting is on.)
- [ ] Dice So Nice animates the attack roll on posting and the damage roll when it's added. Check that no roll animates twice.
- [ ] Without Dice So Nice, the card shows the faces and plays the dice sound.

### Edge cases
- [ ] No target: the card says "No target" and tells the defender to select their token.
- [ ] Two targets: you get a warning, the card notes it, and the first target is used.
- [ ] A weapon with difficulty "varies" defaults to 6 with a note.
- [ ] A weapon with no damage type set is treated as bashing with a note.
- [ ] Attacker on an **unlinked** NPC token: pools come from the token's own actor (change a stat on the token and check).

## Phase 2: defense and soak

### Targeting and relay
- [ ] Alt-click an enemy token you don't own: it becomes targeted. Alt-click again: untargeted. Alt+shift-click adds a second target.
- [ ] Attack with no target: select the defender's token, click **Dodge**: the card picks up that token as the target.
- [ ] Clicking a defense with the attacker's own token selected works, with a notice.
- [ ] GM NPC attacks a player's PC: the player clicks **Dodge** and **Roll soak** on the GM's card and the card updates (relay). With no GM connected, the player gets a notice instead.

### Defense
- [ ] Dodge vs a melee or brawl attack: difficulty 6. Dodge vs a ranged attack: difficulty 8. Pool is Dexterity + Athletics (or Dodge if the sheet shows it).
- [ ] Block buttons don't appear against a ranged attack.
- [ ] Block (Brawl) vs a lethal knife with no Fortitude or armor: refused with a notice. With armor equipped: allowed. Against a claw (natural weapon): allowed.
- [ ] Defense successes ≥ attack successes: "The attack is stopped", no damage button.
- [ ] Defense leaves 2 net successes: the damage pool shows "Extra successes 1".
- [ ] **No defense** works for both the attacker and the defender.
- [ ] Willpower on a defense spends the defender's Willpower.

### Soak (check the pool line and notes on the card)
- [ ] Mortal, no armor, vs lethal: 0 dice, "Stamina can't soak lethal".
- [ ] Mortal with armor vs lethal: armor dice only.
- [ ] Plate (B2 L5 A2) vs a 6-lethal gun: "the hit becomes bashing", soak is Stamina + 2.
- [ ] Same with Armor piercing 2 on the gun's own sheet: stays lethal, armor 3.
- [ ] Armor vs a fire attack with **Fire or sunlight** ticked: no armor dice.
- [ ] Mortal vs aggravated: recorded as lethal; never converted to bashing.
- [ ] Ghoul (Mortal variant) vs lethal: armor + Fortitude only.
- [ ] Vampire vs bashing: halved after soak (note shows "5 → 2"). Vampire vs aggravated: Fortitude only.
- [ ] Werewolf in breed form vs aggravated: no Stamina. In another form: Stamina. Metis in Crinos: Stamina.
- [ ] Rolled damage ≥ 2× armor rating: "would be destroyed" note and a Destroy button. Not changed until clicked; Cancel leaves it; confirm unequips it and adds "(destroyed)" to the name; the button goes away. The wearer's player sees the button too.
- [ ] 1s cancel on a soak roll, and a botched soak counts as 0.
- [ ] **No soak** (GM only) gives the full damage.
- [x] "Auto-roll soak for GM-owned NPCs" on: a damage roll against an NPC no player owns is followed by an automatic soak. If it's skipped, the GM gets a notice saying why.
- [ ] Changing the **Damage type** dropdown before soaking changes the soak (e.g. lethal → bashing for a mortal). The damage and soak dialogs also have the dropdown.
- [ ] The sheet's **equipped** checkbox (before the crosshairs) saves, and the token HUD lists only equipped weapons (all if none are).

## Werewolf bites and claws
- [ ] Werewolf in Homid: Bite and Claw rows are hidden on the sheet and missing from the HUD picker.
- [ ] Glabro, Hispo or Lupus: a claw attack's card shows lethal, with the table-rule note.
- [ ] Crinos: a claw attack stays aggravated.
- [ ] Turn the setting off: rows reappear in Homid and claws stay aggravated in every form.
- [ ] A vampire or mortal with a "Bite" item is unaffected.

## Phase 3: applying damage
- [ ] After soak, **Apply damage** shows for the target's owner and the GM only. Clicking it adds the wounds to the health track; the sheet's health boxes and the token bar update.
- [ ] Linked PC and **unlinked** NPC: both token bars update after Apply.
- [ ] Wound penalty after Apply matches the sheet (e.g. 3 levels → Injured −1), and the next attack from that character shows it.
- [ ] Overflow: 5 bashing on the track + 3 bashing → 6 bashing, 1 lethal, "upgraded" note.
- [ ] Full lethal track + more lethal: track stays at max, "didn't fit" note, Incapacitated note.
- [ ] Hit whose wounds reach the target's Stamina: stunned note.
- [ ] **Undo** right after Apply: track back exactly as before.
- [ ] Apply, then change the target's health by hand, then **Undo**: warning, only this card's wounds removed.
- [ ] After Undo, Apply works again.
- [ ] Edit damage on an **unlinked** NPC's sheet by hand: its token bar now updates.
- [ ] A player applies damage to their own PC on the GM's card (relay).

## Rerolling
- [ ] Right-click a card: "Reroll attack" (and defense/damage/soak once rolled) appear. Rerolling a step clears the later steps and the card continues from there, with a "Rerolled" note.
- [ ] A player sees reroll options only for their own steps.
- [ ] On an applied card, rerolling is refused until Undo.

## Fire modes and ammunition
- [ ] A gun with Burst and Full auto ticked on its sheet shows a **Fire mode** dropdown with only Single, Burst and Full auto.
- [ ] Burst: pool shows "Burst 3", difficulty shows "+1 Burst", ammo drops by 3, card shows "Ammo: 12 → 9".
- [ ] Full auto: +10 dice, +2 difficulty, 10 rounds used. With fewer than 10 loaded: refused.
- [ ] Empty gun: attacking is refused with "Reload it first". Burst with 2 rounds left: refused.
- [ ] Sheet row shows "9/12" and a reload icon; clicking it refills the magazine. Empty shows red.
- [ ] Magazine size 0 or the setting off: nothing tracked, no count shown.
- [ ] Spray at 3 targets with 5 successes: three cards (2, 2 and 1 successes), each with its own defense/damage/soak. With 2 successes: two cards and a "missed" note naming the third.
- [ ] Spray uses 10 rounds; with fewer than 10 loaded it's refused.
- [ ] Shift-click quick roll on a gun: always a single shot.

## 0.5.0
- [ ] Shift-click any weapon name on the sheet (melee, natural, ranged): automated card, no system dialog.
- [ ] Token HUD: plain click lists the last weapon used first (Enter picks it). Shift-click attacks with the last weapon straight away.
- [ ] In combat: second dodge in the same round shows "Defense #2 this round −1", third −2. Next round it resets.
- [ ] Block (Brawl) against a sword: allowed at difficulty 8. Against a punch or claw: difficulty 6.
- [ ] Werewolf in Hispo: bite stays aggravated, claw is lethal.
- [ ] Werewolf in combat: first attack in a round costs nothing; second spends 1 Rage with a card note; past half permanent Rage or at 0 Rage, the card warns.
- [ ] Werewolf (not in breed form) with lethal damage: at the next round a "Regeneration" message rolls Stamina diff 8 and heals 1 lethal on a success. Homid-breed in Homid: no roll. Metis: rolls in any form.
- [ ] Damage filling the track: Unconscious icon on the token. Undo or healing below full: icon removed.
- [ ] Mortal with a full lethal track takes more lethal: skull overlay and "dead" note. Undo removes the skull. Vampire with lethal overflow: torpor note, no skull.

## 0.5.1
- [ ] Soak roll: 1s aren't struck through, a 10 counts once, and it never botches.
- [ ] Vampire with Potence 2 hits with a sword: damage pool shows "Potence 2". Ticking the blood box removes those dice, adds 2 automatic successes and spends 1 blood.
- [ ] Vampire with Celerity 3 dodges: pool shows "Celerity 3".

## 0.5.2
- [ ] Vampire with Celerity 2 fires a gun (Dexterity + Firearms): attack pool shows "Celerity 2". A Strength-based sword attack doesn't.

## 0.6.0
- [ ] Gun attack dialog shows **Range** and **Target's cover**. Long range + good cover: difficulty +4, card shows "+2 Long range +2 Good cover". Melee attacks don't show them.
- [ ] Vampire with Celerity 2: sheet initiative is 2 higher; the system's initiative roll uses it. Turning the setting off and reloading removes it.
- [ ] Vampire token HUD has a droplet button. With 2L: click → 1L, 1 blood spent, whisper. Shift-click heals bashing first. No damage / no blood: notice only.
- [ ] Weapon sheet has a **Silver** checkbox. Silver knife vs a werewolf in Crinos: card says silver, soak is armor only, damage aggravated. Vs a vampire: nothing changes.
- [ ] Mortal Stamina 2 takes 3 wounds in one hit: card says stunned, Stunned icon on token. Next round it stays, the round after it comes off. Undo removes it. A vampire taking 5 isn't stunned.
- [ ] Werewolf in combat: Rage +1 at each new round and when it takes damage (whisper). A PC takes damage: other PC werewolves in the combat gain 1. Never above permanent.
- [ ] Flame button on the HUD: torch / torch heat, "burn this turn" → fire card at the soak step, 1 automatic aggravated level, soak difficulty 5, no armor. Next round another card. Click flame again: fire out, icon off, no more cards.

## 0.7.0
- [ ] 12th-gen vampire in combat (1 blood/turn): heal with blood, then tick Potence blood on a damage roll the same round: asks "over the blood limit". No → nothing spent; Yes → spent. Next round: no question. Out of combat: never asks.
- [ ] Blood buff button on a vampire's HUD: Strength +2 → 2 blood spent, Bonus item "Blood buff: Strength +2", sheet Strength total +2, blood-buff icon on token. Again +1 → item becomes +3.
- [ ] Buff past the generation max (5 at 8th+): warning; with the override box: allowed and no per-turn question.
- [ ] End blood buffs (dialog button): item gone, totals back, icon off. Ending the combat does the same.
- [ ] Switch a Celerity power active on the sheet: Celerity icon on token; off: icon gone. Same for Potence and Fortitude.

## 0.7.1
- [ ] 12th-gen vampire, natural Strength 5: buff +1 → "Blood buff: Strength +1" (scene), Strength 6. +1 more: warning (cap 6).
- [ ] Natural Strength 3 in combat: buff +3 → scene item +2 and "(this round)" item +1, Strength 6. Next round: the this-round item is removed (whisper), Strength 5.

## 0.7.2 (generic enemies)
Place 3 unlinked tokens of one NPC actor and start a combat with them.
- [ ] Damage one: only that token's bar and health change; the actor in the sidebar and the other two don't.
- [ ] Roll NPCs in the tracker: each gets its own initiative. Hurt one to Wounded first: its initiative is 2 lower than the others (formula shows the total).
- [ ] Fire a gun from one token's sheet: only that token's ammo goes down.
- [ ] Unlinked vampire token: blood buff Strength +2 → that token's Strength total +2, the actor in the sidebar unchanged. End buffs → back.
- [ ] Kill one (skull): next round it gets no fire card / regeneration / Rage.
- [ ] Delete a token whose card was applied, then click Undo: warning "target missing", nothing changes on the base actor.
- [ ] Unlinked werewolf token hurt: it gains Rage (not the base actor).

## 0.8.0 (Gifts)
- [ ] Open a Gift named Razor Claws: the effects box shows +2 damage and -1 attack difficulty on "claw" (preset). Toggle the Gift active: a claw attack is at difficulty 5 and its damage pool has a "Razor Claws +2" part; a bite has neither.
- [ ] Change a number in the box: it's saved, "Reset to preset" appears; click it: back to the preset.
- [ ] Resist Pain active on a Wounded werewolf: no wound penalty part on attack, dodge or damage; initiative rating goes back up by the penalty. Toggle off: penalty back.
- [ ] Spirit of the Fray active: initiative rating +10 (Roll Initiative formula shows it).
- [ ] Master of Fire (not active, it's always on): fire card on that werewolf → soak note "fire is soaked as lethal", Stamina in the pool, damage lethal.
- [ ] A Gift with a custom +2 Soak, active: soak pool has its part.

## 0.8.1
- [ ] Hurt werewolf regenerating: a botched Stamina roll just says "No healing this turn", and it rolls again next round.

## 0.8.2
- [ ] Werewolf with permanent Rage 5: three extra attacks in a round spend Rage with no warning; the fourth warns (limit 3).

## 0.9.0 (areas and Obtenebration)
- [ ] Measurement controls: Smoke button, then drag a circle: grey template. Pistol shot from inside to a target outside: "+2 Smoke" on the difficulty. A punch from inside: nothing.
- [ ] Select a Lasombra token, Shroud of Night button, drag a circle: black template, darkness light on it; move/resize the template: the light follows; delete: light gone.
- [ ] Mortal inside the shroud attacks someone outside: "+2 Blind (Shroud of Night)". Someone outside shoots at a target inside: +2. The Lasombra caster attacking inside: no penalty.
- [ ] Mortal inside dodges: dialog note and difficulty +2. Soak inside: "Shroud of Night −2" part on the Stamina.
- [ ] Template config sheet: area effect box with the numbers; "Set caster to selected token"; "Remove area effect". A plain template: Smoke / Shroud / Area effect buttons.
- [ ] Shadow Play toggled active on a vampire: a gun attack at them has "+1 Shadow Play". Strangling shadows status on a mortal: its soak has "Shadow Play −1".
- [ ] Arms of the Abyss on a vampire's sheet: tentacle button on the HUD. Summon: 1 blood, roll card, tentacle tokens next to the vampire, Tentacle weapon on the sheet. Attack with it: pool shows Tentacle Dexterity. Shoot a tentacle: it soaks lethal with the vampire's Stamina (+ Fortitude), not aggravated; 4 levels fill its track. Dismiss: tokens gone.
- [ ] Black Metamorphosis active: the vampire's punch → target's soak has "Black Metamorphosis −2".
- [ ] Tenebrous Form active: a sword hit on the vampire → wounds 0 with the immune note. A fire card → damage applies.

## 0.10.0
- [ ] Modern-era gun and knife sheets: **Armor piercing** field. Set 2, close and reopen: still 2. A Dark Ages weapon shows only the system's own field.
- [ ] Armor sheet: **Ballistic** field by the soak ratings. Vest 2/2/0, ballistic 4: a gun hit (card says Ballistic) soaks with 4 armor dice and wounds as lethal; a knife with 2. Field empty: the lethal rating.
- [ ] Gun with the Ballistic box off: damage is plain lethal.
- [ ] Open any character sheet you own: unlocked, no lock button. As a player with observer rights only: still locked. Setting off: lock works as before.
- [ ] Spirit attacks: pool is Willpower, damage Rage. Dodge and soak: Willpower.
- [ ] Damage applied to a spirit: Essence goes down, health boxes don't change. To 0: discorporates, skull. Undo: Essence and icon back.
- [ ] Spirit with no weapons: HUD attack button rolls "Spirit attack".

## 0.10.1
- [ ] Spirit sheet: Essence fields under the boxes. Max 25: 25 boxes. Current 30: stays at 25. Max down to 12 with current 20: current becomes 12. Refill: current = max.
- [ ] Undo after damage on a full-Essence spirit: back to the maximum, not above.

## 0.11.0
- [ ] Settings → Import spirit charms: compendium "Spirit Charms (W20)" appears with 61 charms. Run again: "0 added, 61 refreshed".
- [ ] Drag Healing onto a spirit: click its name on the sheet: the system's roll dialog uses Gnosis, difficulty 6.
- [ ] Blast on a spirit with a target: burst button on the charm row: Essence -1, card at "Roll damage" with Rage dice, no dodge buttons. Damage, soak and apply work as normal. 0 Essence: warning, no card.
- [ ] Atomic Blast: damage successes doubled (note on the card).
- [ ] Armor: shield button: Essence -2, icon fills in; the spirit's soak dialog shows Armor + Gnosis. Click again: off, soak back to normal.
- [ ] City Tree's Trunk: soak always shows +8.

## 0.12.0
- [ ] Spirit with Freeze: button on the charm row: Rage -1 on the sheet, public area card with the damage successes and "I'm in the area" + "Restore Rage".
- [ ] As a player, select your token, press "I'm in the area": your own card with Dodge / Just soak (no block buttons). Press again: "already has a card".
- [ ] Dodge with 2 successes against 4: card notes 4 → 2, then soak and apply.
- [ ] GM with two NPC tokens selected presses it: two cards. With auto-soak on, taking it soaks automatically.
- [ ] Umbraquake: half Rage rolled, bashing, note about being thrown down.
- [ ] Restore Rage: Rage back up, button gone.

## 0.13.0
- [ ] Settings → Import spirits: progress note, then compendium "Spirits (W20)" with 52 actors; no leftover spirits in the Actors tab.
- [ ] Open The Wendigo from the pack: spirit sheet, Willpower 7, Rage 10, Gnosis 5, Essence 32/32, charms Blast (Ice), Create Wind, Freeze, Materialize, Tracking, Airt Sense, Re-form.
- [ ] Drag it onto a scene twice: two unlinked tokens. Blast and Freeze buttons work from the token sheet.
- [ ] Fenris' War-Avatar: Rage 20 and Willpower 15 kept (not cut to 10).
- [ ] Run the import again: same 52, "52 old copies replaced", a hand-made actor in the pack is untouched.

## 0.14.0
- [ ] Import spirits: 103 in the pack (Umbra and Book of the Wyrm spirits too).
- [ ] Water Elemental, Healing: target a wounded PC, pick Aggravated: Gnosis rolled at 8, PC heals 10 levels worst-first. Again in the same combat: "already healed".
- [ ] Spirit with Materialize (Gnosis 5): pick Gauntlet 9: refused. Pick 4: ghost icon turns to person; an attack now marks its health track, not Essence. Click again: Essence again.
- [ ] Werewolf token HUD: door button. The Gauntlet list starts on 7; pick 6 and roll: card says the difficulty, successes and the crossing time. Open it again: starts on 6. With Mirrorshades active: difficulty 4.
- [ ] Import fetishes, rites, fomori: three compendiums (40, 53, 15).
- [ ] Drag Gaia's Breath to a werewolf: wand button on the gear tab. Spend Gnosis: Gnosis -1, talen gone, chat note.
- [ ] Drag Klaive: attack card Str+2 aggravated; against a werewolf: no Stamina soak (silver).
- [ ] Rite of Binding on a sheet: click rolls Willpower at 7.
- [ ] Enticer from the pack: sheet has its Attributes and Abilities, Claws attack works.
- [ ] Vampire with Celerity 3 in combat: bolt button, take 2: blood -2, two "(Celerity n)" turns at the end of the tracker, Dexterity attacks get only +1 Celerity die this round. Next round: those turns gone.
- [ ] Two vampires with extra actions: the higher initiative's extra turn comes first; all first extra actions before any second ones.

## 0.14.4
- [ ] Celerity extra actions: the chat message doesn't say how much blood is left.
- [ ] Freeze: the area card doesn't mention Rage. Restore Rage shows only for the GM / the spirit's owner.
- [ ] Select a token, press "Just soak" on the area card: its card appears and the soak dialog opens at once. Shift-click: no dialog.
- [ ] Two tokens selected, "Just soak": one soak dialog after the other.
- [ ] "I'm in the area", then "Just soak" on your own card: the soak dialog opens at once.

## 0.14.5
- [ ] Import fetishes, rites, fomori again: "Fomori (Book of the Wyrm): 15 imported (15 old copies replaced)", still 40/53/15.
- [ ] Open Enticer and War Wolf: no "Set sheet type" prompt; Attributes, Abilities, powers and natural weapons show; War Wolf has Rage 8.
- [ ] Stepping sideways with one success says "1 success".

## 0.14.6
- [ ] Open a vampire, a werewolf and a spirit: every power, Gift and Charm row has its edit (pencil) and delete (bin) icons, and both work. No lock button.
- [ ] Turn "Keep character sheets unlocked" off: the lock button is back and locks / unlocks as the system does.
- [ ] A player who can only observe the actor still gets a locked sheet.

## 0.15.0 (V20 combat disciplines)
Use a test vampire with blood 10, Willpower 5, per-turn limit 3, Strength 3, Dexterity 3, Stamina 3, Appearance 3, Athletics 2, Medicine 2, and a mortal and a werewolf (Homid breed) to hit. Add discipline items from the Vampire Disciplines folder and set their ratings.

### Feral Claws (Protean 2)
- [ ] Protean 1: no Feral Claws in the HUD weapon picker and no paw button. Protean 2: both appear.
- [ ] Attack with Feral Claws: blood 10 → 9, card notes "1 blood, the claws are out for the scene", damage Strength + 1 aggravated (+ Potence dice if any).
- [ ] Attack again on the same scene: no blood spent, "already out this scene".
- [ ] Against the werewolf in Crinos: the soak pool has Stamina. In Homid (breed form): no Stamina, as for any aggravated hit.
- [ ] Paw button: "retracts the Feral Claws". Next attack pays 1 blood again. Paw button with claws in: grows them (1 blood, chat note).
- [ ] Grow them in a combat, delete the combat: the paw button is off again.
- [ ] A vampire with a weapon item named "Feral Claws" on the sheet: only one Feral Claws in the picker; using it costs 1 blood the first time.

### Tongue of the Asp (Serpentis 2)
- [ ] Tongue of the Asp in the picker: Dexterity + Brawl at difficulty 6, Strength aggravated; card note about drinking next turn. No blood spent.

### Skin of the Adder (Serpentis 3)
- [ ] Dragon button: blood −1, Willpower −1, Appearance shows 1 on the sheet, chat note. With no Willpower: warning, nothing spent.
- [ ] Hit the vampire with a natural aggravated weapon (Bite): soak dialog difficulty 5, pool has Stamina, notes for both. With "Fire or sunlight" ticked: no Stamina, and the soak difficulty is 6 again.
- [ ] Hit it with a lethal knife: soak difficulty 5.
- [ ] The vampire's own Bite: damage +1, note on the card.
- [ ] Dragon button again: Appearance back to 3, soak difficulty back to 6.

### Baal's Caress (Quietus 4)
- [ ] Skull button on: chat note, no blood spent. Knife attack card: damage type Aggravated, note "1 blood is used if it hits".
- [ ] Hit, Roll damage: blood −1, note "1 blood used". Reroll the damage (right-click): no more blood.
- [ ] Miss (or a dodge that takes all successes): no blood spent.
- [ ] Blood 0: Roll damage gives "no blood left, so the hit does lethal damage"; the soak is lethal.
- [ ] Club (bashing): stays bashing, no note. Tick **Edged** on the club's sheet: now aggravated. Feral Claws: no Baal note and only their own blood point.
- [ ] Skull button off: knife back to lethal.

### Taste of Death (Quietus 5)
- [ ] Taste of Death in the picker: attack dialog shows Stamina + Athletics at difficulty 6, a range field ("range 30 ft / 9 m" for Strength 3, Potence 0) and the blood field.
- [ ] Spit 3: blood −3, damage pool 6 dice (+ extra successes), no Strength or Potence part, aggravated.
- [ ] In combat with 1 blood already spent this turn, spit 3: the per-turn limit asks; No cancels the attack with nothing spent.
- [ ] Shift-click: 1 blood, 2 dice.

### Horrid Form and Chiropteran Marauder (Vicissitude 4 / 6)
- [ ] Vicissitude 4: spider button, dialog offers Horrid Form (2 blood) only. Take it: blood −2; sheet shows Strength/Dexterity/Stamina +3 and Charisma/Manipulation/Appearance 0 (Bonus items named "Horrid Form: …").
- [ ] Brawl attack (fist, claws): damage +1 with a note. Knife: no +1.
- [ ] Spider button → End the form: Bonus items gone, every Attribute exactly as before (check one with a blood buff on as well).
- [ ] Same on an unlinked (generic enemy) token: totals go up and come back exactly.
- [ ] Vicissitude 6: dialog also offers Chiropteran Marauder (3 blood). After it: no Wing claws in the picker until **Extend wing claws** succeeds (Strength 6 + Medicine 2 = 8 dice at 6, chat card with dice). Then Wing claws: Strength + 2 aggravated, no +1 brawl bonus.
- [ ] End the Marauder: Wing claws gone from the picker, Attributes back.

### Token markers
- [ ] Celerity and Fortitude ticked active on the sheet, their markers removed from the token by hand. Horrid Form on and off, from the HUD and with the sheet's checkbox: neither marker appears.
- [ ] Tick and untick Celerity itself: its marker comes and goes, Fortitude's doesn't change.

### Unchanged
- [ ] A vampire without these disciplines: no new HUD buttons; knife, Potence, Celerity and Fortitude attacks and soaks are as before.
- [ ] No console errors on Foundry v12 for any of the above.

## 0.15.1
- [ ] Skin of the Adder on, soak dialog: tick "Fire or sunlight" and the difficulty goes 5 → 6; untick it and it goes back to 5. Type 7 first: it stays 7.

## 0.16.0 (Razor Claws, Spur Claws)
- [ ] Werewolf with Spur Claws, in Crinos: the claw attack dialog has a "Spur Claws: 1 Rage" box; the bite dialog doesn't.
- [ ] Tick it and miss: 1 Rage gone. The next claw attack has the box ticked ("Rage already paid") and costs nothing.
- [ ] Hit and roll damage: the card says the claws are stuck, the target's token has the claws icon, and its next attack and dodge are at +2.
- [ ] Token HUD of the target: click the claws button: icon and +2 gone, chat note posted.
- [ ] As a player who doesn't own the target (GM connected): the target is still marked.
- [ ] Reroll the defense so the attack misses: the mark comes off and the Rage counts as paid.

## 0.16.1 (Creature forms)
- [ ] Anurana (Creature) with a token on the scene: tick "Shapechange - Dagon" on the sheet: the token gets the Dagon icon. Untick it: gone. Same for Anuran.
- [ ] Tick another power, such as Frog Tongue: no form icon.
- [ ] An unlinked copy of the token: only that token gets the icon.
- [ ] A Garou changing form still gets only the system's own marker.

## 0.16.2 (Creature form bonuses)
- [ ] Anurana, linked token: tick Shapechange - Dagon: Strength, Dexterity and Stamina +2 and Appearance 0 within a few seconds, and still so 15 seconds later. Untick: back to normal, and still so 15 seconds later.
- [ ] The same on an unlinked token; the actor in the sidebar doesn't change.
- [ ] Tick and untick Dagon five times quickly: stats and token icon end up matching the checkbox.
- [ ] With two GMs connected: the same results.
- [ ] Frog Tongue's roll dialog uses the higher Dexterity in Dagon.
