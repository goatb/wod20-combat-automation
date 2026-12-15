import { MODULE_ID } from "./config.js";
import { getAttribute, getAbility, disciplineRating } from "./actor-data.js";
import { rollPool } from "./dice.js";
import { spendBlood, hasBlood } from "./blood.js";
import { obtenebrationRating, hasPower, powerName } from "./obtenebration.js";
import { asGM, hasRelay, setSocketHandlers } from "./socket.js";
import { log } from "./logger.js";

/**
 * Arms of the Abyss (V20 p. 189). Table approach: the tentacles attack through a "Tentacle" weapon on the vampire
 * (Strength and Dexterity from Obtenebration + Potence / Celerity, see actor-data), and tokens on the map
 * stand for them so they can be hit: 4 health levels, soak bashing and lethal with the vampire's Stamina + Fortitude,
 * no soak against aggravated.
 */

const t = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);
const num = v => Number.isFinite(parseInt(v)) ? parseInt(v) : 0;

export const TENTACLE_ICON = `modules/${MODULE_ID}/icons/tentacle.svg`;

export function isTentacleWeapon(item) {
  return !!item?.getFlag?.(MODULE_ID, "tentacle");
}

/** Strength and Dexterity of the caster's tentacles. */
export function tentacleStats(actor) {
  const obt = obtenebrationRating(actor);
  return { strength: obt + disciplineRating(actor, "potence"), dexterity: obt + disciplineRating(actor, "celerity") };
}

async function ensureWeapon(actor) {
  if (actor.items.some(isTentacleWeapon)) return;
  await actor.createEmbeddedDocuments("Item", [{
    name: t("WCA.Tentacle.Weapon"),
    type: "Melee Weapon",
    img: TENTACLE_ICON,
    system: {
      isnatural: true,
      attack: { attribute: "dexterity", ability: "brawl", accuracy: 0, isrollable: true },
      damage: { attribute: "strength", bonus: 1, type: "lethal", isrollable: true },
      difficulty: 6
    },
    flags: { [MODULE_ID]: { tentacle: true } }
  }]);
}

/* -------------------------------------------- */
/*  Tokens (GM side)                            */
/* -------------------------------------------- */

function healthData() {
  const levels = { bruised: [1, 0], hurt: [1, -1], injured: [1, -1], wounded: [1, -2], mauled: [0, -2], crippled: [0, -5], incapacitated: [0, 0] };
  const out = {};
  for (const [k, [v, pen]] of Object.entries(levels)) out[k] = { value: v, total: v, penalty: pen, label: `wod.health.${k}` };
  out.damage = { bashing: 0, lethal: 0, aggravated: 0, woundlevel: "", woundpenalty: 0 };
  return out;
}

/** World actor used by one vampire's tentacle tokens, kept in step with the vampire's Stamina and Fortitude. */
async function tentacleActor(caster) {
  const stamina = getAttribute(caster, "stamina").value;
  const fortitude = disciplineRating(caster, "fortitude");
  const stats = tentacleStats(caster);
  const system = {
    "attributes.stamina.value": stamina, "attributes.stamina.total": stamina,
    "attributes.strength.value": stats.strength, "attributes.strength.total": stats.strength,
    "attributes.dexterity.value": stats.dexterity, "attributes.dexterity.total": stats.dexterity,
    "settings.soak.aggravated.isrollable": false
  };
  const key = caster.isToken ? caster.token.id : caster.id;
  let actor = game.actors.find(a => a.getFlag(MODULE_ID, "tentacleOf") === key);
  if (!actor) {
    actor = await Actor.create({
      name: t("WCA.Tentacle.ActorName", { name: caster.name }),
      type: "Creature",
      img: TENTACLE_ICON,
      ownership: foundry.utils.deepClone(caster.ownership ?? caster.baseActor?.ownership ?? {}),
      // iscreated: skip the system's new-actor setup, which would rewrite the attributes after this.
      system: { settings: { iscreated: true, version: game.system.version }, health: healthData(), traits: { health: { totalhealthlevels: { value: 4, max: 4 } } } },
      prototypeToken: { name: t("WCA.Tentacle.Token"), texture: { src: TENTACLE_ICON }, actorLink: false },
      flags: { [MODULE_ID]: { tentacleOf: key } }
    });
  }
  const update = {};
  for (const [k, v] of Object.entries(system)) update[`system.${k}`] = v;
  await actor.update(update);
  const fort = actor.items.find(i => i.type === "Power" && i.name.toLowerCase() === "fortitude");
  if (fortitude && !fort) await actor.createEmbeddedDocuments("Item", [{ name: "Fortitude", type: "Power", system: { type: "wod.types.discipline", value: fortitude } }]);
  else if (fort && num(fort.system.value) !== fortitude) await fort.update({ "system.value": fortitude });
  return actor;
}

/** Free grid spots around a token, nearest first. */
function spotsAround(tokenDoc, n) {
  const scene = tokenDoc.parent;
  const size = scene.grid.size;
  const taken = new Set(scene.tokens.map(td => `${Math.round(td.x / size)},${Math.round(td.y / size)}`));
  const cx = Math.round(tokenDoc.x / size), cy = Math.round(tokenDoc.y / size);
  const w = tokenDoc.width, h = tokenDoc.height;
  const spots = [];
  for (let r = 1; spots.length < n && r < 6; r++) {
    for (let dx = -r; dx < w + r; dx++) for (let dy = -r; dy < h + r; dy++) {
      const ring = dx === -r || dy === -r || dx === w + r - 1 || dy === h + r - 1;
      const key = `${cx + dx},${cy + dy}`;
      if (!ring || taken.has(key)) continue;
      taken.add(key);
      spots.push({ x: (cx + dx) * size, y: (cy + dy) * size });
      if (spots.length >= n) break;
    }
  }
  return spots;
}

/** GM: place n tentacle tokens next to the caster's token. */
export async function gmSummonTentacles(tokenUuid, n) {
  const tokenDoc = fromUuidSync(tokenUuid);
  if (!tokenDoc?.actor || n < 1) return 0;
  const actor = await tentacleActor(tokenDoc.actor);
  const existing = tokenDoc.parent.tokens.filter(td => td.actorId === actor.id).length;
  const proto = (await actor.getTokenDocument()).toObject();
  const data = spotsAround(tokenDoc, n).map((p, i) => ({
    ...proto, ...p, name: `${t("WCA.Tentacle.Token")} ${existing + i + 1}`, disposition: tokenDoc.disposition, actorLink: false
  }));
  await tokenDoc.parent.createEmbeddedDocuments("Token", data);
  return data.length;
}

/** GM: remove the caster's tentacle tokens from its scene. */
export async function gmDismissTentacles(tokenUuid) {
  const tokenDoc = fromUuidSync(tokenUuid);
  if (!tokenDoc?.actor) return 0;
  const key = tokenDoc.actor.isToken ? tokenDoc.id : tokenDoc.actor.id;
  const actor = game.actors.find(a => a.getFlag(MODULE_ID, "tentacleOf") === key);
  if (!actor) return 0;
  const ids = tokenDoc.parent.tokens.filter(td => td.actorId === actor.id).map(td => td.id);
  if (ids.length) await tokenDoc.parent.deleteEmbeddedDocuments("Token", ids);
  return ids.length;
}

async function runGM(name, fn, ...args) {
  if (game.user.isGM) return fn(...args);
  if (!hasRelay()) return ui.notifications.warn(t("WCA.Tentacle.NoGM")), 0;
  return asGM(name, ...args);
}

/* -------------------------------------------- */
/*  Summon dialog (owner side)                  */
/* -------------------------------------------- */

async function summon(actor, tokenDoc) {
  if (hasBlood(actor) && !(await spendBlood(actor, 1))) return;
  const man = getAttribute(actor, "manipulation");
  const occ = getAbility(actor, "occult");
  const dice = man.value + occ.value;
  const { roll, result } = await rollPool({ dice, difficulty: 7, kind: "standard" });
  const n = result.outcome === "botch" ? 0 : result.total;
  await ensureWeapon(actor);
  const placed = n > 0 ? await runGM("summonTentacles", gmSummonTentacles, tokenDoc.uuid, n) : 0;
  const stats = tentacleStats(actor);
  const faces = result.dice.map(d => d.value).join(", ");
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor, token: tokenDoc }),
    rolls: roll ? [roll] : [],
    content: `<div class="wca-card"><div class="wca-section"><div class="wca-section-title"><span>${powerName(actor, "arms")}</span></div>`
      + `<div class="wca-pool">${t("WCA.Tentacle.Pool", { man: man.value, occ: occ.value, faces: faces || "—", n: result.total })}</div>`
      + `<div class="wca-note">${n > 0 ? t("WCA.Tentacle.Summoned", { n: placed, str: stats.strength, dex: stats.dexterity }) : t(result.outcome === "botch" ? "WCA.Tentacle.Botch" : "WCA.Tentacle.Failed")}</div></div></div>`
  });
}

export async function tentaclePrompt(actor, tokenDoc) {
  const stats = tentacleStats(actor);
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: powerName(actor, "arms") },
    content: `<p>${t("WCA.Tentacle.Explain", { str: stats.strength, dex: stats.dexterity })}</p>`,
    buttons: [
      { action: "summon", label: t("WCA.Tentacle.Summon"), icon: "fa-solid fa-dice", default: true },
      { action: "dismiss", label: t("WCA.Tentacle.Dismiss"), icon: "fa-solid fa-trash" }
    ],
    rejectClose: false
  });
  if (choice === "summon") return summon(actor, tokenDoc);
  if (choice === "dismiss") {
    const n = await runGM("dismissTentacles", gmDismissTentacles, tokenDoc.uuid);
    ui.notifications.info(t("WCA.Tentacle.Dismissed", { n }));
  }
}

export function canSummonTentacles(actor) {
  return hasPower(actor, "arms");
}

export function addTentacleHudButton(actor, token, column) {
  if (!canSummonTentacles(actor)) return;
  const btn = document.createElement("div");
  btn.className = "control-icon wca-hud-tentacle";
  btn.title = powerName(actor, "arms");
  btn.innerHTML = `<img src="${TENTACLE_ICON}" width="36" height="36" alt=""/>`;
  btn.addEventListener("click", event => {
    event.preventDefault();
    tentaclePrompt(actor, token.document).catch(err => log.error("tentacles failed", err));
  });
  column.append(btn);
}

setSocketHandlers({ summonTentacles: gmSummonTentacles, dismissTentacles: gmDismissTentacles });
