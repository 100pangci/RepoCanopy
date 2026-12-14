import {
  account,
  boundedText,
  configurationURL,
  LIMIT,
  parseLayout,
  publicExport,
  empty,
  type VisibilityPolicy,
  repoName,
  targetFromURL,
  type Layout,
  type Target,
} from "./protocol.ts";
import { viewer } from "./github/page.ts";
import { parsePrivateLayout, type PrivateLayout } from "./private-layout.ts";
import {
  reactRepoRecord,
  reactState,
  serializedLines,
} from "./react-embedded.ts";

// Only definitive access failures revoke a valid private lease immediately.
export class AccessLost extends Error {}
export type ConfigKind = "public" | "private";
export type RemoteState = {
  kind: ConfigKind;
  owner: string;
  repo: string;
  branch: string;
  path: string;
  body: string | null;
};
const API = "https://api.github.com";
const WEB = "https://github.com";
export function destination(target: Target, kind: ConfigKind) {
  if (!account(target.owner)) throw Error("Invalid owner");
  const owner = target.owner.toLowerCase();
  return {
    owner,
    repo:
      kind === "private"
        ? "repocanopy-private"
        : target.organization
          ? ".github"
          : owner,
    path:
      kind === "private" || target.organization
        ? "repository-folders.json"
        : ".github/repository-folders.json",
  };
}
export function branchPath(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9._/-]{1,200}$/.test(value) ||
    value.split("/").some((x) => !x || x === "." || x === "..")
  )
    throw Error("Unrecognized branch");
  return value.split("/").map(encodeURIComponent).join("/");
}
const apiRead = (url: string, signal?: AbortSignal, raw = false) =>
  fetch(url, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: {
      Accept: raw
        ? "application/vnd.github.raw+json"
        : "application/vnd.github+json",
    },
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
      : AbortSignal.timeout(12000),
  });
export async function freshPublicNames(target: Target, signal?: AbortSignal) {
  const { owner } = destination(target, "public");
  const names = new Set<string>();
  const seen = new Set<string>();
  for (let page = 1; page <= 100; page++) {
    const response = await apiRead(
      API +
        "/" +
        (target.organization ? "orgs" : "users") +
        "/" +
        owner +
        "/repos?per_page=100&page=" +
        page +
        "&type=public",
      signal,
    );
    if (!response.ok) throw Error("Cannot verify repository visibility");
    const rows: unknown = JSON.parse(
      await boundedText(response, 4 * 1024 * 1024),
    );
    if (!Array.isArray(rows) || rows.length > 100)
      throw Error("Unrecognized public inventory");
    for (const r of rows) {
      if (
        typeof r?.name === "string" &&
        r.owner?.login?.toLowerCase() === owner
      ) {
        const name = r.name.toLowerCase();
        if (seen.has(name))
          throw Error("Public inventory changed during pagination");
        seen.add(name);
      }
      if (
        r?.private === false &&
        r.visibility === "public" &&
        r.owner?.login?.toLowerCase() === owner &&
        repoName(r.name)
      )
        names.add(r.name.toLowerCase());
    }
    if (
      rows.length < 100 &&
      !/rel="next"/.test(response.headers.get("link") ?? "")
    )
      return names;
  }
  throw Error("Public inventory limit");
}
export async function projectPublic(
  target: Target,
  layout: Layout,
  policies: readonly VisibilityPolicy[],
  signal: AbortSignal,
  previous?: Layout | null,
) {
  const names = await freshPublicNames(target, signal);
  const published =
    previous === undefined ? await readPublicLayout(target, signal) : previous;
  signal.throwIfAborted();
  return {
    names,
    published,
    layout: publicExport(layout, names, policies, published ?? empty()),
  };
}

export async function readPublicLayout(
  target: Target,
  signal?: AbortSignal,
): Promise<Layout | null> {
  const response = await apiRead(configurationURL(target), signal, true);
  if (response.status === 404) return null;
  if (!response.ok) throw Error("Public configuration unavailable");
  return parseLayout(await boundedText(response, LIMIT.bytes));
}
export async function readPublicState(
  target: Target,
  signal?: AbortSignal,
): Promise<RemoteState> {
  const d = destination(target, "public");
  const response = await apiRead(
    API + "/repos/" + d.owner + "/" + d.repo,
    signal,
  );
  if (!response.ok) throw Error("Public configuration repository unavailable");
  const meta = JSON.parse(await boundedText(response, 128 * 1024));
  if (
    meta.full_name?.toLowerCase() !== d.owner + "/" + d.repo ||
    meta.private !== false ||
    meta.visibility !== "public"
  )
    throw Error("Unverified public repository");
  branchPath(meta.default_branch);
  const file = await apiRead(
    configurationURL(target) +
      "?ref=" +
      encodeURIComponent(meta.default_branch),
    signal,
    true,
  );
  if (file.status !== 404 && !file.ok)
    throw Error("Public configuration unavailable");
  const body =
    file.status === 404
      ? null
      : JSON.stringify(parseLayout(await boundedText(file, LIMIT.bytes)));
  return { ...d, kind: "public", branch: meta.default_branch, body };
}

// Experimental same-origin probe. No credentials are extracted; redirects
// are rejected. Only the fixed repository and fixed filename may be requested.
async function webPage(
  path: string,
  identity: string,
  signal?: AbortSignal,
  missing = false,
): Promise<Document | null> {
  const url = WEB + path;
  const response = await fetch(url, {
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
      : AbortSignal.timeout(12000),
  });
  // A missing file under an already verified private repository is not an
  // access denial. Callers may ask for that single, bounded absence result.
  if (missing && response.status === 404) return null;
  if ([401, 403, 404].includes(response.status))
    throw new AccessLost("GitHub access unavailable");
  if (!response.ok || response.url !== url)
    throw Error("GitHub page unavailable");
  const doc = new DOMParser().parseFromString(
    await boundedText(response, 8 * 1024 * 1024),
    "text/html",
  );
  if (viewer(doc) !== identity)
    throw new AccessLost("Session identity changed");
  return doc;
}

function privateProof(doc: Document, owner: string, repo: string) {
  const meta = (name: string) =>
    doc.querySelector('meta[name="' + name + '"]')?.getAttribute("content");
  if (
    meta("octolytics-dimension-repository_nwo")?.toLowerCase() !==
    owner + "/" + repo
  )
    throw new AccessLost("Private repository visibility not verified");
  // Classic pages expose public=false plus the header label. React pages omit
  // that meta; require the serialized repo record to be private and to carry
  // the same repository id as the page metadata.
  if (meta("octolytics-dimension-repository_public") === "false") {
    const header = doc.querySelector("#repository-container-header");
    if (
      header &&
      [...header.querySelectorAll(".Label")].some(
        (el) => el.textContent?.trim() === "Private",
      )
    )
      return;
  }
  const repoId = meta("octolytics-dimension-repository_id");
  const record = reactRepoRecord(reactState(doc));
  if (!repoId || record.id !== repoId || record.private !== true)
    throw new AccessLost("Private visibility not confirmed");
}

type CodePayload = {
  react?: boolean;
  repo?: { defaultBranch?: string };
  refInfo?: { name?: string };
  path?: string;
  tree?: { items?: unknown; totalCount?: unknown };
  blob?: { rawLines?: unknown };
};

function embeddedCode(doc: Document): CodePayload {
  const raw = doc.querySelector(
    'react-app[app-name="react-code-view"] script[data-target="react-app.embeddedData"][type="application/json"]',
  )?.textContent;
  if (raw) {
    if (new TextEncoder().encode(raw).length > 4 * 1024 * 1024)
      throw Error("Unrecognized GitHub code page");
    const data = JSON.parse(raw) as { payload?: CodePayload };
    if (!data?.payload || typeof data.payload !== "object")
      throw Error("Missing code page payload");
    return data.payload;
  }
  // Current React code view: repository and file lines live in inline
  // streaming state. Only these bounded literal fields are read.
  const state = reactState(doc);
  const record = reactRepoRecord(state);
  if (!record.branch) throw Error("Missing default branch");
  const lines = serializedLines(state, "rawLines");
  return {
    react: true,
    repo: { defaultBranch: record.branch },
    refInfo: { name: record.branch },
    ...(lines ? { blob: { rawLines: lines } } : {}),
  };
}
export async function readPrivateState(
  target: Target,
  identity: string,
  signal?: AbortSignal,
): Promise<RemoteState> {
  if (!account(identity)) throw Error("Session unavailable");
  const d = destination(target, "private");
  const root = "/" + d.owner + "/" + d.repo;
  const doc = await webPage(root, identity, signal);
  if (!doc) throw Error("Private repository unavailable");
  privateProof(doc, d.owner, d.repo);
  const data = embeddedCode(doc);
  const branch = data.repo?.defaultBranch;
  if (typeof branch !== "string") throw Error("Missing default branch");
  const encoded = branchPath(branch);
  const react = data.react === true;
  // Classic pages can prove file absence from a complete tree listing. A 404
  // on an authenticated HTML page might otherwise mean denied access.
  if (
    !react &&
    data.tree?.items &&
    Array.isArray(data.tree.items) &&
    Number.isInteger(data.tree.totalCount) &&
    data.tree.items.length === data.tree.totalCount &&
    !data.tree.items.some((item: { name?: string }) => item.name === d.path)
  )
    return { ...d, kind: "private", branch, body: null };
  const blob = await webPage(
    root + "/blob/" + encoded + "/" + d.path,
    identity,
    signal,
    // The private repository itself was just verified above, so a missing
    // blob is a missing configuration, not an access denial.
    react,
  );
  if (!blob) {
    // A file 404 may also mean permission disappeared between the two reads.
    const recheck = await webPage(root, identity, signal);
    if (!recheck) throw new AccessLost("Private access unavailable");
    privateProof(recheck, d.owner, d.repo);
    if (embeddedCode(recheck).repo?.defaultBranch !== branch)
      throw Error("Private branch changed");
    return { ...d, kind: "private", branch, body: null };
  }
  privateProof(blob, d.owner, d.repo);
  const payload = embeddedCode(blob);
  if (
    (!react && payload.path !== d.path) ||
    (payload.refInfo?.name ?? branch) !== branch
  )
    throw Error("Unexpected private file");
  const lines = payload.blob?.rawLines;
  if (!Array.isArray(lines) || !lines.every((line) => typeof line === "string"))
    throw Error("Private file content unavailable");
  const raw = lines.join("\n");
  const body = JSON.stringify(parsePrivateLayout(raw));
  return { ...d, kind: "private", branch, body };
}
export function asPrivate(state: RemoteState): PrivateLayout {
  if (state.kind !== "private" || state.body === null)
    throw Error("No private configuration");
  return parsePrivateLayout(state.body);
}
export function asPublic(state: RemoteState): Layout | null {
  if (state.kind !== "public") throw Error("Not public");
  return state.body === null ? null : parseLayout(state.body);
}
export function editorURL(state: RemoteState): string {
  const root = WEB + "/" + state.owner + "/" + state.repo;
  const branch = branchPath(state.branch);
  return state.body === null
    ? root + "/new/" + branch + "?filename=" + encodeURIComponent(state.path)
    : root + "/edit/" + branch + "/" + state.path;
}

export async function verifyViewer(
  url: string,
  identity: string,
  signal?: AbortSignal,
) {
  if (!account(identity) || !targetFromURL(url) || location.href !== url)
    throw Error("Invalid session check");
  const u = new URL(url);
  await webPage(u.pathname + u.search, identity, signal);
  if (location.href !== url || viewer(document) !== identity)
    throw new AccessLost("Session changed");
}

// Organization membership is not proof of write permission. Require access to
// the native editor for the exact target and its verified default branch.
export async function verifyEditorContext(
  state: RemoteState,
  identity: string,
  signal?: AbortSignal,
) {
  const u = new URL(editorURL(state));
  const doc = await webPage(u.pathname + u.search, identity, signal);
  const nwo = doc
    ?.querySelector('meta[name="octolytics-dimension-repository_nwo"]')
    ?.getAttribute("content")
    ?.toLowerCase();
  if (!doc || nwo !== state.owner + "/" + state.repo)
    throw new AccessLost("Native editor context changed");
  return doc;
}

export async function verifyEditorAccess(
  target: Target,
  identity: string,
  signal?: AbortSignal,
  state?: RemoteState,
) {
  const expected = state ?? (await readPublicState(target, signal));
  const doc = await verifyEditorContext(expected, identity, signal);
  if (
    !doc.querySelector(
      'react-app[app-name="react-code-editor"], react-app[app-name="react-file-editor"], #file-name, input[name="filename"], textarea[name="value"], [data-testid="code-editor"]',
    )
  )
    throw new AccessLost("Native edit permission unavailable");
}
