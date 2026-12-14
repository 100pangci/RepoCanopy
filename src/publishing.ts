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
async function remote(task: Task) {
  if (!validIdentity(task.identity)) throw Error("Identity changed");
  const result =
    task.kind === "private"
      ? await readPrivateState(task.target, task.identity)
      : await readPublicState(task.target);
  if (!validIdentity(task.identity) || result.branch !== task.branch)
    throw Error("Identity or branch changed");
  return result;
}
async function verifyPublicBody(task: Task) {
  if (task.kind !== "public") return;
  const names = await freshPublicNames(task.target);
  for (const f of flatten(parseLayout(task.body).folders))
    for (const name of f.repositories)
      if (!names.has(name.toLowerCase()))
        throw Error("Repository visibility changed");
}
export async function prepare(
  identity: string,
  target: Target,
  state: RemoteState,
  body: string,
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
  await verifyPublicBody(task);
  const current = await remote(task);
  if (current.body !== task.base || location.href !== page)
    throw Error("Remote configuration changed");
  if (!validIdentity(identity)) throw Error("Identity changed");
  await ext.storage.local.set({ [key(identity, target, task.kind)]: task });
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
      normalize(kind, t.body) !== t.body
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
) {
  const task = await load(identity, target, kind);
  if (!task) return "noPending";
  const current = await remote(task);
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
let panelTask: Task | null = null;

export function clearPublishingEditor() {
  if (
    activePanel &&
    (location.href !== panelURL ||
      viewer(document) !== panelIdentity ||
      !activePanel.isConnected)
  ) {
    activePanel.remove();
    activePanel = null;
    panelTask = null;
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
  if (!inserted) {
    document.execCommand("selectAll");
    document.execCommand("insertText", false, value);
  }
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

async function fillNativeEditor(value: string): Promise<boolean> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const candidates = editorCandidates();
    for (const element of candidates) {
      if (element instanceof HTMLTextAreaElement) {
        if (element.dataset.repocanopyFilled === "true") continue;
        fillTextarea(element, value);
        element.dataset.repocanopyFilled = "true";
        if (element.value.includes('"folders"')) return true;
      } else if (element.isContentEditable) {
        fillContentEditable(element, value);
        if (element.textContent?.includes('"folders"')) {
          element.dataset.repocanopyFilled = "true";
          return true;
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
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
  if (document.querySelector("[data-repocanopy-publish]")) return;
  const owner = parts[0].toLowerCase();
  const kind = parts[1] === "repocanopy-private" ? "private" : "public";
  for (const organization of [false, true]) {
    const target = { owner, organization };
    const task = await load(identity, target, kind);
    if (!task || editorURL(stateOf(task)) !== url || location.href !== url)
      continue;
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
    document.querySelector("main")?.prepend(panel);
    activePanel = panel;
    panelURL = url;
    panelIdentity = identity;
    panelTask = task;

    const freshTask = async () => {
      const currentTask = await load(identity, target, kind);
      if (
        !currentTask ||
        currentTask.created !== task.created ||
        currentTask.body !== task.body
      )
        throw Error("Publication expired");
      const current = await remote(currentTask);
      if (current.body !== currentTask.base) throw Error("Concurrent edit");
      await verifyPublicBody(currentTask);
      if (
        location.href !== url ||
        !validIdentity(identity) ||
        !panel.isConnected
      )
        throw Error("Page changed");
      return currentTask;
    };

    const fillOnce = async () => {
      fill.disabled = true;
      try {
        const currentTask = await freshTask();
        const value = JSON.stringify(JSON.parse(currentTask.body), null, 2);
        status.textContent = tr("editorChecking");
        if (await fillNativeEditor(value)) {
          status.textContent = tr("editorFilled");
        } else {
          status.textContent = tr("editorNotFound");
          copy.disabled = false;
        }
      } catch {
        status.textContent = tr("publishBlocked");
      } finally {
        fill.disabled = false;
      }
    };

    fill.addEventListener("click", () => void fillOnce());
    copy.addEventListener("click", async () => {
      copy.disabled = true;
      try {
        const currentTask = await freshTask();
        const value = JSON.stringify(JSON.parse(currentTask.body), null, 2);
        try {
          await navigator.clipboard.writeText(value);
          status.textContent = tr("copied");
        } catch {
          if (location.href === url && validIdentity(identity))
            window.prompt(tr("manualCopy"), value);
        }
      } catch {
        status.textContent = tr("publishBlocked");
      } finally {
        copy.disabled = false;
      }
    });
    cancel.addEventListener("click", async () => {
      await cancelPublication(identity, target, kind);
      panel.remove();
      activePanel = null;
      panelTask = null;
    });
    void fillOnce();
    return;
  }
}
