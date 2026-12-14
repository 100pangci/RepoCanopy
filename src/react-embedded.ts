// Current GitHub code pages stream React state into inline scripts using a
// compact serializer. RepoCanopy reads only bounded literal fields from it:
// repository visibility/branch and the raw file lines. Nothing is executed and
// unrelated state (including session or upload data) is never returned.

const stateLimit = 8 * 1024 * 1024;

/** Inline React streaming state only; external bundles are ignored. */
export function reactState(doc: Document): string {
  const parts: string[] = [];
  let size = 0;
  for (const script of doc.querySelectorAll("script:not([src])")) {
    const text = script.textContent ?? "";
    if (!text.includes("repo:$R[") && !text.includes("rawLines:$R[")) continue;
    size += text.length;
    if (size > stateLimit) throw Error("React page state too large");
    parts.push(text);
  }
  if (!parts.length) throw Error("Unrecognized GitHub React page");
  return parts.join("\n");
}

export type ReactRepoRecord = {
  id: string | null;
  branch: string | null;
  private: boolean | null;
};

export function reactRepoRecord(state: string): ReactRepoRecord {
  for (const match of state.matchAll(/repo:\$R\[\d+\]=\{([^{}]*)\}/g)) {
    const text = match[1];
    const id = /\bid:(\d+)/.exec(text)?.[1] ?? null;
    const branch = /\bdefaultBranch:"([^"]{1,200})"/.exec(text)?.[1] ?? null;
    const isPrivate = /\bisPrivate:(!0|!1|true|false|0|1)/.exec(text)?.[1];
    const direct = /\bprivate:(!0|!1|true|false|0|1)/.exec(text)?.[1];
    const privateFlag =
      isPrivate === "!0" ||
      isPrivate === "true" ||
      isPrivate === "1" ||
      direct === "!0" ||
      direct === "true" ||
      direct === "1"
        ? true
        : isPrivate === "!1" ||
            isPrivate === "false" ||
            isPrivate === "0" ||
            direct === "!1" ||
            direct === "false" ||
            direct === "0"
          ? false
          : null;
    if (branch || id || privateFlag !== null)
      return { id, branch, private: privateFlag };
  }
  throw Error("React repository state unavailable");
}

/** Read a serialized literal array such as rawLines:$R[12]=["a","b"]. */
export function serializedLines(state: string, key: string): string[] | null {
  const marker = new RegExp("\\b" + key + ":\\$R\\[\\d+\\]=\\[").exec(state);
  if (!marker) return null;
  const start = marker.index + marker[0].length - 1;
  let depth = 0,
    string = false,
    escaped = false,
    end = -1;
  for (let i = start; i < state.length; i++) {
    if (i - start > stateLimit) break;
    const ch = state[i];
    if (string) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') string = false;
    } else if (ch === '"') string = true;
    else if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (!depth) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;
  try {
    const value: unknown = JSON.parse(state.slice(start, end + 1));
    if (!Array.isArray(value) || value.length > 200_000) return null;
    if (!value.every((line) => typeof line === "string")) return null;
    if (state.slice(end + 1, end + 2000).includes("truncated:!0")) return null;
    return value;
  } catch {
    return null;
  }
}
