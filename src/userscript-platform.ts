import { requestConfig } from "./public-cache.ts";
import { account, targetFromURL, targetKey } from "./protocol.ts";
import type { Storage } from "./browser.ts";
import en from "../_locales/en/messages.json";
import ja from "../_locales/ja/messages.json";
import zhCN from "../_locales/zh_CN/messages.json";
import zhTW from "../_locales/zh_TW/messages.json";

declare function GM_getValue(key: string, fallback?: unknown): unknown;
declare function GM_setValue(key: string, value: unknown): void;
declare function GM_deleteValue(key: string): void;

const local: Storage = {
  async get(key) {
    return { [key]: GM_getValue(key) };
  },
  async set(values) {
    for (const [key, value] of Object.entries(values)) GM_setValue(key, value);
  },
  async remove(key) {
    GM_deleteValue(key);
  },
};
export const ext = {
  storage: { local },
  runtime: {
    id: "repocanopy-userscript",
    async sendMessage(message: unknown) {
      const m = message as {
        kind?: string;
        owner?: string;
        organization?: boolean;
        force?: boolean;
      };
      const target = targetFromURL(location.href);
      if (
        !target ||
        m.kind !== "config" ||
        !account(m.owner) ||
        typeof m.organization !== "boolean" ||
        targetKey(target) !==
          targetKey({
            owner: m.owner,
            organization: m.organization,
          })
      )
        return { value: null };
      // CORS fetch stays credentialless and retains streaming bounds.
      // Avoid conditional headers not consistently permitted by CORS.
      return {
        value: await requestConfig(local, target, m.force === true, false),
      };
    },
  },
};
const language = navigator.language.toLowerCase();
const catalog: Record<string, { message: string }> = language.startsWith("ja")
  ? ja
  : /^(zh-(tw|hk|mo|hant))/.test(language)
    ? zhTW
    : language.startsWith("zh")
      ? zhCN
      : en;
export function tr(key: string, substitutions: string | string[] = []) {
  const args =
    typeof substitutions === "string" ? [substitutions] : substitutions;
  return (catalog[key]?.message ?? key).replace(
    /\$(\d+)/g,
    (_, i) => args[Number(i) - 1] ?? "",
  );
}
