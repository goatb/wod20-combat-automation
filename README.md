# WoD20 Combat Automation

A Foundry VTT add-on for the **World of Darkness 20th** system (`worldofdarkness` 4.2.12, Foundry v12). Each attack becomes one chat card that moves through the steps of a fight. Every dice pool is read from the actor and the weapon.

> **Status: Phase 2 (0.2.x).** Attack → defense → damage → soak on a single target. Applying wounds to the health track, Undo and the token-bar fix arrive in Phase 3.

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
3. The pre-roll dialog shows the filled-in pool, e.g. "Dexterity 3 + Firearms 2 + Accuracy 1 = 6 dice". You can change the dice modifier, difficulty, difficulty modifier, offhand (+1 difficulty) and Willpower (+1 success). **Armor piercing** comes from the weapon's own sheet (the system's "Armor piercing" field); raise it there for AP ammo.
4. On a hit, the card offers the defender **Dodge**, **Block (Brawl)** and **Block (Melee)** (blocks only against close combat), and **No defense**. Defense successes subtract from the attack's.
5. If successes remain, **Roll damage** appears for the attacker: damage attribute + weapon bonus + one die per remaining success beyond the first.
6. **Roll soak** appears for the defender. The card then shows the wounds taken.

The damage type can be changed by hand from the hit until soak: in the **Damage type** dropdown on the card, or in the damage and soak dialogs. Soak uses the type shown on the card.

### Quick rolls (shift-click)
Shift-click skips the pre-roll dialog and rolls with the filled-in values. It works on the weapon name, both crosshairs icons, and every button on the card. If the per-user **Show pre-roll dialog** setting is off, every click rolls straight away.

### Who can click what
| Button | Who |
|---|---|
| Roll damage, Damage type | the attacker's owner and the GM |
| Dodge, Block, Roll soak | the target's owner and the GM; anyone with their own token selected when the card has no target |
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
- **Damage rolls:** 1s don't cancel, a 10 is one success, and they never botch.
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
- Armor whose rating is at most half the rolled damage is noted as **destroyed** on the card. Nothing is changed on the item.
- A botched defense or soak counts as a failure; the GM decides anything worse.

## Werewolf bites and claws (table rule, can be turned off)
For **Werewolf** actors, melee weapons whose names contain "bite" or "claw" (the list is a world setting):
- are hidden on the sheet and the token HUD in **Homid** form, and can't be used there;
- do **lethal** instead of aggravated damage in every form except **Crinos**. The card notes it, and the damage type dropdown can still override it.

## Settings
| Setting | Scope | Default |
|---|---|---|
| Enable combat automation | world | on |
| Show pre-roll dialog | per user | on |
| Alt-click to target | per user | on |
| Werewolf bites and claws by form | world | on |
| Werewolf bite/claw weapon names | world | bite, claw |
| Dodge difficulty vs melee/brawl | world | 6 |
| Dodge difficulty vs ranged | world | 8 |
| Block difficulty | world | 6 |
| Soak difficulty | world | 6 |
| Auto-roll soak for GM-owned NPCs | world | off |
| Debug logging | per user | off |

## Known limitations (Phase 2)
- Single target only: if several are targeted, only the first is used (the card says so).
- Wounds are shown on the card but not yet written to the health track (Phase 3).
- No burst, full-auto, spray or ammo tracking yet.
- Specialties have no effect (10s are always doubled on non-damage rolls).
- Changeling chimerical damage is ignored.

See [TESTING.md](TESTING.md) for the manual test checklist.
