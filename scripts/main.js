import { MODULE_ID, TEMPLATES, HOUSE_RULES } from "./config.js";
import { registerSettings, isEnabled } from "./settings.js";
import { startAttack, startCharmBlast, startAreaCharm, onRenderChatMessage, getCardState, rerollableSteps, rerollStep } from "./card.js";
import { registerUnlockedSheets, onRenderActorSheet, onRenderTokenHUD, onRenderItemSheet, pickWeapon } from "./ui-hooks.js";
import { evaluateFaces } from "./dice.js";
import { registerSocket } from "./socket.js";
import { registerAltClickTargeting } from "./targeting.js";
import { registerHealthHooks } from "./health.js";
import { registerWerewolfHooks } from "./werewolf.js";
import { registerEffectHooks, registerCelerityInitiative, registerStatusEffects } from "./effects.js";
import { registerFormHooks } from "./forms.js";
import { registerBloodHooks } from "./blood.js";
import { registerObtenebrationHooks } from "./obtenebration.js";
import "./tentacles.js";
import { importCharms } from "./charms.js";
import { importSpirits } from "./spirits.js";
import { importFetishes, importRites, importFomori, importLore } from "./compendiums.js";
import { stepSideways, useTalen } from "./umbra.js";
import { registerCelerityHooks, celerityActions } from "./celerity.js";
import { registerDisciplineHooks, toggleFeralClaws, toggleBaal, toggleAdder, formPrompt, extendWingClaws } from "./disciplines-combat.js";
import { log } from "./logger.js";

/** Resolve the weapon argument of the API: an Item, an item id, or an item name. */
function resolveWeapon(actor, weapon) {
  if (!weapon) return null;
  if (weapon instanceof Item) return weapon;
  return actor.items.get(weapon) ?? actor.items.getName(weapon) ?? null;
}

const api = {
  /**
   * Start an attack card.
   * @param {Actor} actor
   * @param {Item|string} [weapon]  Item, item id or item name; prompts if omitted
   * @param {Array<Token|TokenDocument>} [targets]  defaults to the user's targets
   * @param {object} [options]  { token, skipDialog }
   */
  async attack(actor, weapon, targets, options = {}) {
    if (!actor) {
      const token = canvas.tokens?.controlled[0];
      actor = token?.actor;
      options.token ??= token;
    }
    if (!actor) return ui.notifications.warn(game.i18n.localize("WCA.Notify.NoActor"));
    const item = resolveWeapon(actor, weapon) ?? await pickWeapon(actor);
    if (!item) return null;
    return startAttack({ actor, item, targets, token: options.token, skipDialog: options.skipDialog });
  },
  /** Build or refresh the world compendium of spirit charms (GM). */
  importCharms,
  /** Build or refresh the world compendium of W20 spirit statlines (GM). */
  importSpirits,
  /** Fetishes and talens, rites, fomori compendiums (GM). */
  importFetishes, importRites, importFomori, importLore,
  /** Gnosis vs the Gauntlet, with the crossing time. */
  stepSideways,
  useTalen,
  /** Spend blood for Celerity extra actions this turn. */
  celerityActions,
  /** V20 combat disciplines: (actor, token) each. */
  disciplines: { toggleFeralClaws, toggleBaal, toggleAdder, formPrompt, extendWingClaws },
  /** A spirit's Blast charm: { actor, item, token, targets }. */
  blast: startCharmBlast,
  /** Freeze / Umbraquake: { actor, item, token }. */
  areaCharm: startAreaCharm,
  getCardState,
  HOUSE_RULES,
  evaluateFaces
};

Hooks.once("init", async () => {
  registerSettings();
  registerStatusEffects();
  registerObtenebrationHooks();
  await loadTemplates(Object.values(TEMPLATES));
  game.modules.get(MODULE_ID).api = api;
  log.info("initialised");
});

// Tokens copy their click handlers when the canvas draws them, which happens before "ready",
// so the alt-click patch has to be in place during setup.
Hooks.once("setup", () => {
  if (game.system.id !== "worldofdarkness" || !isEnabled()) return;
  registerAltClickTargeting();
  registerCelerityInitiative();
  registerCelerityHooks();
});

Hooks.once("ready", () => {
  if (game.system.id !== "worldofdarkness") {
    ui.notifications.error(game.i18n.localize("WCA.Notify.WrongSystem"));
    return;
  }
  if (!isEnabled()) return;
  registerUnlockedSheets();
  registerHealthHooks();
  registerWerewolfHooks();
  registerEffectHooks();
  registerFormHooks();
  registerBloodHooks();
  registerDisciplineHooks();
  Hooks.on("renderActorSheet", onRenderActorSheet);
  Hooks.on("renderItemSheet", onRenderItemSheet);
  Hooks.on("renderTokenHUD", onRenderTokenHUD);
});

// socketlib fires this during setup; registering at load time is its documented pattern.
Hooks.once("socketlib.ready", registerSocket);

// Registered at load so cards already in the log get their buttons wired on first render.
Hooks.on("renderChatMessage", (message, html) => {
  if (!isEnabled()) return;
  onRenderChatMessage(message, html);
});

// Right-click a combat card in the chat log: reroll one of its steps.
Hooks.on("getChatLogEntryContext", (html, options) => {
  const messageOf = li => game.messages.get((li[0] ?? li).dataset.messageId);
  for (const key of ["attack", "defense", "damage", "soak"]) {
    options.push({
      name: game.i18n.localize(`WCA.Card.Reroll.${key}`),
      icon: '<i class="fa-solid fa-dice-d10"></i>',
      condition: li => {
        if (!isEnabled()) return false;
        const message = messageOf(li);
        return !!message && rerollableSteps(message).includes(key);
      },
      callback: li => {
        const message = messageOf(li);
        if (message) rerollStep(message, key).catch(err => {
          log.error(err);
          ui.notifications.error(game.i18n.localize("WCA.Notify.ActionFailed"));
        });
      }
    });
  }
});
