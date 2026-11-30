import { MODULE_ID } from "./config.js";

export function registerSettings() {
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
