import { MODULE_ID } from "./config.js";
import { log } from "./logger.js";

/**
 * Obtenebration (V20 p. 189) and area effects (smoke, Shroud of Night).
 *
 * Powers are discipline Power items, found by name ("Shadow Play", "Shroud of Night", ...) or, failing that,
 * by level under a discipline named Obtenebration. "Active" is the system's own toggle on the sheet.
 *
 * Areas are measured templates with the flag "area": { preset, name, firearmsDiff, blind, staminaPenalty, casterUuid }.
 * A token is inside when its center is inside the template's shape.
 */

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;
const norm = s => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");

/* -------------------------------------------- */
/*  Powers                                      */
/* -------------------------------------------- */

export const OBT_POWERS = {
  shadowPlay: { level: 1, name: "shadowplay" },
  shroud: { level: 2, name: "shroudofnight" },
  arms: { level: 3, name: "armsoftheabyss" },
  metamorphosis: { level: 4, name: "blackmetamorphosis" },
  tenebrous: { level: 5, name: "tenebrousform" }
};

const POWER_TYPES = ["wod.types.disciplinepower", "wod.types.disciplinepathpower"];

function obtDiscipline(actor) {
  return actor?.items?.find(i => i.type === "Power" && i.system?.type === "wod.types.discipline" && norm(i.name) === "obtenebration") ?? null;
}

export function obtenebrationRating(actor) {
  return num(obtDiscipline(actor)?.system?.value);
}

/** The Power item for an Obtenebration power, or null. */
export function obtPower(actor, key) {
  const def = OBT_POWERS[key];
  if (!def || !actor?.items) return null;
  const powers = actor.items.filter(i => i.type === "Power" && POWER_TYPES.includes(i.system?.type));
  const byName = powers.find(i => norm(i.name) === def.name);
  if (byName) return byName;
  const disc = obtDiscipline(actor);
  return disc ? powers.find(i => i.system.parentid === disc.id && num(i.system.level) === def.level) ?? null : null;
}

export const hasPower = (actor, key) => !!obtPower(actor, key);
export const powerActive = (actor, key) => !!obtPower(actor, key)?.system?.isactive;
export const powerName = (actor, key) => obtPower(actor, key)?.name ?? t(`WCA.Obt.${key}`);

/* -------------------------------------------- */
/*  Areas                                       */
/* -------------------------------------------- */

export const AREA_DEFAULTS = { preset: "custom", name: "", firearmsDiff: 0, blind: false, staminaPenalty: 0, casterUuid: null, casterName: "" };

export const AREA_PRESETS = {
  smoke: { firearmsDiff: 2, blind: false, staminaPenalty: 0, fillColor: "#8c8c8c" },
  shroud: { firearmsDiff: 0, blind: true, staminaPenalty: 2, fillColor: "#000000" }
};

export function areaFlag(tpl) {
  const f = tpl?.getFlag?.(MODULE_ID, "area");
  return f ? { ...AREA_DEFAULTS, ...f } : null;
}

export function areaName(fx) {
  return fx.name || (AREA_PRESETS[fx.preset] ? t(`WCA.Area.${fx.preset}`) : t("WCA.Area.custom"));
}

function tokenCenter(td) {
  const size = td.parent?.grid?.size ?? canvas.grid?.size ?? 100;
  return { x: td.x + (td.width * size) / 2, y: td.y + (td.height * size) / 2 };
}

function inTemplate(tpl, pt) {
  const shape = tpl.object?.shape;
  if (shape) return shape.contains(pt.x - tpl.x, pt.y - tpl.y);
  // No canvas object (scene not viewed): circles only.
  if (tpl.t === "circle") {
    const dims = tpl.parent?.dimensions ?? canvas.dimensions;
    const perUnit = dims?.distancePixels ?? ((dims?.size ?? 100) / (dims?.distance ?? 5));
    return Math.hypot(pt.x - tpl.x, pt.y - tpl.y) <= tpl.distance * perUnit;
  }
  return false;
}

/** Area templates containing this token's center: [{ tpl, fx, name }]. */
export function areasAt(tokenDoc) {
  const td = tokenDoc?.document ?? tokenDoc;
  if (!td?.parent?.templates) return [];
  const pt = tokenCenter(td);
  const out = [];
  for (const tpl of td.parent.templates) {
    const fx = areaFlag(tpl);
    if (fx && inTemplate(tpl, pt)) out.push({ tpl, fx, name: areaName(fx) });
  }
  return out;
}

/** Can this actor see through an area's darkness? Its caster can, and so can a vampire in Black Metamorphosis. */
function seesThrough(actor, fx) {
  if (!actor) return false;
  if (fx.casterUuid && actor.uuid === fx.casterUuid) return true;
  return powerActive(actor, "metamorphosis");
}

/** The first blinding area (among these) that blinds this actor. */
function blindingArea(actor, areas) {
  return areas.find(a => a.fx.blind && !seesThrough(actor, a.fx)) ?? null;
}

/**
 * Difficulty modifiers for an attack, from areas around the attacker and the target and the target's powers.
 * @returns {{mods: {label:string, value:number}[], notes: string[]}}
 */
export function attackAreaMods(attacker, attackerTok, target, targetTok, weapon) {
  const mods = [];
  const notes = [];
  const mine = areasAt(attackerTok);
  const theirs = areasAt(targetTok);
  if (weapon?.kind === "ranged") {
    const smoke = [...mine, ...theirs].filter(a => a.fx.firearmsDiff > 0).sort((a, b) => b.fx.firearmsDiff - a.fx.firearmsDiff)[0];
    if (smoke) mods.push({ label: smoke.name, value: smoke.fx.firearmsDiff });
  }
  const blind = blindingArea(attacker, [...mine, ...theirs]);
  if (blind) mods.push({ label: t("WCA.Area.Blind", { name: blind.name }), value: 2 });
  if (target && weapon?.kind === "ranged" && powerActive(target, "shadowPlay")) {
    mods.push({ label: powerName(target, "shadowPlay"), value: 1 });
  }
  if (attacker && powerActive(attacker, "tenebrous")) notes.push(t("WCA.Obt.TenebrousNoAttack", { power: powerName(attacker, "tenebrous") }));
  return { mods, notes };
}

/** Difficulty modifiers for a defense roll (blind fighting). */
export function defenseAreaMods(defender, defenderTok, attackerTok) {
  const blind = blindingArea(defender, [...areasAt(defenderTok), ...areasAt(attackerTok)]);
  return blind ? [{ label: t("WCA.Area.Blind", { name: blind.name }), value: 2 }] : [];
}

/**
 * Obtenebration's smothering: dice off Stamina pools (soak included). The powers don't add up: the biggest counts.
 * - an area with a Stamina penalty (Shroud of Night: 2), unless the actor is its caster
 * - the Strangling shadows status (Shadow Play: 1)
 * - touched by a vampire in Black Metamorphosis (2), for that attack
 * @returns {{value: number, label: string} | null}
 */
export function staminaPenalty(actor, tokenDoc, { touchedBy = null } = {}) {
  const found = [];
  for (const a of areasAt(tokenDoc)) {
    if (a.fx.staminaPenalty > 0 && !(a.fx.casterUuid && actor?.uuid === a.fx.casterUuid)) found.push({ value: a.fx.staminaPenalty, label: a.name });
  }
  if (actor?.statuses?.has("wca-shadowplay")) found.push({ value: 1, label: t("WCA.Obt.shadowPlay") });
  if (touchedBy) found.push({ value: 2, label: touchedBy });
  return found.sort((a, b) => b.value - a.value)[0] ?? null;
}

/** Is this actor immune to this hit (Tenebrous Form: only fire and sunlight hurt)? */
export function tenebrousImmune(actor, fireOrSun) {
  return !fireOrSun && powerActive(actor, "tenebrous");
}

/* -------------------------------------------- */
/*  Placing area templates                      */
/* -------------------------------------------- */

let pending = null;

function startPlacing(preset) {
  const caster = preset === "shroud" ? canvas.tokens?.controlled?.[0] ?? null : null;
  pending = { preset, casterUuid: caster?.actor?.uuid ?? null, casterName: caster?.name ?? "" };
  const control = ui.controls?.controls?.find(c => c.name === "measure");
  if (control) {
    control.activeTool = "circle";
    ui.controls.render();
  }
  ui.notifications.info(t(caster ? "WCA.Area.PlaceCaster" : "WCA.Area.Place", { name: t(`WCA.Area.${preset}`), caster: caster?.name ?? "" }));
}

function onSceneControls(controls) {
  const measure = controls.find(c => c.name === "measure");
  if (!measure) return;
  for (const [preset, icon] of [["smoke", "fa-solid fa-smog"], ["shroud", "fa-solid fa-cloud-moon"]]) {
    if (measure.tools.some(tool => tool.name === `wca-${preset}`)) continue;
    measure.tools.push({ name: `wca-${preset}`, title: t(`WCA.Area.Tool.${preset}`), icon, button: true, onClick: () => startPlacing(preset) });
  }
}

function onPreCreateTemplate(doc, data, options, userId) {
  if (!pending || userId !== game.user.id) return;
  const p = pending;
  pending = null;
  const preset = AREA_PRESETS[p.preset];
  doc.updateSource({
    fillColor: preset.fillColor,
    borderColor: preset.fillColor,
    [`flags.${MODULE_ID}.area`]: { ...AREA_DEFAULTS, preset: p.preset, firearmsDiff: preset.firearmsDiff, blind: preset.blind, staminaPenalty: preset.staminaPenalty, casterUuid: p.casterUuid, casterName: p.casterName }
  });
}

/* -------------------------------------------- */
/*  Darkness light for blinding areas (GM)      */
/* -------------------------------------------- */

function lightData(tpl) {
  const radius = tpl.t === "circle" ? tpl.distance : tpl.distance / 2;
  return { x: tpl.x, y: tpl.y, config: { negative: true, dim: radius, bright: radius }, flags: { [MODULE_ID]: { areaTemplate: tpl.id } } };
}

function wantsLight(tpl) {
  const fx = areaFlag(tpl);
  return !!fx?.blind && tpl.t === "circle" && game.settings.get(MODULE_ID, "shroudDarkness");
}

async function syncLight(tpl) {
  if (!game.users.activeGM?.isSelf || !tpl.parent) return;
  const scene = tpl.parent;
  const existing = scene.lights.filter(l => l.getFlag(MODULE_ID, "areaTemplate") === tpl.id);
  if (!wantsLight(tpl)) {
    if (existing.length) await scene.deleteEmbeddedDocuments("AmbientLight", existing.map(l => l.id));
    return;
  }
  if (existing.length) await existing[0].update(lightData(tpl));
  else await scene.createEmbeddedDocuments("AmbientLight", [lightData(tpl)]);
}

async function deleteLight(tpl) {
  if (!game.users.activeGM?.isSelf || !tpl.parent) return;
  const ids = tpl.parent.lights.filter(l => l.getFlag(MODULE_ID, "areaTemplate") === tpl.id).map(l => l.id);
  if (ids.length) await tpl.parent.deleteEmbeddedDocuments("AmbientLight", ids);
}

/* -------------------------------------------- */
/*  Template config sheet                       */
/* -------------------------------------------- */

function onRenderTemplateConfig(app, html) {
  const tpl = app.document ?? app.object;
  if (!tpl) return;
  const root = html[0] ?? html;
  if (root.querySelector(".wca-area")) return;
  const fx = areaFlag(tpl);
  const div = document.createElement("fieldset");
  div.className = "wca-area";
  const legend = `<legend>${t("WCA.Area.Title")}</legend>`;
  if (!fx) {
    div.innerHTML = `${legend}<div class="form-group"><label>${t("WCA.Area.Make")}</label><div class="form-fields">
      <button type="button" data-preset="smoke">${t("WCA.Area.smoke")}</button>
      <button type="button" data-preset="shroud">${t("WCA.Area.shroud")}</button>
      <button type="button" data-preset="custom">${t("WCA.Area.custom")}</button></div></div>`;
    for (const b of div.querySelectorAll("[data-preset]")) {
      b.addEventListener("click", async event => {
        event.preventDefault();
        const p = AREA_PRESETS[b.dataset.preset] ?? { firearmsDiff: 0, blind: false, staminaPenalty: 0 };
        await tpl.setFlag(MODULE_ID, "area", { ...AREA_DEFAULTS, preset: b.dataset.preset, firearmsDiff: p.firearmsDiff, blind: p.blind, staminaPenalty: p.staminaPenalty });
        app.render();
      });
    }
  }
  else {
    const esc = v => String(v ?? "").replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    div.innerHTML = `${legend}
      <div class="form-group"><label>${t("WCA.Area.Name")}</label><div class="form-fields"><input type="text" data-key="name" value="${esc(fx.name)}" placeholder="${esc(areaName({ ...fx, name: "" }))}"/></div></div>
      <div class="form-group"><label title="${t("WCA.Area.FirearmsHint")}">${t("WCA.Area.Firearms")}</label><div class="form-fields"><input type="number" data-key="firearmsDiff" value="${fx.firearmsDiff}"/></div></div>
      <div class="form-group"><label title="${t("WCA.Area.BlindHint")}">${t("WCA.Area.BlindField")}</label><div class="form-fields"><input type="checkbox" data-key="blind" ${fx.blind ? "checked" : ""}/></div></div>
      <div class="form-group"><label title="${t("WCA.Area.StaminaHint")}">${t("WCA.Area.Stamina")}</label><div class="form-fields"><input type="number" data-key="staminaPenalty" value="${fx.staminaPenalty}"/></div></div>
      <p class="hint">${fx.casterUuid ? t("WCA.Area.Caster", { name: esc(fx.casterName) }) : t("WCA.Area.NoCaster")}
        <a data-action="caster">${t("WCA.Area.SetCaster")}</a> · <a data-action="remove">${t("WCA.Area.Remove")}</a></p>`;
    for (const input of div.querySelectorAll("[data-key]")) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const k = input.dataset.key;
        const v = input.type === "checkbox" ? input.checked : input.type === "number" ? num(input.value) : input.value.trim();
        tpl.setFlag(MODULE_ID, "area", { ...fx, [k]: v });
      });
    }
    div.querySelector("[data-action=caster]").addEventListener("click", async event => {
      event.preventDefault();
      const tok = canvas.tokens?.controlled?.[0];
      await tpl.setFlag(MODULE_ID, "area", { ...fx, casterUuid: tok?.actor?.uuid ?? null, casterName: tok?.name ?? "" });
      app.render();
    });
    div.querySelector("[data-action=remove]").addEventListener("click", async event => {
      event.preventDefault();
      await tpl.unsetFlag(MODULE_ID, "area");
      app.render();
    });
  }
  const form = root.querySelector("form") ?? root;
  const footer = form.querySelector("footer, .sheet-footer, button[type=submit]");
  if (footer) footer.before(div);
  else form.append(div);
  app.setPosition?.({ height: "auto" });
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

export function registerObtenebrationHooks() {
  Hooks.on("getSceneControlButtons", onSceneControls);
  Hooks.on("preCreateMeasuredTemplate", onPreCreateTemplate);
  Hooks.on("renderMeasuredTemplateConfig", onRenderTemplateConfig);
  const sync = tpl => syncLight(tpl).catch(err => log.error("area light failed", err));
  Hooks.on("createMeasuredTemplate", sync);
  Hooks.on("updateMeasuredTemplate", sync);
  Hooks.on("deleteMeasuredTemplate", tpl => deleteLight(tpl).catch(err => log.error("area light failed", err)));
}
