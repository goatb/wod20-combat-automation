import { WEAPON_TYPES, MODULE_ID, escapeHTML } from "./config.js";
import { startAttack, startCharmBlast, startAreaCharm } from "./card.js";
import { renderCharmButtons } from "./charms.js";
import { attackWeapons, naturalWeaponRule, ammoInfo, firesBullets, ballisticRating, isSpirit, isEdged } from "./actor-data.js";
import { isEnabled } from "./settings.js";
import { addEffectHudButtons } from "./effects.js";
import { addSpurHudButton } from "./spur.js";
import { addTentacleHudButton } from "./tentacles.js";
import { addStepHudButton, renderTalenButtons } from "./umbra.js";
import { addCelerityHudButton } from "./celerity.js";
import { disciplineWeapons, addDisciplineHudButtons } from "./disciplines-combat.js";
import { isGift, giftEffects, presetFor, GIFT_DEFAULTS } from "./gifts.js";
import { readEssence, essenceMax, writeEssence, writeEssenceMax, ESSENCE_LIMIT } from "./health.js";

const t = key => game.i18n.localize(key);

/** Add an Attack icon to each weapon row on the system's (V1) actor sheets. */
export function onRenderActorSheet(sheet, html) {
  if (!isEnabled()) return;
  const actor = sheet.actor;
  if (!actor?.isOwner) return;
  const sheetToken = () => sheet.token ?? actor.token ?? actor.getActiveTokens()[0] ?? null;

  // Shift-click any weapon name on the sheet: automated attack card with no dialog, instead of the system's roll.
  // One capture-phase listener on the sheet runs before every handler the system binds on the rows.
  const root = html[0] ?? html;
  keepUnlocked(sheet, root);
  if (root) renderTalenButtons(sheet, root);
  if (isSpirit(actor)) {
    renderEssenceFields(sheet, root);
    renderCharmButtons(sheet, root, { startBlast: startCharmBlast, startArea: startAreaCharm });
  }
  if (root && !root.dataset.wcaShift) {
    root.dataset.wcaShift = "1";
    root.addEventListener("click", event => {
      if (!event.shiftKey) return;
      const el = event.target.closest?.("[data-itemid], [data-item-id]");
      if (!el || !root.contains(el)) return;
      if (el.closest(".item-edit, .item-delete, .send-chat, .wca-sheet-attack, .wca-sheet-equip, .wca-sheet-ammo")) return;
      const item = actor.items.get(el.dataset.itemid ?? el.dataset.itemId);
      if (!item || !WEAPON_TYPES.includes(item.type)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      startAttack({ actor, item, token: sheetToken(), skipDialog: true });
    }, { capture: true });
  }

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
    const attack = skipDialog => startAttack({ actor, item, token: sheetToken(), skipDialog });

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
  });
}

/**
 * Spirits' Essence runs anywhere from 1 to 30 or so, but the system's sheet stops at 10 boxes.
 * Number fields for current and maximum Essence go under the boxes; the boxes follow the maximum.
 */
function renderEssenceFields(sheet, root) {
  const actor = sheet.actor;
  const boxes = root?.querySelector?.('[data-name="advantages.essence.temporary"]');
  if (!boxes || root.querySelector(".wca-essence")) return;
  const dis = sheet.isEditable ? "" : "disabled";
  const div = document.createElement("div");
  div.className = "sheet-boxcontainer wca-essence";
  div.innerHTML = `<label title="${t("WCA.UI.EssenceHint")}">${t("WCA.UI.Essence")}
      <input type="number" data-key="current" min="0" value="${readEssence(actor)}" ${dis}/> /
      <input type="number" data-key="max" min="1" max="${ESSENCE_LIMIT}" value="${essenceMax(actor)}" ${dis}/></label>
    <a data-key="full" title="${t("WCA.UI.EssenceFullHint")}">${t("WCA.UI.EssenceFull")}</a>`;
  for (const input of div.querySelectorAll("input")) {
    input.addEventListener("click", event => event.stopPropagation());
    input.addEventListener("change", event => {
      event.stopPropagation();
      const n = parseInt(input.value);
      if (!Number.isFinite(n)) return;
      if (input.dataset.key === "max") writeEssenceMax(actor, n);
      else writeEssence(actor, n);
    });
  }
  div.querySelector("[data-key=full]").addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    if (sheet.isEditable) writeEssence(actor, essenceMax(actor));
  });
  (boxes.closest(".sheet-boxcontainer") ?? boxes).after(div);
}

/**
 * Pick a weapon from a small dialog. Resolves to the Item, or null.
 * The last weapon this actor attacked with is listed first and is the default (Enter).
 * With `useLast`, that weapon is returned straight away when it's still available.
 */
export async function pickWeapon(actor, { useLast = false } = {}) {
  const own = attackWeapons(actor).filter(w => !naturalWeaponRule(actor, w).hidden);
  // Discipline weapons (Feral Claws, Tongue of the Asp, Taste of Death, wing claws) aren't saved on the actor: always listed.
  const disc = disciplineWeapons(actor);
  // Only equipped weapons, unless none are equipped.
  const equipped = own.filter(w => w.system.isequipped);
  const weapons = [...(equipped.length ? equipped : own), ...disc];
  if (!weapons.length && isSpirit(actor)) return spiritAttack(actor);
  if (!weapons.length) {
    ui.notifications.warn(t("WCA.Notify.NoWeapons"));
    return null;
  }
  if (weapons.length === 1) return weapons[0];

  const last = weapons.find(w => w.id === actor.getFlag(MODULE_ID, "lastWeapon"));
  if (useLast && last) return last;
  if (last) weapons.sort((a, b) => (b === last) - (a === last));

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
      default: last?.id ?? weapons[0].id,
      close: () => finish(null)
    }, { classes: ["dialog", "wca-dialog", "wca-weapon-picker"] }).render(true);
  });
}

/** Plain attack for a spirit with no weapon items: Willpower to hit, Rage for lethal damage. Not saved on the actor. */
function spiritAttack(actor) {
  return new CONFIG.Item.documentClass({
    name: t("WCA.UI.SpiritAttack"),
    type: "Melee Weapon",
    system: {
      isnatural: true,
      attack: { attribute: "willpower", ability: "", accuracy: 0, isrollable: true },
      damage: { attribute: "rage", bonus: 0, type: "lethal", isrollable: true },
      difficulty: 6
    }
  }, { parent: actor });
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
    // Shift-click: last weapon used, no dialogs.
    const skipDialog = event.shiftKey;
    const item = await pickWeapon(actor, { useLast: skipDialog });
    if (item) startAttack({ actor, item, token, skipDialog });
  });
  const column = html.find(".col.left")[0];
  column?.append(button);
  if (column) {
    addEffectHudButtons(actor, token, column);
    addSpurHudButton(actor, token, column);
    addTentacleHudButton(actor, token, column);
    addStepHudButton(actor, token, column);
    addCelerityHudButton(actor, token, column);
    addDisciplineHudButtons(actor, token, column);
  }
}

/**
 * Module fields on the system's item sheets: the ballistic rating on armor (flag "ballisticSoak"),
 * and armor piercing, Ballistic and Silver on weapons. The system only shows its own armor piercing field
 * (system.piercing) on Dark Ages weapons, so the module adds it to the others.
 */
export function onRenderItemSheet(sheet, html) {
  if (!isEnabled()) return;
  const item = sheet.item;
  if (isGift(item)) return renderGiftFields(item, html);
  const isWeapon = WEAPON_TYPES.includes(item?.type);
  if (!isWeapon && item?.type !== "Armor") return;
  const root = html[0] ?? html;
  if (root.querySelector(".wca-item-fields")) return;

  const fields = document.createElement("div");
  fields.className = "infobox clearareaBox wca-item-fields";
  const dis = sheet.isEditable ? "" : "disabled";

  const number = (label, hint, value, placeholder, save) => {
    const el = document.createElement("label");
    el.title = t(hint);
    el.innerHTML = `${t(label)} <input type="number" min="0" value="${value ?? ""}" placeholder="${placeholder}" style="width:4em" ${dis}/>`;
    el.querySelector("input").addEventListener("change", event => {
      event.stopPropagation();
      const n = parseInt(event.currentTarget.value);
      save(Number.isFinite(n) ? Math.max(0, n) : null);
    });
    fields.append(el);
  };
  const checkbox = (flag, label, hint, checked) => {
    const el = document.createElement("label");
    el.title = t(hint);
    el.innerHTML = `<input type="checkbox" ${checked ? "checked" : ""} ${dis}/> ${t(label)}`;
    el.querySelector("input").addEventListener("change", event => {
      event.stopPropagation();
      item.setFlag(MODULE_ID, flag, event.currentTarget.checked);
    });
    fields.append(el);
  };

  if (isWeapon) {
    if (!root.querySelector('[name="system.piercing"]')) {
      number("WCA.UI.Piercing", "WCA.UI.PiercingHint", parseInt(item.system.piercing) || 0, 0, n => item.update({ "system.piercing": n ?? 0 }));
    }
    if (item.type === "Ranged Weapon") checkbox("ballistic", "WCA.UI.BallisticWeapon", "WCA.UI.BallisticWeaponHint", firesBullets(item));
    checkbox("silver", "WCA.UI.Silver", "WCA.UI.SilverHint", !!item.getFlag(MODULE_ID, "silver"));
    if (item.type === "Melee Weapon") checkbox("edged", "WCA.UI.Edged", "WCA.UI.EdgedHint", isEdged(item));
  }
  else {
    number("WCA.UI.BallisticSoak", "WCA.UI.BallisticSoakHint", ballisticRating(item), parseInt(item.system.soak?.lethal) || 0,
      n => n === null ? item.unsetFlag(MODULE_ID, "ballisticSoak") : item.setFlag(MODULE_ID, "ballisticSoak", n));
  }

  // Armor: right under the system's bashing / lethal / aggravated ratings. Weapons: after the first field.
  const anchor = root.querySelector('[name="system.soak.aggravated"]')?.closest(".infobox")
    ?? root.querySelector(".item-body .infobox") ?? root.querySelector(".item-body") ?? root;
  anchor.after(fields);
}

/**
 * Keep the system's character sheets unlocked for anyone who can edit them (world setting).
 * The system sets `this.locked = true` whenever a sheet is created and reads it everywhere, so the property is
 * replaced on the sheets' shared base class. Viewers without edit rights keep the normal locked sheet.
 * Has to run at "ready": Foundry fills CONFIG.Actor.sheetClasses after the "setup" hook.
 */
export function registerUnlockedSheets() {
  const bases = new Set();
  for (const byId of Object.values(CONFIG.Actor.sheetClasses)) {
    for (const [id, { cls }] of Object.entries(byId)) {
      if (!id.startsWith("WoD.") || !(cls.prototype instanceof ActorSheet)) continue;
      let base = cls;
      while (Object.getPrototypeOf(base) !== ActorSheet && Object.getPrototypeOf(base)?.prototype) base = Object.getPrototypeOf(base);
      bases.add(base);
    }
  }
  for (const base of bases) {
    Object.defineProperty(base.prototype, "locked", {
      configurable: true,
      get() { return unlocks(this) ? false : (this._wcaLocked ?? true); },
      set(value) { this._wcaLocked = value; }
    });
  }
}

/**
 * Hide the lock button, but only on a sheet that really is unlocked: a locked sheet has no edit or delete icons,
 * so without the button there'd be no way to get them. If one is still locked (opened before the patch above,
 * or a sheet class it didn't reach), unlock it and draw it again.
 */
function keepUnlocked(sheet, root) {
  if (!unlocks(sheet)) return;
  if (sheet.locked) {
    sheet.locked = false;
    // After this render has finished; Foundry ignores a render that starts during another.
    if (!sheet.locked) setTimeout(() => sheet.rendered && sheet.render(false), 0);
    return;
  }
  root?.querySelectorAll?.(".lock-btn").forEach(b => { b.style.display = "none"; });
}

function unlocks(sheet) {
  return sheet.isEditable && game.settings.get(MODULE_ID, "unlockSheets");
}

/** Effect fields on a Gift's item sheet (saved in the flag "gift"; see gifts.js). */
function renderGiftFields(item, html) {
  const root = html[0] ?? html;
  if (root.querySelector(".wca-gift")) return;
  const anchor = root.querySelector(".item-body .infobox") ?? root.querySelector(".item-body") ?? root;
  const saved = item.getFlag(MODULE_ID, "gift");
  const preset = presetFor(item);
  const fx = giftEffects(item) ?? { ...GIFT_DEFAULTS };
  const dis = item.isOwner ? "" : "disabled";
  const esc = escapeHTML;
  const numField = key => `<label title="${t(`WCA.Gift.${key}Hint`)}">${t(`WCA.Gift.${key}`)} <input type="number" data-key="${key}" value="${fx[key] || 0}" style="width:3.5em" ${dis}/></label>`;
  const boxField = key => `<label title="${t(`WCA.Gift.${key}Hint`)}"><input type="checkbox" data-key="${key}" ${fx[key] ? "checked" : ""} ${dis}/> ${t(`WCA.Gift.${key}`)}</label>`;
  const source = saved ? (preset ? `<a class="wca-gift-reset">${t("WCA.Gift.Reset")}</a>` : "") : (preset ? t("WCA.Gift.FromPreset") : "");

  const div = document.createElement("div");
  div.className = "infobox clearareaBox wca-gift";
  div.innerHTML = `
    <div><strong>${t("WCA.Gift.Title")}</strong> <span class="wca-gift-source">${source}</span></div>
    <div class="wca-gift-row">${numField("damage")} ${numField("difficulty")}
      <label title="${t("WCA.Gift.damageMatchHint")}">${t("WCA.Gift.damageMatch")} <input type="text" data-key="damageMatch" value="${esc(fx.damageMatch ?? "")}" placeholder="${t("WCA.Gift.damageMatchPlaceholder")}" style="width:8em" ${dis}/></label></div>
    <div class="wca-gift-row">${numField("soak")} ${numField("initiative")}</div>
    <div class="wca-gift-row">${boxField("ignorePain")} ${boxField("fireLethal")} ${boxField("passive")}</div>
    <div class="wca-gift-row">${boxField("spur")}</div>
    <div class="wca-gift-hint">${t("WCA.Gift.Hint")}</div>`;

  const read = () => {
    const out = {};
    for (const input of div.querySelectorAll("[data-key]")) {
      const k = input.dataset.key;
      out[k] = input.type === "checkbox" ? input.checked : input.type === "number" ? (parseInt(input.value) || 0) : input.value.trim();
    }
    return out;
  };
  for (const input of div.querySelectorAll("[data-key]")) {
    input.addEventListener("change", event => {
      event.stopPropagation();
      item.setFlag(MODULE_ID, "gift", read());
    });
  }
  div.querySelector(".wca-gift-reset")?.addEventListener("click", event => {
    event.preventDefault();
    if (item.isOwner) item.unsetFlag(MODULE_ID, "gift");
  });
  anchor.after(div);
}
