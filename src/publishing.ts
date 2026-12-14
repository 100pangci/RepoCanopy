import { ext, tr } from "./browser.ts";
import { viewer } from "./github/page.ts";
import { account, flatten, parseLayout, type Target } from "./protocol.ts";
import { parsePrivateLayout } from "./private-layout.ts";
import {
  destination,
  editorURL,
  freshPublicNames,
  readPrivateState,
  readPublicState,
  readPublicLayout,
  verifyEditorAccess,
  verifyEditorContext,
  AccessLost,
  type ConfigKind,
  type RemoteState,
} from "./remote-layout.ts";

type Task = {
  version: 1;
  identity: string;
  target: Target;
  kind: ConfigKind;
  branch: string;
  base: string | null;
  body: string;
  created: number;
  privateGuard?: { branch: string; digest: string };
};
const TTL = 30 * 60 * 1000;
const key = (identity: string, target: Target, kind: ConfigKind) =>
  "publish:v1:" +
  kind +
  ":" +
  identity +
  ":" +
  (target.organization ? "org:" : "user:") +
  target.owner;
const normalize = (kind: ConfigKind, body: string) =>
  JSON.stringify(
    kind === "private" ? parsePrivateLayout(body) : parseLayout(body),
  );
const validIdentity = (identity: string) =>
  account(identity) &&
  identity !== "anonymous" &&
  viewer(document) === identity;
const stateOf = (t: Task): RemoteState => ({
  ...destination(t.target, t.kind),
  kind: t.kind,
  branch: t.branch,
  body: t.base,
});
async function remote(task: Task, signal?: AbortSignal) {
  if (!validIdentity(task.identity)) throw Error("Identity changed");
  const result =
    task.kind === "private"
      ? await readPrivateState(task.target, task.identity, signal)
      : await readPublicState(task.target, signal);
  if (!validIdentity(task.identity) || result.branch !== task.branch)
    throw Error("Identity or branch changed");
  return result;
}
async function verifyPublicBody(task: Task, signal?: AbortSignal) {
  if (task.kind !== "public") return;
  const names = await freshPublicNames(task.target, signal);
  for (const f of flatten(parseLayout(task.body).folders))
    for (const name of f.repositories)
      if (!names.has(name.toLowerCase()))
        throw Error("Repository visibility changed");
}
async function digest(body: string | null) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(body)),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

async function verifyRelatedState(task: Task, signal?: AbortSignal) {
  if (task.kind === "private") {
    const currentPublic = await readPublicLayout(task.target, signal);
    const base = parsePrivateLayout(task.body).base;
    if (
      JSON.stringify(currentPublic ?? { version: 1, folders: [] }) !==
      JSON.stringify(base)
    )
      throw Error("Concurrent public update");
  }
  if (task.privateGuard) {
    const current = await readPrivateState(task.target, task.identity, signal);
    if (
      current.branch !== task.privateGuard.branch ||
      (await digest(current.body)) !== task.privateGuard.digest
    )
      throw Error("Concurrent private update");
  }
  signal?.throwIfAborted();
}

export async function prepare(
  identity: string,
  target: Target,
  state: RemoteState,
  body: string,
  signal?: AbortSignal,
  privateState?: RemoteState,
): Promise<string> {
  if (!validIdentity(identity)) throw Error("Identity unavailable");
  if (!target.organization && target.owner !== identity)
    throw Error("Cannot publish another user's layout");
  const d = destination(target, state.kind);
  if (state.owner !== d.owner || state.repo !== d.repo || state.path !== d.path)
    throw Error("Unexpected publication target");
  const task: Task = {
    version: 1,
    identity,
    target,
    kind: state.kind,
    branch: state.branch,
    base: state.body,
    body: normalize(state.kind, body),
    created: Date.now(),
  };
  const page = location.href;
  if (privateState && task.kind === "public")
    task.privateGuard = {
      branch: privateState.branch,
      digest: await digest(privateState.body),
    };
  await verifyRelatedState(task, signal);
  await verifyPublicBody(task, signal);
  const current = await remote(task, signal);
  if (target.organization)
    await verifyEditorAccess(target, identity, signal, current);
  signal?.throwIfAborted();
  if (current.body !== task.base || location.href !== page)
    throw Error("Remote configuration changed");
  if (!validIdentity(identity)) throw Error("Identity changed");
  await ext.storage.local.set({ [key(identity, target, task.kind)]: task });
  signal?.throwIfAborted();
  return editorURL(stateOf(task));
}
async function load(
  identity: string,
  target: Target,
  kind: ConfigKind,
): Promise<Task | null> {
  const k = key(identity, target, kind);
  try {
    const t = (await ext.storage.local.get(k))[k] as Task | undefined;
    if (!t) return null;
    if (
      t.version !== 1 ||
      t.identity !== identity ||
      t.kind !== kind ||
      t.target?.owner !== target.owner ||
      t.target?.organization !== target.organization ||
      !Number.isFinite(t.created) ||
      Date.now() - t.created > TTL ||
      t.created > Date.now() ||
      (t.base !== null && normalize(kind, t.base) !== t.base) ||
      normalize(kind, t.body) !== t.body ||
      (t.privateGuard !== undefined &&
        (kind !== "public" ||
          typeof t.privateGuard.branch !== "string" ||
          !/^[a-f0-9]{64}$/.test(t.privateGuard.digest)))
    )
      throw Error("Invalid publication");
    editorURL(stateOf(t));
    return t;
  } catch {
    await ext.storage.local.remove(k);
    return null;
  }
}
export async function verifyPublication(
  identity: string,
  target: Target,
  kind: ConfigKind,
  signal?: AbortSignal,
) {
  const task = await load(identity, target, kind);
  if (!task) return "noPending";
  const current = await remote(task, signal);
  if (current.body === task.body) {
    await ext.storage.local.remove(key(identity, target, kind));
    return "published";
  }
  return current.body === task.base ? "pendingCommit" : "publishConflict";
}
export const cancelPublication = (
  identity: string,
  target: Target,
  kind: ConfigKind,
) => ext.storage.local.remove(key(identity, target, kind));

// Native editor handoff. The prepared JSON is filled into GitHub's own editor
// only after a fresh target check. The Commit button is never clicked.
let activePanel: HTMLElement | null = null;
let panelURL = "";
let panelIdentity: string | null = null;
let panelMain: HTMLElement | null = null;
let panelCreated = 0;
let handoff: AbortController | null = null;
let filled: { element: HTMLElement; private: boolean } | null = null;
let panelRecheck: (() => Promise<void>) | null = null;
let recheckAt = 0;
let checkingPanel = false;
export async function revalidatePublishingEditor(force = false) {
  if (!panelRecheck || checkingPanel || (!force && Date.now() < recheckAt))
    return;
  checkingPanel = true;
  try {
    await panelRecheck();
  } finally {
    checkingPanel = false;
    recheckAt = Date.now() + 45000;
  }
}

export function clearPublishingEditor(force = false) {
  if (
    force ||
    (handoff &&
      (location.href !== panelURL ||
        viewer(document) !== panelIdentity ||
        panelMain !== document.querySelector("main") ||
        (panelCreated > 0 && Date.now() - panelCreated > TTL) ||
        (activePanel && !activePanel.isConnected)))
  ) {
    handoff?.abort();
    handoff = null;
    activePanel?.remove();
    activePanel = null;
    if (filled?.private && filled.element.isConnected) {
      // Only clear the actual previous editor, never a freshly queried node.
      if (filled.element instanceof HTMLTextAreaElement)
        fillTextarea(filled.element, "");
      else if (filled.element.isContentEditable) {
        try {
          fillContentEditable(filled.element, "");
        } catch {
          filled.element.textContent = "";
        }
      }
      delete filled.element.dataset.repocanopyFilled;
    }
    filled = null;
    panelMain = null;
    panelCreated = 0;
    panelRecheck = null;
  }
}

function editorCandidates(): HTMLElement[] {
  const main = document.querySelector("main") ?? document.body;
  return [
    ...main.querySelectorAll<HTMLElement>(
      '.cm-content[contenteditable="true"], [data-testid="code-editor"] .cm-content, .CodeMirror textarea, textarea#code-editor, textarea[name="value"], textarea[data-testid*="editor"]',
    ),
  ].filter(
    (element) =>
      element.isConnected &&
      !element.closest(
        "[data-repocanopy-publish], [data-repocanopy], .rc-dialog",
      ) &&
      !(element as HTMLTextAreaElement).readOnly &&
      !(element as HTMLTextAreaElement).disabled &&
      element.getAttribute("aria-label") !== "Search" &&
      !element.closest('input[type="search"]'),
  );
}

function fillTextarea(element: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function fillContentEditable(element: HTMLElement, value: string) {
  element.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(element);
  selection?.removeAllRanges();
  selection?.addRange(range);
  const inserted = document.execCommand("insertText", false, value);
  if (!inserted) throw Error("Native editor rejected text");
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

export async function waitForEditor<T>(
  find: () => T | null,
  valid: () => boolean,
  signal: AbortSignal,
  attempts = 40,
  delay = 250,
): Promise<T | null> {
  for (let i = 0; i < attempts; i++) {
    if (signal.aborted || !valid()) return null;
    const candidate = find();
    if (candidate) return candidate;
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
  }
  return null;
}

function filenameMatches(main: HTMLElement, path: string): boolean {
  const name = main.querySelector<HTMLInputElement>(
    'input[name="filename"], input[data-testid="file-name-input"], input[aria-label="Name your file…"]',
  );
  const creating = new URL(location.href).pathname.split("/")[3] === "new";
  if (!name) return !creating;
  return (
    name.value === path || (!creating && name.value === path.split("/").at(-1))
  );
}
function exactEditor(main: HTMLElement, path: string): HTMLElement | null {
  if (!filenameMatches(main, path)) return null;
  const candidates = editorCandidates().filter((el) => main.contains(el));
  // Ambiguous editor shapes must use the explicit clipboard fallback.
  return candidates.length === 1 ? candidates[0] : null;
}

export async function attachPublishingEditor() {
  clearPublishingEditor();
  const identity = viewer(document);
  const url = location.href;
  if (!identity || !validIdentity(identity)) return;
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  if (
    parts.length < 4 ||
    !account(parts[0]) ||
    !["edit", "new"].includes(parts[2])
  )
    return;
  if (handoff || document.querySelector("[data-repocanopy-publish]")) return;
  const main = document.querySelector("main");
  if (!main) return;
  const controller = new AbortController();
  handoff = controller;
  panelURL = url;
  panelIdentity = identity;
  panelMain = main;
  const signal = controller.signal;
  const valid = () =>
    !signal.aborted &&
    handoff === controller &&
    location.href === url &&
    validIdentity(identity) &&
    main.isConnected &&
    document.querySelector("main") === main;
  const owner = parts[0].toLowerCase();
  const kind = parts[1] === "repocanopy-private" ? "private" : "public";
  for (const organization of [false, true]) {
    const target = { owner, organization };
    const task = await load(identity, target, kind);
    if (!valid()) return;
    if (!task || editorURL(stateOf(task)) !== url) continue;
    const panel = document.createElement("section");
    panel.dataset.repocanopyPublish = "true";
    panel.className = "rc-publish-panel rc-publish-handoff";
    const heading = document.createElement("h3");
    heading.className = "rc-publish-heading";
    heading.textContent = tr("publishLayoutTitle");
    const note = document.createElement("p");
    note.className = "rc-publish-note";
    note.textContent = tr("nativeCommitGuide");
    const status = document.createElement("p");
    status.className = "rc-publish-notice";
    status.setAttribute("role", "status");
    status.textContent = tr("checking");
    const actions = document.createElement("div");
    actions.className = "rc-publish-actions";
    const fill = document.createElement("button");
    fill.type = "button";
    fill.className = "btn btn-sm btn-primary";
    fill.textContent = tr("fillEditor");
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "btn btn-sm";
    copy.textContent = tr("copyPrepared");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-sm";
    cancel.textContent = tr("cancelPending");
    actions.append(fill, copy, cancel);
    panel.append(heading, note, actions, status);
    main.prepend(panel);
    activePanel = panel;
    panelCreated = task.created;
    panelURL = url;
    panelIdentity = identity;

    const freshTask = async () => {
      const currentTask = await load(identity, target, kind);
      if (
        !currentTask ||
        currentTask.created !== task.created ||
        currentTask.body !== task.body
      )
        throw Error("Publication expired");
      const current = await remote(currentTask, signal);
      if (current.body !== currentTask.base) throw Error("Concurrent edit");
      await verifyRelatedState(currentTask, signal);
      await verifyEditorContext(current, identity, signal);
      await verifyPublicBody(currentTask, signal);
      const finalTask = await load(identity, target, kind);
      if (JSON.stringify(finalTask) !== JSON.stringify(currentTask))
        throw Error("Publication replaced");
      if (!valid() || !panel.isConnected) throw Error("Page changed");
      return currentTask;
    };

    if (task.kind === "private" || task.privateGuard) {
      recheckAt = Date.now() + 45000;
      panelRecheck = async () => {
        if (!valid()) return;
        try {
          const latest = await remote(task, signal);
          if (latest.body !== task.base) throw Error("Concurrent edit");
          await verifyRelatedState(task, signal);
        } catch (error) {
          if (!valid()) return;
          if (error instanceof AccessLost) clearPublishingEditor(true);
          else status.textContent = tr("publishBlocked");
        }
      };
    }

    const fillOnce = async () => {
      if (!valid() || fill.disabled) return;
      fill.disabled = copy.disabled = true;
      try {
        status.textContent = tr("editorChecking");
        const path = stateOf(task).path;
        const editor = await waitForEditor(
          () => exactEditor(main, path),
          valid,
          signal,
        );
        if (editor) {
          // The remote can change while the native code editor is mounting.
          const latest = await freshTask();
          if (
            !valid() ||
            exactEditor(main, path) !== editor ||
            editorURL(stateOf(latest)) !== location.href
          )
            throw Error("Editor changed");
          if (editor.dataset.repocanopyFilled === "true")
            throw Error("Already filled");
          const value = JSON.stringify(JSON.parse(latest.body), null, 2);
          filled = { element: editor, private: latest.kind === "private" };
          if (editor instanceof HTMLTextAreaElement)
            fillTextarea(editor, value);
          else if (editor.isContentEditable) fillContentEditable(editor, value);
          else throw Error("Unknown editor");
          editor.dataset.repocanopyFilled = "true";
          status.textContent = tr("editorFilled");
        } else {
          status.textContent = tr("editorNotFound");
          copy.disabled = fill.disabled = false;
        }
      } catch {
        status.textContent = tr("publishBlocked");
      } finally {
        fill.disabled = copy.disabled = false;
      }
    };

    fill.addEventListener("click", () => void fillOnce());
    copy.addEventListener("click", async () => {
      if (!valid() || copy.disabled) return;
      copy.disabled = fill.disabled = true;
      try {
        const currentTask = await freshTask();
        const value = JSON.stringify(JSON.parse(currentTask.body), null, 2);
        try {
          await navigator.clipboard.writeText(value);
          status.textContent = tr("copied");
        } catch {
          if (valid()) window.prompt(tr("manualCopy"), value);
        }
      } catch {
        status.textContent = tr("publishBlocked");
      } finally {
        copy.disabled = fill.disabled = false;
      }
    });
    cancel.addEventListener("click", async () => {
      clearPublishingEditor(true);
      await cancelPublication(identity, target, kind);
    });
    void fillOnce();
    return;
  }
  if (handoff === controller) handoff = null;
}
