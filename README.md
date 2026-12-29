# WoD20 Combat Automation

A Foundry VTT add-on for the **World of Darkness 20th** system (`worldofdarkness` 4.2.12, Foundry v12). Each attack becomes one chat card that moves through the steps of a fight. Every dice pool is read from the actor and the weapon.

> **Status: 0.4.x.** Attack → defense → damage → soak → apply to the health track, with Undo. Fire modes, ammunition and spray across several targets.

## Install

1. In Foundry go to **Add-on Modules → Install Module**.
2. Paste this manifest URL and click **Install**:
   `https://github.com/goatb/wod20-combat-automation/releases/latest/download/module.json`
3. Install **socketlib** too; it's required. **Dice So Nice** is optional.
4. Enable the module in your world.

The module doesn't change any system files. The system's own weapon dialogs keep working as before.

## Making an attack

1. Select your token. Targeting the enemy is optional:
   - **Alt-click** a token to target it (alt+shift-click adds more targets), or use Foundry's `T` key.
   - Without a target, the defender selects their own token and clicks a defense button on the card.
2. Start the attack in one of these ways:
   - **Shift-click the weapon name** on the character sheet's Combat tab: rolls at once with no dialog.
   - Click the small **crosshairs icon** at the right-hand end of a weapon row (next to the chat, edit and delete icons): opens the pre-roll dialog.
   - Right-click your token to open the **token HUD** and click the crosshairs icon in the left column. It asks which weapon if there's more than one, listing only weapons ticked as **equipped** (the checkbox just before the crosshairs on the sheet). If none are equipped, it lists them all.
   - From a macro: `game.modules.get("wod20-combat-automation").api.attack(actor, "Knife")`. With no actor, it uses your controlled token. With no weapon name, it asks.
3. The pre-roll dialog shows the filled-in pool, e.g. "Dexterity 3 + Firearms 2 + Accuracy 1 = 6 dice". You can change the dice modifier, difficulty, difficulty modifier, offhand (+1 difficulty) and Willpower (+1 success). **Armor piercing** comes from the weapon's own sheet; raise it there for AP ammo. (The system only shows that field on Dark Ages weapons, so the module adds it to the rest.)
   - Ranged weapons also get **Range** (point blank −2, short −1, normal, long +2 difficulty) and **Target's cover** (light +1, good +2, superior +3, V20 p. 278) dropdowns. Armor's Dexterity penalty is already part of Dexterity on the system's sheet.
4. On a hit, the card offers the defender **Dodge**, **Block (Brawl)** and **Block (Melee)** (blocks only against close combat), and **No defense**. Defense successes subtract from the attack's.
   - Block (Brawl) against a melee weapon is allowed at difficulty 8 (table rule, world setting).
   - In combat, each defense after the first in a round loses one more die ("Defense #2 this round −1").
5. If successes remain, **Roll damage** appears for the attacker: damage attribute + weapon bonus + one die per remaining success beyond the first.
6. **Roll soak** appears for the defender. The card then shows the wounds taken.
7. **Apply damage** appears for the target's owner (and the GM): clicking it approves the wounds and writes them to the health track. The card shows the track before and after, e.g. "B 0 → 0 · L 1 → 4 · A 0 → 0", and the new wound level.
8. The GM gets an **Undo** button on applied cards.

### Fire modes and ammunition
Ranged weapons offer the fire modes ticked on their own sheet (Burst, Full auto, Spray) in the attack dialog's **Fire mode** dropdown. Shift-click quick rolls are always a single shot.

| Mode | Dice | Difficulty | Rounds |
|---|---|---|---|
| Single shot | — | — | 1 |
| Burst | +3 | +1 | 3 |
| Full auto | +10 | +2 | 10 |
| Spray | +10 | +2 | 10 |

The numbers are the ones the system's own weapon dialog uses; change them in `FIRE_MODES` in `scripts/config.js`.

- **Ammunition** (world setting, on by default): a ranged weapon with a magazine size (the system's "Clip" field) uses up its loaded rounds. The sheet shows "loaded/magazine" next to the weapon with a **Reload** button. An empty weapon can't fire; a burst needs 3 rounds, full auto and spray 10. Weapons with magazine size 0 aren't tracked.
- **Spray at several targets:** target them all, then pick Spray. One roll is made. Each target gets one success until the successes run out (targets past that are missed), and any extra successes are dealt round-robin. Each target hit gets its own card for defense, damage and soak. Spray cards can't reroll the attack.

### Applying damage
- Wounds go on the track one level at a time. Once the track is full, overflow is book style: bashing or lethal upgrades a bashing wound to lethal, aggravated upgrades a bashing (else lethal) wound to aggravated. When nothing is left to upgrade, extra damage is dropped and the card says so.
- A full track is noted as Incapacitated; the GM decides torpor or death.
- If one hit's wounds reach the target's Stamina, the card notes the target is stunned (W20 p. 292).
- **Undo** (GM): if the target's damage is still what this card left, the track is restored exactly. If something changed it since, only this card's wounds are taken off (never below 0) and the GM is warned. After Undo the damage can be applied again.
- The token bar and wound penalty are written in the same update. The module also recalculates them after any other health change, including on unlinked tokens, which the system skips.

### Rerolling
Right-click a combat card in the chat log for **Reroll attack / defense / damage / soak**. The step is rolled again with the same pool, difficulty and Willpower (not spent again), and every later step is cleared so the card continues from there. Only whoever could roll that step (or the GM) sees the option. Undo applied damage before rerolling.

The damage type can be changed by hand from the hit until soak: in the **Damage type** dropdown on the card, or in the damage and soak dialogs. Soak uses the type shown on the card.

### Quick rolls (shift-click)
Shift-click skips the pre-roll dialog and rolls with the filled-in values. It works on any weapon name on the sheet, both crosshairs icons, and every button on the card. On the token HUD, shift-click reuses the last weapon that character attacked with; a plain click lists that weapon first. If the per-user **Show pre-roll dialog** setting is off, every click rolls straight away.

### Who can click what
| Button | Who |
|---|---|
| Roll damage, Damage type | the attacker's owner and the GM |
| Dodge, Block, Roll soak, Apply damage | the target's owner and the GM; anyone with their own token selected when the card has no target |
| Undo | GM only |
| No defense | attacker or defender |
| No soak | GM only |

With a private or blind GM roll, the card is also whispered to the **target's owners**, so they can defend and soak; other players don't see it. A hidden attack with no target can't reach a defender, so target first.

A player can press buttons on a card posted by someone else (e.g. dodging the GM's NPC). The GM's client writes the update through socketlib, so **a GM must be connected**.

### Where the numbers come from
| Part | Read from |
|---|---|
| Attack pool | weapon attack attribute (`.total`) + ability (or custom secondary ability) + accuracy + wound penalty, plus the system's Bonus-item dice and ability buffs |
| Attack difficulty | weapon difficulty + Bonus-item difficulty modifiers ("varies" weapons default to 6) |
| Damage pool | damage attribute + weapon damage bonus + extra successes; wound penalty only if the system's *use penalty on damage* setting is on |
| Dodge pool | Dexterity + Dodge if the sheet shows Dodge, else Athletics (V20) + wound penalty |
| Block pools | Dexterity + Brawl, or Dexterity + Melee, + wound penalty |
| Soak pool | see Soak rules below |
| Wound penalty | `system.health.damage.woundpenalty`, skipped while the character ignores pain or is in frenzy |

## House rules
Configured in one place: `HOUSE_RULES` in `scripts/config.js`.

- **Non-damage rolls** (attack, dodge, block, soak…):
  - every 10 is **two successes**, no specialty needed;
  - each 1 cancels a success, and **a 1 cancels a 10 first** (the whole 10);
  - a **botch** is 0 successes with at least one 1 left over after cancelling (e.g. three 1s against two successes). Willpower prevents a botch.
- **Damage and soak rolls:** 1s don't cancel, a 10 is one success, and they never botch.
- A successful attack always does **at least 1 damage**. That point can still be soaked.
- Damage pools are never lower than 1 die (V20).

The system's own dice settings (1s, tens, specialty, exploding dice) are ignored for module rolls. The module still uses the system's **lowest difficulty** and **wound penalty on damage** settings.

## Soak rules
The module builds the soak pool itself from Stamina, Fortitude, soak Bonus items and equipped armor (for werewolves, only armor that fits the current form). It doesn't use the system's single combined soak number.

- **Stamina** soaks the damage types the character's sheet allows (system settings: e.g. mortals bashing only, vampires bashing and lethal).
- **Werewolves and other shifters** can't soak aggravated damage with Stamina in their breed form (homid → Homid, lupus → Lupus, metis → Crinos). Metis can soak it in any form.
- **Fortitude** (a discipline Power item named "Fortitude") adds to soak against all three types.
- **Armor** adds its rating for the damage type. Armor piercing lowers only the armor part. The soak dialog has a **Fire or sunlight** box: armor doesn't protect against those.
- **Armor-to-bashing house rule:** if the armor's lethal rating (after piercing) + 1 reaches the weapon's damage rating, a lethal hit becomes bashing. Never applies to aggravated damage.
- **Aggravated damage against humans** (Mortal, Mage, Hunter actors) is recorded as lethal.
- **Vampires** halve bashing damage (round down) after soak.
- Armor whose rating is at most half the rolled damage gets a **Destroy (armor)** button on the card after the soak. The GM or the wearer clicks it and confirms. The armor is then unequipped and renamed "(destroyed)". It stays on the sheet, so you can undo it by hand. Nothing happens unless someone clicks.
- **Ballistic** is its own damage type and armor rating. Armor has a **Ballistic** field next to bashing, lethal and aggravated, so a vest can be 2 / 2 / 4 ballistic; left empty, the lethal rating is used. Lethal ranged weapons that roll Firearms do ballistic damage (the **Ballistic** box on the weapon's sheet overrides that). Armor stops it with the ballistic rating, armor piercing and the armor-to-bashing rule included; Stamina soaks it like lethal, and what gets through is lethal.
- A botched defense counts as a failure; the GM decides anything worse.

## Disciplines
Found by name on the character's discipline Power items.
- **Potence** (V20): adds a die per dot to the damage of Strength-based melee and brawl attacks. The damage dialog can spend 1 blood to make them automatic successes instead.
- **Celerity** (V20): adds a die per dot to Dodge and Block rolls and to Dexterity-based attacks (any weapon whose attack attribute is Dexterity).
- **Celerity extra actions** (V20 p. 150): in combat, the token HUD's **bolt** button spends 1 blood per extra action, up to the Celerity rating per turn. This can go past the per-turn blood limit and isn't counted against it. Each action becomes its own turn at the end of the tracker, named "(Celerity 1)", "(Celerity 2)" and so on. Everyone's first extra action comes before anyone's second, and higher initiative goes first. The turns are removed when the round ends. Dots used for actions don't add dice to Dexterity rolls that round.
- **Fortitude:** adds to soak against all damage types.
- **Celerity on initiative** (V20 p. 271, world setting): each dot adds 1 to the initiative rating shown on the sheet and used by the system's initiative roll.
- **Blood per turn:** every blood point the module spends (Potence, healing, blood buff) counts toward the character's per-turn limit from the sheet (set by generation). In combat, going over asks for confirmation and you can go ahead anyway; out of combat there's no limit. World setting.
- **Blood buff:** the HUD's blood-drop-plus button spends blood to raise Strength, Dexterity or Stamina by 1 per point for the scene (V20). It's stored as a system Bonus item ("Blood buff: Strength +2"), so the sheet, the system's rolls and the module's pools all use it, and buying more adds to it. Capped at one dot over the generation maximum (V20 p. 268, never above 10). Table rule: if the natural rating is already at the maximum, that extra dot lasts the scene; otherwise it lasts only the current round (a separate "(this round)" Bonus item, removed when the next round starts, with a whisper). The override box allows going past the cap and skips the per-turn check. The same dialog has **End blood buffs**; they also end when the combat is deleted (world setting). Unlinked tokens get their totals adjusted directly.
- **Discipline icons:** while Celerity, Potence or Fortitude (the discipline or any of its powers) is switched active on the sheet, the token shows that discipline's icon (each icon follows only its own discipline); a blood buff shows the blood-buff icon. World setting.
- **Healing with blood:** vampires and ghouls get a **droplet** button on the token HUD: 1 blood heals 1 lethal level (shift-click: bashing first). The result is whispered to the GM and the owner.

### Combat disciplines (V20)
These go by the discipline's rating on its discipline Power item (e.g. "Protean" at 2 or more), like Celerity and Potence. The power items ("[2] Feral Claws") don't need to be on the sheet. The token HUD buttons only show for vampires and ghouls with blood.

- **Feral Claws** (Protean 2, V20 p. 199): the weapon picker lists **Feral Claws**, Strength + 1 aggravated, brawl. The first attack with them spends 1 blood; after that they're out for the scene. The module treats the scene as over when the claws are retracted (the **paw** button on the token HUD, which also grows them without attacking), when the combat they were grown in ends, or when they're used on another Foundry scene. Werewolves soak them like any other claws (table decision: the book says other supernaturals can't soak them without Fortitude). A weapon item named "Feral Claws" on the sheet gets the same rules, and then no second one is listed.
- **Tongue of the Asp** (Serpentis 2, p. 209): a weapon in the picker, Strength aggravated at difficulty 6. The card notes that a wound lets the vampire drink next turn.
- **Skin of the Adder** (Serpentis 3, p. 209): the HUD's **dragon** button spends 1 blood and 1 Willpower. While it's on, soak difficulty is at most 5 (fire and sunlight keep their own difficulty), Stamina soaks aggravated damage from claws, fangs and other natural weapons (not with **Fire or sunlight** ticked), a bite or fang attack gets +1 damage die, and Appearance drops to 1 (a Bonus item, removed when it ends). Click again to end it.
- **Baal's Caress** (Quietus 4, p. 204): the HUD's **skull** button switches it on or off; switching costs nothing. While it's on, bladed melee attacks do aggravated damage. The blood is paid at the damage step, so only a hit pays: 1 blood per card, not again on a reroll. With no blood left, the hit does the weapon's own damage type and the card says so. A weapon is bladed when its sheet's **Edged** box is ticked; left alone, lethal melee weapons and natural weapons named claw, talon or nail count. Weapons that already do aggravated damage (Feral Claws) don't use it.
- **Taste of Death** (Quietus 5, p. 205): a ranged weapon in the picker, Stamina + Athletics at difficulty 6. The attack dialog asks how much blood to spit (shift-click: 1) and shows the range, 10 ft per dot of Strength + Potence. Each blood point is 2 aggravated damage dice, with no Strength. The per-turn blood limit applies.
- **Horrid Form** (Vicissitude 4, p. 242): the HUD's **spider** button, 2 blood: Strength, Dexterity and Stamina +3 and Charisma, Manipulation and Appearance to 0, as Bonus items, plus +1 damage on brawl attacks. Ending it (same button) deletes the Bonus items, so every Attribute goes back to exactly what it was. Social 0 doesn't apply when dealing with others in Horrid Form: adjust by hand.
- **Chiropteran Marauder** (Vicissitude 6, p. 242): the same button offers it for 3 blood, with all of Horrid Form's effects. **Extend wing claws** rolls Strength + Medicine (difficulty 6); on a success, **Wing claws** (Strength + 2 aggravated) appear in the weapon picker until the form ends. The +1 brawl damage doesn't apply to the wing claws. Flight isn't automated.
- Not automated: Bonecraft, Cauldron of Blood and Lure of Flames (use the system's rolls and apply damage by hand).

## Area effects: smoke and Shroud of Night
The **Measurement** controls have two extra buttons, **Smoke** and **Shroud of Night**. Click one, then drag out a template (circle, cone or rectangle) as usual; move, resize or delete it like any template. For Shroud of Night, select the caster's token first. Any template can also be made an area effect, or edited, from its config sheet (double-click it), where the numbers are editable.

A token is inside when its center is inside the template. On every attack and defense the module checks both tokens:
- **Smoke:** +2 difficulty to firearms fired into or out of it.
- **Shroud of Night** (V20 p. 189): anyone inside is blind, even with Heightened Senses, Eyes of the Beast or Tongue of the Asp: +2 difficulty to attacks (melee and firearms) and to dodge and block, into, out of or within the cloud (Blind Fighting, p. 274). Those inside also lose 2 dice from Stamina pools: soak and werewolf regeneration. The caster sees through it and isn't smothered; so does a vampire in Black Metamorphosis.
- Blinding circles get a **darkness light** that follows the template, so the cloud really hides what's inside (world setting). Foundry can't let the caster see through that light.

## Obtenebration
Powers are found by name on the discipline power items (or by level under a discipline named Obtenebration). "Active" is the power's toggle on the sheet.
- **Shadow Play:** active on the vampire: +1 difficulty to ranged attacks against them. To strangle a target instead, give the target the **Strangling shadows** status (token HUD): −1 die on its Stamina pools.
- **Shroud of Night:** the area effect above.
- **Arms of the Abyss:** a tentacle button on the vampire's token HUD. **Summon** spends 1 blood, rolls Manipulation + Occult (difficulty 7) and places one tentacle token per success next to the vampire. It also adds a **Tentacle** weapon to the vampire's sheet: attacks roll tentacle Dexterity (Obtenebration + Celerity) + Brawl and do tentacle Strength (Obtenebration + Potence) + 1 lethal. Tentacle tokens have 4 health levels and soak bashing and lethal with the vampire's Stamina + Fortitude, aggravated not at all; hit them with normal attacks. **Dismiss tentacles** removes them. Blood spent to raise one tentacle's Strength or Dexterity isn't tracked: use the attack dialog's modifier.
- **Black Metamorphosis:** active: the vampire's brawl hits (tentacles, claws, fists) take 2 dice off the target's soak for that attack, and the vampire sees through Shroud of Night. For the extra tentacle attack, give the sheet a natural brawl weapon.
- **Tenebrous Form:** active: physical attacks against the vampire do no damage; only fire and sunlight (the soak dialog's Fire or sunlight box, or a fire card) hurt. The vampire's own attacks get a warning. To envelop someone, place a Shroud of Night with the vampire as caster.

The Stamina penalties don't add up: Shadow Play (1), Shroud of Night (2) and Black Metamorphosis (2) take the biggest. A non-vampire smothered to 0 Stamina gets an asphyxiation note on the soak.

## Spirits
Spirit sheets (Creature, variant Spirit) have no attributes, abilities or health levels, so the module uses their own traits:
- **Attack, dodge and block:** Willpower, with no ability. A weapon's accuracy and difficulty still count.
- **Damage:** Rage where the weapon says Strength, plus the weapon's bonus and extra successes.
- **Soak:** Willpower against everything, plus any equipped armor.
- **Essence:** the spirit's sheet gets **current / maximum** number fields under the Essence boxes, so Essence can be set anywhere from 1 to 50 (the system's sheet stops at 10). The boxes follow the maximum. **Refill** sets current to the maximum.
- **Damage taken:** each level takes 1 Essence (world setting; off puts it on the health track). At 0 the spirit discorporates and gets the skull. No wound penalties. Undo gives the Essence back.
- A spirit with no weapons gets a plain **Spirit attack** from the token HUD: Willpower to hit, Rage lethal damage. Change the damage type on the card if it should be something else.

### Spirit charms
**Game Settings → Configure Settings → WoD20 Combat Automation → Import spirit charms** (GM) builds a world compendium, **Spirit Charms (W20)**, with 61 charms from W20 (pp. 366–368, 450–452), the Umbra book and Book of the Wyrm. Drag them onto spirits. Each has its roll (Rage, Gnosis or Willpower and a difficulty) set for the system's own charm roll, its Essence cost, and a short summary in this module's words with the book page. Where the book gives a range ("3 to 9") or the target's Willpower, the difficulty is set to 6 and the summary says to set it in the roll dialog. Running the import again refreshes those charms (your edits to them are overwritten) and leaves anything else in the pack alone.

Automated on the spirit's sheet (charm rows get a button beside the chat icon):
- **Blast**: spend 1 Essence, then a card that starts at the damage roll: Rage, aggravated, no attack roll and no dodge. **Atomic Blast** counts each success twice.
- **Armor**: spend 2 Essence to turn it on: soak + Gnosis until you turn it off. **City Tree's Trunk** always adds 8 soak dice, and its button adds Gnosis the same way.

- **Freeze** and **Umbraquake** (area): the button rolls the damage once (Freeze: the spirit's Rage drops by 1 for the scene, and the new Rage is rolled, aggravated; Umbraquake: half Rage, bashing) and posts an area card. Nothing goes on the map. Everyone caught in it selects their token and presses **I'm in the area**: that posts their own card, where they **Dodge** (each success takes one off the damage), then soak and apply as usual. **Just soak**, on both cards, skips the dodge and rolls soak in the same click. Each token can enter once. The card doesn't mention Freeze lowering the spirit's Rage; the GM (or the spirit's owner) gets a **Restore Rage** button on it for the end of the scene.

Charms made by hand with those names work too. The others are rolled with the system's own charm roll (click the name) and applied by hand.

### Spirit compendium
**Import spirits** (same settings page, GM) builds a world Actor compendium, **Spirits (W20)**, with 103 spirits:
- **W20 core** (52; pp. 182, 368–371, 441–453): animal spirits, the Wendigo, the Wild Hunt, elementals, sample Banes, and the Weaver and Wyld spirits.
- **W20 Umbra: The Velvet Shadow** (41; pp. 122–139): City Tree, Flame War, Gridlock Beetle, Murica and the rest.
- **Book of the Wyrm** (10; pp. 146–154): Abliphet, Nihilach, Shattered Hart and others.

Each is a Creature set to the spirit variant, with Willpower, Rage, Gnosis and Essence filled in and its Charms on the sheet, taken from the charm list above, so Blast, Armor, Freeze, Healing, Materialize and the rest are automated. Charms the book gives only to one spirit are added with a one-line summary. Where the book gives an Essence range, the spirit gets the low end and its notes give the range. Tokens are unlinked. The import takes a few seconds per spirit. Running it again replaces those spirits and leaves anything else in the pack alone.

### Healing and Materialize
- **Healing:** a hand-and-heart button on the charm row. Target the tokens to heal, pick lethal (difficulty 6) or aggravated (difficulty 8), and the spirit rolls Gnosis. On a success each target heals as many health levels as the spirit's Gnosis, worst wounds first. In combat, a target already healed by that charm is skipped (once per scene). Spirits can't be healed this way.
- **Materialize:** a ghost button on the charm row. It asks for the Gauntlet (starting on the last one used) and refuses if the spirit's Gnosis is below it. While it's on, the spirit takes damage on its health levels instead of its Essence. Click again to go back.

## Fetishes, talens, rites and fomori
**Import fetishes, rites, fomori** (settings, GM) builds three world compendiums. Running it again refreshes those entries.
- **Fetishes & Talens (W20)** (pp. 221–229): 31 fetishes and 9 talens, each with its level, Gnosis and a short summary.
  - The system's fetish roll activates fetishes: Gnosis against the fetish's Gnosis.
  - Weapon fetishes (Klaive, Grand Klaive, Ironhammer, Jarlhammer, Labrys, Fang Dagger, D'siah, Sun Whip, Dagger of Retribution) come as melee weapons with their damage. Klaives and Jarlhammers have the Silver box ticked.
  - **Talens** get a wand button on the gear tab. Roll Gnosis against the talen's Gnosis, or spend a Gnosis point to activate it automatically. On success the talen is used up and deleted from the sheet.
  - **Mirrorshades**, switched active, takes 2 off the Gauntlet when stepping sideways.
- **Rites (W20)** (pp. 202–220): 53 rites with their category, level, and the roll from the book's rites chart or the rite's own text (e.g. Rite of Binding: Willpower; Rite of the Fetish: Wits + Rituals at 10). Click the rite on the sheet to roll it with the system's own rite roll. Where the difficulty depends on the situation (a spirit's Rage, the caern's level), it's set to 7 and the description says what it should be; adjust it in the roll dialog. Minor rites have no roll.
- **Fomori (Book of the Wyrm)** (pp. 130–176): 15 entries.
  - **Fomori**: Enticer, Flesh Pack alpha and beta, Freakfoot, Hollow Man, Normalite, Shadowfiend, Son of Typhon, Toad.
  - **Wyrm beasts**: Thunderwyrm, Heart Eater, Skull Pig, Bloodbat, War Wolf, Inquisitor.
  - Each comes with its Attributes, Abilities, Willpower (and Rage or Gnosis where given), its powers as Power items with short summaries, and its natural attacks as weapons (e.g. Claws and Fangs: Strength + 1 aggravated).

## Stepping sideways
Werewolves and other characters with Gnosis get a **door** button on the token HUD. It rolls Gnosis against the Gauntlet and posts how long the crossing takes (W20 p. 310):
- **Botch:** caught in the Gauntlet.
- **Failure:** wait an hour.
- **1 success:** 5 minutes. **2:** 30 seconds. **3 or more:** instantly.

Pick the Gauntlet (difficulty 2–10) in the dialog. The book's places are listed beside the values (science lab 9 down to the greatest caerns 2). It starts on the last one you used (7 the first time). An active Mirrorshades fetish lowers it by 2.


## Unlocked sheets
Character sheets stay unlocked for anyone who can edit them, and the lock button is hidden (world setting, on by default). Item sheets keep their lock, which only covers the description and the bonus list.

## Silver
Tick **Silver** on a melee or ranged weapon's sheet (silver blades, silver bullets). Against a Werewolf actor the damage becomes aggravated, and Stamina can't soak it in any form (W20 p. 256); armor still counts. Other targets aren't affected.

## Fire
The **flame** button on the token HUD sets a character on fire: pick the size (torch 1, bonfire 2, inferno 3 levels per turn) and heat (soak difficulty 3 to 10, V20 p. 297). A fire card is posted for that character right away (optional) and at the start of every combat round, starting at the soak step with the levels as automatic damage: aggravated (lethal on humans), no armor, vampires soak with Fortitude only. Click the flame again to put the fire out.

## Stun (mortals and ghouls)
Table rule, world setting: a Mortal actor (ghouls included) that takes more wounds than its Stamina from one hit is stunned and loses its next turn. The card says so, the token gets the **Stunned** icon, and the icon comes off when the round after next starts (or when the combat ends). Undo removes it.

## Werewolves (each can be turned off)
- **Bites and claws** (melee weapons whose names contain "bite" or "claw"; the list is a world setting): hidden on the sheet and the token HUD in **Homid** form. They do **lethal** instead of aggravated except bites in **Crinos and Hispo** and claws in **Crinos**. The card notes it, and the damage type dropdown can still override it. The forms are in `NATURAL_AGG_FORMS` in `scripts/config.js`.
- **Rage for extra attacks:** in combat, each attack after the first in a round spends 1 Rage, up to half the werewolf's permanent Rage per round, rounded up (W20 p. 266). With no Rage or past the limit, the attack still rolls and the card warns.
- **Regeneration:** at each new combat round, werewolf combatants with bashing or lethal damage roll Stamina at difficulty 8 and heal their worst level on a success (W20 p. 256). Not in breed form, except metis. A botch is just a failure (table rule). The result is whispered to the GM and the owner.
- **Rage gain** (table rule): werewolf combatants gain 1 Rage at each new round and whenever they take damage. Player-owned werewolves in the combat also gain 1 when another player character takes damage (packmates). Never above permanent Rage; whispered to the GM and the owners. Undo doesn't take it back.

## Gifts
A Gift's item sheet has a **Combat automation effects** box: extra damage dice and an attack difficulty change (on natural weapons, or on weapons whose names you list), extra soak dice, an initiative bonus, **Ignore wound penalties** and **Fire soaks as lethal**. They count while the Gift is toggled active on the sheet, or always with **Always on**. Gifts with these names fill the box in automatically until you change it (**Reset to preset** brings it back). The numbers are from memory, so check them against your book:

| Gift | Preset |
|---|---|
| Razor Claws | +2 damage dice and -1 attack difficulty on weapons named "claw" |
| Spur Claws | Adds the Spur Claws option to attacks with weapons named "claw" (see below) |
| Resist Pain | Ignore wound penalties |
| Spirit of the Fray | +10 initiative |
| Master of Fire | Fire soaks as lethal, always on |

**Spur Claws** is paid per use, so its active toggle doesn't matter. Tick **Spur Claws: 1 Rage** in a claw attack's dialog. When the attack hits, the claws stay in the target: +2 difficulty on their attacks and defenses in the module, and a token icon, until you click the claws button on their token HUD (it takes them a full turn) or the combat ends. If the attack misses, the Rage stays paid and the box is already ticked on the next claw attack. The attacker's claws take a full turn to grow back; the card says so, but the module doesn't block other claw attacks. The system's own sheet rolls don't get the +2.

Ignoring wound penalties covers the module's attack, defense, damage and soak pools and the initiative rating. The system's own sheet rolls don't see it.

## Token icons
While a health track is full, the token gets the **Unconscious** icon; it's removed when the track has room again (only if the module put it there). When damage that didn't fit on a full track kills the target, the **skull** overlay is marked (Undo removes it). A vampire's bashing or lethal overflow is torpor instead: noted, no skull.

**Creature forms:** while a "Shapechange - …" power is ticked on a Creature's sheet (Anurana: Anuran, Dagon; Samsa: Ungeziefer; Kerasi: Bandia, Kiforu, Faru; War Wolves and Yeren: Crinos), the token shows that form's icon. The system does this itself for Werewolves. Untick one form before ticking another, or their bonuses add up. The module also makes the form's Attribute bonuses stick (system 4.2.12 undoes them) and applies them to unlinked tokens; the totals follow a moment after the tick.

## Settings
| Setting | Scope | Default |
|---|---|---|
| Enable combat automation | world | on |
| Show pre-roll dialog | per user | on |
| Track ammunition | world | on |
| Alt-click to target | per user | on |
| Unarmed block difficulty vs melee weapons | world | 8 |
| Werewolves spend Rage for extra attacks | world | on |
| Werewolf regeneration in combat | world | on |
| Incapacitated and dead token icons | world | on |
| Werewolves gain Rage in combat | world | on |
| Celerity adds to initiative | world | on |
| Stun mortals and ghouls | world | on |
| Enforce blood per turn | world | on |
| Blood buffs end with the combat | world | on |
| Physical discipline token icons | world | on |
| Creature form token icons | world | on |
| Shroud of Night blocks sight | world | on |
| Damage to spirits comes off Essence | world | on |
| Keep character sheets unlocked | world | on |
| Import spirit charms (button) | world | |
| Werewolf bites and claws by form | world | on |
| Werewolf bite/claw weapon names | world | bite, claw |
| Dodge difficulty vs melee/brawl | world | 6 |
| Dodge difficulty vs ranged | world | 8 |
| Block difficulty | world | 6 |
| Soak difficulty | world | 6 |
| Auto-roll soak for GM-owned NPCs | world | off |
| Debug logging | per user | off |

## Generic enemies (unlinked tokens)
Drop many tokens from one actor with **Link Actor Data** off: each token keeps its own health, ammo, Rage, blood, blood buffs, status icons and per-round counts, and damage never touches the shared actor. Things to know:
- **Initiative:** use the combat tracker's **Roll NPCs / Roll All** (formula `1d10 + initiative`). It uses each token's own data, including Celerity and that token's wound penalty. The system's initiative button on a token's sheet finds the first token of that actor on the scene, so with several copies it can give the result to the wrong one.
- **Soak:** turn on **Auto-roll soak for GM-owned NPCs** so you don't have to click Roll soak for every enemy.
- **Blood buffs:** the system never recalculates unlinked tokens, so the module adds and removes the buff on that token's attribute totals itself.
- **Defeated:** tokens marked defeated (or with the skull) are skipped by regeneration, Rage gain and fire.

## Known limitations
- Single target only, except Spray: if several are targeted, only the first is used (the card says so).
- Specialties have no effect (10s are always doubled on non-damage rolls).
- Changeling chimerical damage is ignored.

See [TESTING.md](TESTING.md) for the manual test checklist.
