import { MODULE_ID } from "./config.js";
import { CharmImportMenu } from "./charms.js";
import { SpiritImportMenu } from "./spirits.js";
import { LoreImportMenu } from "./compendiums.js";

export function registerSettings() {
  game.settings.registerMenu(MODULE_ID, "importCharms", {
    name: "WCA.Charm.MenuName",
    label: "WCA.Charm.MenuLabel",
    hint: "WCA.Charm.MenuHint",
    icon: "fas fa-file-import",
    type: CharmImportMenu,
    restricted: true
  });

  game.settings.registerMenu(MODULE_ID, "importSpirits", {
    name: "WCA.Spirit.MenuName",
    label: "WCA.Spirit.MenuLabel",
    hint: "WCA.Spirit.MenuHint",
    icon: "fas fa-ghost",
    type: SpiritImportMenu,
    restricted: true
  });

  game.settings.registerMenu(MODULE_ID, "importLore", {
    name: "WCA.Lore.MenuName",
    label: "WCA.Lore.MenuLabel",
    hint: "WCA.Lore.MenuHint",
    icon: "fas fa-book",
    type: LoreImportMenu,
    restricted: true
  });

  game.settings.register(MODULE_ID, "enabled", {
    name: "WCA.Settings.Enabled.Name",
    hint: "WCA.Settings.Enabled.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true
  });

  game.settings.register(MODULE_ID, "showRollDialog", {
    name: "WCA.Settings.ShowRollDialog.Name",
    hint: "WCA.Settings.ShowRollDialog.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "autoSoakNpc", {
    name: "WCA.Settings.AutoSoakNpc.Name",
    hint: "WCA.Settings.AutoSoakNpc.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, "werewolfNaturalWeapons", {
    name: "WCA.Settings.WerewolfNatural.Name",
    hint: "WCA.Settings.WerewolfNatural.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => Object.values(ui.windows).forEach(w => w.actor && w.render(false))
  });

  game.settings.register(MODULE_ID, "werewolfNaturalWeaponNames", {
    name: "WCA.Settings.WerewolfNaturalNames.Name",
    hint: "WCA.Settings.WerewolfNaturalNames.Hint",
    scope: "world",
    config: true,
    type: String,
    default: "bite, claw"
  });

  const toggle = (key, value) => game.settings.register(MODULE_ID, key, {
    name: `WCA.Settings.${key}.Name`,
    hint: `WCA.Settings.${key}.Hint`,
    scope: "world",
    config: true,
    type: Boolean,
    default: value
  });
  toggle("werewolfRageActions", true);
  toggle("werewolfRegen", true);
  toggle("statusIcons", true);
  toggle("werewolfRageGain", true);
  toggle("celerityInitiative", true);
  toggle("stunMortals", true);
  toggle("bloodLimit", true);
  toggle("bloodBuffEndsWithCombat", true);
  toggle("disciplineIcons", true);
  toggle("creatureFormIcons", true);
  toggle("shroudDarkness", true);
  toggle("spiritEssence", true);
  game.settings.register(MODULE_ID, "unlockSheets", {
    name: "WCA.Settings.unlockSheets.Name",
    hint: "WCA.Settings.unlockSheets.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => Object.values(ui.windows).forEach(w => w.actor && w.render(false))
  });

  game.settings.register(MODULE_ID, "trackAmmo", {
    name: "WCA.Settings.TrackAmmo.Name",
    hint: "WCA.Settings.TrackAmmo.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "altClickTarget", {
    name: "WCA.Settings.AltClickTarget.Name",
    hint: "WCA.Settings.AltClickTarget.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });

  const difficulty = (key, value) => game.settings.register(MODULE_ID, key, {
    name: `WCA.Settings.${key}.Name`,
    hint: `WCA.Settings.${key}.Hint`,
    scope: "world",
    config: true,
    type: Number,
    range: { min: 2, max: 10, step: 1 },
    default: value
  });
  difficulty("dodgeDiffMelee", 6);
  difficulty("dodgeDiffRanged", 8);
  difficulty("blockDiff", 6);
  difficulty("blockArmedDiff", 8);
  difficulty("soakDiff", 6);

  game.settings.register(MODULE_ID, "debug", {
    name: "WCA.Settings.Debug.Name",
    hint: "WCA.Settings.Debug.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: false
  });
}

export function isEnabled() {
  return game.system.id === "worldofdarkness" && game.settings.get(MODULE_ID, "enabled");
}
