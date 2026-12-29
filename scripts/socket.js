import { MODULE_ID } from "./config.js";
import { log } from "./logger.js";

/**
 * socketlib relay. Players can't update chat messages they didn't create, so when a player
 * advances someone else's card (e.g. dodging an NPC's attack) the GM's client writes the update.
 */
let socket = null;
const handlers = {};

export function setSocketHandlers(h) {
  Object.assign(handlers, h);
}

export function registerSocket() {
  if (typeof socketlib === "undefined") {
    log.error("socketlib is not active; players can't advance cards they didn't post.");
    return;
  }
  socket = socketlib.registerModule(MODULE_ID);
  socket.register("updateCard", (...args) => handlers.updateCard?.(...args));
  socket.register("autoSoak", (...args) => handlers.autoSoak?.(...args));
  socket.register("updateAreaCard", (...args) => handlers.updateAreaCard?.(...args));
  socket.register("celerityTurns", (...args) => handlers.celerityTurns?.(...args));
  socket.register("healCharm", (...args) => handlers.healCharm?.(...args));
  socket.register("rageOnHurt", (...args) => handlers.rageOnHurt?.(...args));
  socket.register("setSpur", (...args) => handlers.setSpur?.(...args));
  socket.register("summonTentacles", (...args) => handlers.summonTentacles?.(...args));
  socket.register("dismissTentacles", (...args) => handlers.dismissTentacles?.(...args));
}

/** Run a registered handler on the active GM's client. Resolves to its return value. */
export async function asGM(name, ...args) {
  if (!socket) throw new Error("socketlib is not available");
  if (!game.users.activeGM) throw new Error("no GM is connected");
  return socket.executeAsGM(name, ...args);
}

export function hasRelay() {
  return !!socket && !!game.users.activeGM;
}
