import { account, targetFromURL, targetKey, type Target } from "./protocol.ts";
import { ext } from "./browser.ts";
import { requestConfig } from "./public-cache.ts";

ext.runtime.onMessage.addListener((msg, sender, reply) => {
  if (
    typeof sender.url !== "string" ||
    msg?.kind !== "config" ||
    !account(msg.owner) ||
    typeof msg.organization !== "boolean"
  )
    return;
  let source: Target | null;
  try {
    source = targetFromURL(sender.url);
  } catch {
    return;
  }
  const t = { owner: msg.owner.toLowerCase(), organization: msg.organization },
    k = targetKey(t);
  if (!source || targetKey(source) !== k) return;
  requestConfig(ext.storage.local, t, msg.force === true).then(
    (value) => reply({ value }),
    () => reply({ value: null }),
  );
  return true;
});
