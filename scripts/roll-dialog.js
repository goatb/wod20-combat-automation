import { MODULE_ID, TEMPLATES } from "./config.js";

/** "Dexterity 3 + Firearms 2 − Hurt 1 = 4 dice" */
export function formatPool(parts, total) {
  if (!parts.length) return game.i18n.format("WCA.Card.PoolTotal", { total });
  const text = parts.map((p, i) => {
    const v = Number(p.value) || 0;
    const sign = i === 0 ? (v < 0 ? "−" : "") : (v < 0 ? " − " : " + ");
    return `${sign}${p.label} ${Math.abs(v)}`;
  }).join("");
  return `${text} = ${game.i18n.format("WCA.Card.PoolTotal", { total })}`;
}

/**
 * Pre-roll confirmation dialog. Resolves to the chosen options, or null if cancelled.
 * Skipped (defaults returned) when the client setting is off or `skip` is true.
 */
export async function promptRoll({
  title, parts, baseDice, difficulty = 6, showDifficulty = true,
  showOffhand = false, allowWillpower = false, willpowerAvailable = 0, notes = [], skip = false
}) {
  const defaults = { diceMod: 0, difficulty, diffMod: 0, offhand: false, willpower: false };
  if (skip || !game.settings.get(MODULE_ID, "showRollDialog")) return defaults;

  const content = await renderTemplate(TEMPLATES.rollDialog, {
    summary: formatPool(parts, baseDice),
    difficulty, showDifficulty, showOffhand, allowWillpower, willpowerAvailable, notes
  });

  return new Promise(resolve => {
    let done = false;
    const finish = value => { if (!done) { done = true; resolve(value); } };
    new Dialog({
      title,
      content,
      buttons: {
        roll: {
          icon: '<i class="fa-solid fa-dice-d10"></i>',
          label: game.i18n.localize("WCA.Dialog.Roll"),
          callback: html => {
            const form = html[0].querySelector("form");
            const int = name => parseInt(form.elements[name]?.value) || 0;
            finish({
              diceMod: int("diceMod"),
              difficulty: showDifficulty ? (parseInt(form.elements.difficulty?.value) || difficulty) : difficulty,
              diffMod: showDifficulty ? int("diffMod") : 0,
              offhand: !!form.elements.offhand?.checked,
              willpower: !!form.elements.willpower?.checked
            });
          }
        },
        cancel: {
          icon: '<i class="fa-solid fa-xmark"></i>',
          label: game.i18n.localize("WCA.Dialog.Cancel"),
          callback: () => finish(null)
        }
      },
      default: "roll",
      close: () => finish(null)
    }, { classes: ["dialog", "wca-dialog"] }).render(true);
  });
}
