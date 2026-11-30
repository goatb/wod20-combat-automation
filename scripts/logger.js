import { MODULE_ID } from "./config.js";

function debugOn() {
  try {
    return game.settings.get(MODULE_ID, "debug");
  }
  catch {
    return false;
  }
}

export const log = {
  debug: (...args) => { if (debugOn()) console.log(`${MODULE_ID} |`, ...args); },
  info: (...args) => console.log(`${MODULE_ID} |`, ...args),
  warn: (...args) => console.warn(`${MODULE_ID} |`, ...args),
  error: (...args) => console.error(`${MODULE_ID} |`, ...args)
};
