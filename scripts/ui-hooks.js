import { WEAPON_TYPES } from "./config.js";
import { startAttack } from "./card.js";
import { attackWeapons, naturalWeaponRule, ammoInfo } from "./actor-data.js";
import { isEnabled } from "./settings.js";

const t = key => game.i18n.localize(key);

/** Add an Attack icon to each weapon row on the system's (V1) actor sheets. */
export function onRenderActorSheet(sheet, html) {
  if (!isEnabled()) return;
  const actor = sheet.actor;
  if (!actor?.isOwner) return;

  html.find(".item-row-area").each((_, row) => {
    // Werewolf bites and claws are hidden in Homid form (table rule, world setting).
    const anyItem = actor.items.get(row.querySelector("[data-itemid]")?.dataset.itemid);
    if (anyItem && naturalWeaponRule(actor, anyItem).hidden) {
      row.style.display = "none";
      return;
    }

    const roll = row.querySelector('[data-object="Melee"][data-itemid], [data-object="Ranged"][data-itemid]');
    if (!roll) return;
    const item = actor.items.get(roll.dataset.itemid);
    if (!item || !WEAPON_TYPES.includes(item.type)) return;

    const holder = row.querySelector(".pullRight") ?? row;
    const wrap = document.createElement("div");
    wrap.className = "pullLeft pointer wca-sheet-attack";
    wrap.innerHTML = `<a title="${t("WCA.UI.AttackTooltip")}"><i class="icon fa-solid fa-crosshairs"></i></a>`;
    const attack = skipDialog => {
      const token = sheet.token ?? actor.token ?? actor.getActiveTokens()[0] ?? null;
      startAttack({ actor, item, token, skipDialog });
    };

    // Attack icon: click = dialog, shift-click = roll straight away.
    wrap.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      attack(event.shiftKey);
    });
    holder.prepend(wrap);

    // Ammo count and Reload button for ranged weapons with a clip.
    const ammo = ammoInfo(item);
    let reloadEl = null;
    if (ammo.tracked) {
      const reload = document.createElement("div");
      reload.className = "pullLeft pointer wca-sheet-ammo";
      reload.title = t("WCA.UI.ReloadTooltip");
      reload.innerHTML = `<span class="wca-ammo-count${ammo.value ? "" : " wca-empty"}">${ammo.value}/${ammo.max}</span> <a><i class="icon fa-solid fa-rotate-right"></i></a>`;
      reload.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();
        await item.update({ "system.clip.value": ammo.max });
        ui.notifications.info(game.i18n.format("WCA.Notify.Reloaded", { weapon: item.name, n: ammo.max }));
      });
      reloadEl = reload;
    }

    // Equipped checkbox before the crosshairs: only equipped weapons are offered on the token HUD.
    const equip = document.createElement("div");
    equip.className = "pullLeft wca-sheet-equip";
    equip.innerHTML = `<input type="checkbox" title="${t("WCA.UI.EquippedTooltip")}" ${item.system.isequipped ? "checked" : ""}/>`;
    const box = equip.querySelector("input");
    box.addEventListener("click", event => event.stopPropagation());
    box.addEventListener("change", () => item.update({ "system.isequipped": box.checked }));
    holder.prepend(equip);
    // Order on the row: ammo/reload, equipped, crosshairs.
    if (reloadEl) holder.prepend(reloadEl);

    // Shift-click on the weapon name: quick attack card instead of the system's dialog.
    // Capture phase so it runs before the system's own (jQuery, bubbling) click handler.
    roll.addEventListener("click", event => {
      if (!event.shiftKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      attack(true);
    }, { capture: true });
  });
}

/** Pick a weapon from a small dialog. Resolves to the Item, or null. */
export async function pickWeapon(actor) {
  const all = attackWeapons(actor).filter(w => !naturalWeaponRule(actor, w).hidden);
  // Only equipped weapons, unless none are equipped.
  const equipped = all.filter(w => w.system.isequipped);
  const weapons = equipped.length ? equipped : all;
  if (!weapons.length) {
    ui.notifications.warn(t("WCA.Notify.NoWeapons"));
    return null;
  }
  if (weapons.length === 1) return weapons[0];

  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    const buttons = {};
    for (const w of weapons) {
      buttons[w.id] = { label: w.name, callback: () => finish(w) };
    }
    new Dialog({
      title: t("WCA.UI.PickWeapon"),
      content: `<p>${t("WCA.UI.PickWeaponHint")}</p>`,
      buttons,
      close: () => finish(null)
    }, { classes: ["dialog", "wca-dialog", "wca-weapon-picker"] }).render(true);
  });
}

/** Attack button on the token HUD. */
export function onRenderTokenHUD(hud, html) {
  if (!isEnabled()) return;
  const token = hud.object;
  const actor = token?.actor;
  if (!actor?.isOwner) return;

  const button = document.createElement("div");
  button.className = "control-icon wca-hud-attack";
  button.title = t("WCA.UI.AttackTooltip");
  button.innerHTML = '<i class="fa-solid fa-crosshairs"></i>';
  button.addEventListener("click", async event => {
    event.preventDefault();
    const skipDialog = event.shiftKey;
    const item = await pickWeapon(actor);
    if (item) startAttack({ actor, item, token, skipDialog });
  });
  html.find(".col.left").append(button);
}
