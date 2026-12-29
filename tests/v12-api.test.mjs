/**
 * Foundry v12 only. 0.14.2 shipped a call to foundry.utils.escapeHTML (v13) and broke the lore import.
 * These checks read the scripts as text, so nothing a mock supplies can hide such a call.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { install, V12_UTILS } from "./mocks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const scripts = readdirSync(join(root, "scripts")).filter(f => f.endsWith(".js"))
  .map(f => ({ f, src: readFileSync(join(root, "scripts", f), "utf8") }));

/** Namespaces that only exist from v13. */
const V13_ONLY = [/foundry\.applications\.ux\b/, /foundry\.documents\.collections\b/, /foundry\.canvas\.placeables\b/, /foundry\.applications\.handlebars\b/];

test("scripts only use foundry.utils functions that exist in v12", () => {
  const bad = [];
  for (const { f, src } of scripts) {
    for (const m of src.matchAll(/foundry\.utils\.(\w+)/g)) {
      if (V12_UTILS.includes(m[1])) continue;
      // The one allowed reference: config.js's escapeHTML helper, which falls back to Handlebars on v12.
      const line = src.slice(src.lastIndexOf("\n", m.index) + 1, src.indexOf("\n", m.index));
      if (m[1] === "escapeHTML" && f === "config.js" && line.includes("?? Handlebars.escapeExpression")) continue;
      if (m[1] === "escapeHTML" && line.trimStart().startsWith("/**")) continue;
      bad.push(`${f}: foundry.utils.${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("scripts use no v13-only namespaces", () => {
  const bad = scripts.flatMap(({ f, src }) => V13_ONLY.filter(re => re.test(src)).map(re => `${f}: ${re}`));
  assert.deepEqual(bad, []);
});

test("HTML escaping goes through the shared helper in config.js", () => {
  const bad = scripts.filter(({ f, src }) => f !== "config.js" && /escapeHTML\s*\(/.test(src) && !/import\s*{[^}]*escapeHTML[^}]*}\s*from\s*"\.\/config\.js"/.test(src)).map(s => s.f);
  assert.deepEqual(bad, []);
});

test("the mocks supply no foundry.utils function that v12 lacks", () => {
  install();
  const extra = Object.keys(foundry.utils).filter(k => !V12_UTILS.includes(k));
  assert.deepEqual(extra, []);
  assert.equal(foundry.utils.escapeHTML, undefined, "v12 has no foundry.utils.escapeHTML");
  assert.ok(Object.isFrozen(foundry.utils));
});
