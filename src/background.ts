import {
  configurationURL,
  targetKey,
  targetFromURL,
  account,
  parseLayout,
  validated,
  boundedText,
  LIMIT,
  type Target,
  type Layout,
} from "./protocol.ts";
import { ext } from "./browser.ts";
type Entry = { value: Layout | null; expires: number; etag?: string };
const inflight = new Map<string, Promise<Layout | null>>();
let cooldown = 0;
let queue = Promise.resolve();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function getConfig(t: Target, force: boolean): Promise<Layout | null> {
  const url = configurationURL(t),
    key = "remote:v1:" + targetKey(t);
  let old: Entry | undefined;
  try {
    const saved = (await ext.storage.local.get(key))[key] as Entry | undefined;
    if (saved) {
      if (
        !Number.isFinite(saved.expires) ||
        saved.expires > Date.now() + 86400000
      )
        throw Error();
      old = {
        value: saved.value === null ? null : validated(saved.value),
        expires: saved.expires,
        etag:
          typeof saved.etag === "string" ? saved.etag.slice(0, 256) : undefined,
      };
    }
  } catch {
    await ext.storage.local.remove(key);
  }
  if (!force && old && old.expires > Date.now()) return old.value;
  if (cooldown > Date.now()) return old?.value ?? null;
  const previous = queue;
  let unlock!: () => void;
  queue = new Promise((r) => {
    unlock = r;
  });
  await previous;
  try {
    if (cooldown > Date.now()) return old?.value ?? null;
    await sleep(250);
    const headers: Record<string, string> = {
      Accept: "application/vnd.github.raw+json",
    };
    if (old?.etag) headers["If-None-Match"] = old.etag;
    const response = await fetch(url, {
      headers,
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 429 || response.status === 403) {
      const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
      cooldown = Math.min(
        Date.now() + 3600000,
        Math.max(Date.now() + 60000, reset || 0),
      );
      return old?.value ?? null;
    }
    let entry: Entry;
    if (response.status === 304 && old)
      entry = { ...old, expires: Date.now() + 900000 };
    else if (response.status === 404)
      entry = { value: null, expires: Date.now() + 300000 };
    else if (response.ok)
      entry = {
        value: parseLayout(await boundedText(response, LIMIT.bytes)),
        expires: Date.now() + 900000,
        etag: response.headers.get("etag") ?? undefined,
      };
    else throw new Error("HTTP " + response.status);
    await ext.storage.local.set({ [key]: entry });
    return entry.value;
  } catch {
    return old?.value ?? null;
  } finally {
    unlock();
  }
}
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
  let task = inflight.get(k);
  if (!task && inflight.size >= 8) {
    reply({ value: null });
    return;
  }
  if (!task) {
    task = getConfig(t, msg.force === true).finally(() => inflight.delete(k));
    inflight.set(k, task);
  }
  task.then(
    (value) => reply({ value }),
    () => reply({ value: null }),
  );
  return true;
});
