import { MODULE_ID } from "./config.js";
import { rollPool } from "./dice.js";
import { isCharm } from "./charms.js";

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => {
  const n = parseInt(v);
  return Number.isFinite(n) ? n : 0;
};
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/* -------------------------------------------- */
/*  The Gauntlet (W20 p. 309)                   */
/* -------------------------------------------- */

export const GAUNTLET_CHART = [
  ["lab", 9], ["innerCity", 8], ["street", 7], ["rural", 6], ["wilderness", 5],
  ["urbanCaern", 5], ["activeCaern", 4], ["powerfulCaern", 3], ["greatCaern", 2]
];
export const DEFAULT_GAUNTLET = 7;

/** The Gauntlet set on a scene (Scene config → Gauntlet), or null. */
export function sceneGauntlet(scene = canvas?.scene) {
  const g = num(scene?.getFlag?.(MODULE_ID, "gauntlet"));
  return g >= 2 && g <= 10 ? g : null;
}

/** Gauntlet field on the scene configuration sheet. */
export function onRenderSceneConfig(app, html) {
  const root = html[0] ?? html;
  if (root.querySelector(".wca-gauntlet")) return;
  const anchor = root.querySelector('[name="navigation"]')?.closest(".form-group")
    ?? root.querySelector('.tab[data-tab="basic"] .form-group:last-of-type');
  if (!anchor) return;
  const g = sceneGauntlet(app.document);
  const div = document.createElement("div");
  div.className = "form-group wca-gauntlet";
  div.innerHTML = `<label>${t("WCA.Umbra.GauntletField")}</label>
    <div class="form-fields"><input type="number" min="2" max="10" step="1" name="flags.${MODULE_ID}.gauntlet" value="${g ?? ""}" placeholder="${DEFAULT_GAUNTLET}"/></div>
    <p class="notes">${t("WCA.Umbra.GauntletHint")}</p>`;
  anchor.after(div);
  app.setPosition?.({ height: "auto" });
}

/* -------------------------------------------- */
/*  Stepping sideways                           */
/* -------------------------------------------- */

export function canStepSideways(actor) {
  return !!actor?.system?.settings?.hasgnosis && actor.system.settings.variant !== "spirit";
}

/** A Mirrorshades fetish that's switched on lowers the Gauntlet by 2 for its wearer. */
function mirrorshades(actor) {
  return actor.items.find(i => i.type === "Fetish" && /^mirrorshades/i.test(i.name) && i.system.isactive) ?? null;
}

/** W20 p. 310: botch caught, failure wait an hour, 1 success 5 minutes, 2 30 seconds, 3+ instantly. */
export function shiftTime(result) {
  if (result.botch) return "caught";
  if (result.total < 1) return "failed";
  return result.total === 1 ? "slow" : result.total === 2 ? "quick" : "instant";
}

function stepDialog(actor) {
  const current = sceneGauntlet() ?? DEFAULT_GAUNTLET;
  const options = GAUNTLET_CHART.map(([k, v]) => `<option value="${v}" ${v === current ? "selected" : ""}>${t(`WCA.Umbra.Area.${k}`)} (${v})</option>`);
  const shades = mirrorshades(actor);
  const content = `<form class="wca-step-form">
    <div class="form-group"><label>${t("WCA.Umbra.Gauntlet")}</label>
      <input type="number" name="gauntlet" min="2" max="10" value="${current}"/></div>
    <div class="form-group"><label>${t("WCA.Umbra.Chart")}</label><select name="chart"><option value="">—</option>${options.join("")}</select></div>
    <div class="form-group"><label>${t("WCA.Umbra.Direction")}</label><select name="dir">
      <option value="in">${t("WCA.Umbra.Into")}</option><option value="out">${t("WCA.Umbra.Out")}</option></select></div>
    ${shades ? `<p class="notes">${t("WCA.Umbra.Shades", { name: esc(shades.name) })}</p>` : ""}
    <p class="notes">${t("WCA.Umbra.Mirror")}</p>
  </form>`;
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    const dlg = new Dialog({
      title: t("WCA.Umbra.StepTitle", { name: actor.name }),
      content,
      buttons: {
        roll: {
          icon: '<i class="fa-solid fa-dice-d10"></i>',
          label: t("WCA.Umbra.Roll"),
          callback: html => {
            const root = html[0] ?? html;
            finish({ gauntlet: num(root.querySelector("[name=gauntlet]").value) || current, dir: root.querySelector("[name=dir]").value });
          }
        },
        cancel: { label: t("WCA.Dialog.Cancel"), callback: () => finish(null) }
      },
      default: "roll",
      close: () => finish(null),
      render: html => {
        const root = html[0] ?? html;
        root.querySelector("[name=chart]")?.addEventListener("change", ev => {
          if (ev.target.value) root.querySelector("[name=gauntlet]").value = ev.target.value;
        });
      }
    }, { classes: ["dialog", "wca-dialog"] });
    dlg.render(true);
  });
}

/** Roll Gnosis against the Gauntlet and post how long the crossing takes. */
export async function stepSideways(actor, token = null) {
  if (!canStepSideways(actor)) return null;
  const opts = await stepDialog(actor);
  if (!opts) return null;
  const shades = mirrorshades(actor);
  const difficulty = Math.max(2, opts.gauntlet - (shades ? 2 : 0));
  const dice = num(actor.system.advantages?.gnosis?.roll ?? actor.system.advantages?.gnosis?.permanent);
  const { roll, result } = await rollPool({ dice, difficulty });
  const time = shiftTime(result);
  const faces = (result.dice ?? []).map(d => `<span class="wca-die">${d.value ?? d}</span>`).join(" ");
  const lines = [
    t("WCA.Umbra.Rolled", { name: esc(actor.name), dir: t(opts.dir === "out" ? "WCA.Umbra.Out" : "WCA.Umbra.Into"), dice, diff: difficulty, n: Math.max(0, result.total) }),
    `<strong>${t(`WCA.Umbra.Time.${time}`)}</strong>`
  ];
  if (shades) lines.push(t("WCA.Umbra.ShadesUsed", { name: esc(shades.name) }));
  const chatData = {
    speaker: ChatMessage.getSpeaker({ actor, token: token?.document ?? token ?? null }),
    content: `<div class="wca-card wca-umbra"><p>${lines.join("</p><p>")}</p><p>${faces}</p></div>`,
    rolls: roll ? [roll] : []
  };
  if (roll && !game.dice3d) chatData.sound = CONFIG.sounds.dice;
  return ChatMessage.create(chatData);
}

export function addStepHudButton(actor, token, column) {
  if (!canStepSideways(actor)) return;
  const b = document.createElement("div");
  b.className = "control-icon wca-hud-step";
  b.title = t("WCA.Umbra.Tooltip");
  b.innerHTML = '<i class="fa-solid fa-door-open"></i>';
  b.addEventListener("click", event => {
    event.preventDefault();
    stepSideways(actor, token).catch(err => console.error(`${MODULE_ID} | step sideways failed`, err));
  });
  column.append(b);
}

/* -------------------------------------------- */
/*  Talens                                      */
/* -------------------------------------------- */

export const isTalen = item => item?.type === "Fetish" && item.system?.type === "wod.types.talen";

/** The system's fetish roll: Gnosis for shifters, otherwise Willpower at 7. */
function activationPool(actor, item) {
  const shifter = ["Werewolf", "Changing Breed"].includes(actor.type) && actor.system.settings?.hasgnosis;
  if (shifter) return { key: "gnosis", dice: num(actor.system.advantages.gnosis.roll ?? actor.system.advantages.gnosis.permanent), difficulty: num(item.system.gnosis) || num(item.system.difficulty) || 6 };
  return { key: "willpower", dice: num(actor.system.advantages.willpower.roll ?? actor.system.advantages.willpower.permanent), difficulty: 7 };
}

/** Use a talen: roll to activate (or spend a Gnosis point instead). On success it's used up and removed. */
export async function useTalen(actor, item) {
  if (!actor?.isOwner || !isTalen(item)) return null;
  const pool = activationPool(actor, item);
  const gnosisLeft = num(actor.system.advantages?.gnosis?.temporary);
  const choice = await new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    const buttons = {
      roll: { icon: '<i class="fa-solid fa-dice-d10"></i>', label: t("WCA.Talen.Roll", { pool: t(`WCA.Talen.Pool.${pool.key}`), dice: pool.dice, diff: pool.difficulty }), callback: () => finish("roll") }
    };
    if (pool.key === "gnosis" && gnosisLeft > 0) buttons.spend = { icon: '<i class="fa-solid fa-star"></i>', label: t("WCA.Talen.Spend", { n: gnosisLeft }), callback: () => finish("spend") };
    new Dialog({ title: t("WCA.Talen.Title", { name: item.name }), content: `<p>${t("WCA.Talen.Ask")}</p>`, buttons, default: "roll", close: () => finish(null) },
      { classes: ["dialog", "wca-dialog"] }).render(true);
  });
  if (!choice) return null;
  let roll = null;
  let ok = true;
  const lines = [];
  if (choice === "spend") {
    await actor.update({ "system.advantages.gnosis.temporary": gnosisLeft - 1 });
    lines.push(t("WCA.Talen.Spent", { name: esc(actor.name), talen: esc(item.name), left: gnosisLeft - 1 }));
  } else {
    const r = await rollPool({ dice: pool.dice, difficulty: pool.difficulty });
    roll = r.roll;
    ok = r.result.total > 0;
    lines.push(t("WCA.Talen.Rolled", { name: esc(actor.name), talen: esc(item.name), n: Math.max(0, r.result.total) }));
  }
  if (ok) {
    if (item.system.description) lines.push(item.system.description);
    lines.push(t("WCA.Talen.Used"));
    await item.delete();
  } else {
    lines.push(t("WCA.Talen.Failed"));
  }
  const chatData = { speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="wca-card wca-talen"><p>${lines.join("</p><p>")}</p></div>`, rolls: roll ? [roll] : [] };
  return ChatMessage.create(chatData);
}

/** Button beside each talen on the gear tab. */
export function renderTalenButtons(sheet, root) {
  const actor = sheet.actor;
  for (const row of root.querySelectorAll("[data-rollitem][data-itemid]")) {
    const item = actor.items.get(row.dataset.itemid);
    if (!isTalen(item) || row.parentElement.querySelector(".wca-talen-use")) continue;
    const a = document.createElement("a");
    a.className = "wca-talen-use";
    a.title = t("WCA.Talen.Tooltip");
    a.innerHTML = '<i class="fa-solid fa-wand-sparkles"></i>';
    a.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      useTalen(actor, item);
    });
    row.after(a);
  }
}

/* -------------------------------------------- */
/*  Materialize (W20 p. 366)                    */
/* -------------------------------------------- */

export function materializeCharm(actor) {
  return actor?.items?.find(i => isCharm(i) && /^materiali[sz]e/i.test(i.name.trim())) ?? null;
}

/** A spirit with Materialize switched on is physical: it takes damage on its health levels, not its Essence. */
export function isMaterialized(actor) {
  return !!materializeCharm(actor)?.system?.isactive;
}

export async function toggleMaterialize(actor, item) {
  if (!actor?.isOwner) return;
  const on = !item.system.isactive;
  if (on) {
    const gauntlet = sceneGauntlet();
    const gnosis = num(actor.system.advantages?.gnosis?.permanent);
    if (gauntlet && gnosis < gauntlet) return ui.notifications.warn(t("WCA.Materialize.TooLow", { name: actor.name, gnosis, gauntlet }));
  }
  await item.update({ "system.isactive": on });
  ui.notifications.info(t(on ? "WCA.Materialize.On" : "WCA.Materialize.Off", { name: actor.name }));
}
