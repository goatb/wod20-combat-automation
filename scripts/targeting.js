import { MODULE_ID } from "./config.js";
import { log } from "./logger.js";

/**
 * Alt-click a token to target it (alt+shift-click adds it to your targets).
 * Works on tokens you don't own: normally Foundry ignores clicks on those, so the click
 * permission check is widened while Alt is held.
 */
export function registerAltClickTargeting() {
  const TokenClass = CONFIG.Token.objectClass;
  const proto = TokenClass?.prototype;
  if (!proto?._onClickLeft || !proto?._canControl) {
    log.warn("alt-click targeting unavailable: Token click handlers not found");
    return;
  }

  const active = event => !!event?.altKey && game.settings.get(MODULE_ID, "altClickTarget");

  const canControl = proto._canControl;
  proto._canControl = function(user, event) {
    if (active(event) && this.visible) return true;
    return canControl.call(this, user, event);
  };

  const onClickLeft = proto._onClickLeft;
  proto._onClickLeft = function(event) {
    if (active(event)) {
      event.stopPropagation?.();
      this.setTarget(!this.isTargeted, { releaseOthers: !event.shiftKey });
      return;
    }
    return onClickLeft.call(this, event);
  };
}
