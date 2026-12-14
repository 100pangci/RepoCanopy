import {
  empty,
  validated,
  flatten,
  mergeLayouts,
  validatePolicies,
  localKey,
  targetFromURL,
  LIMIT,
  type Layout,
  type Folder,
  type Target,
  type Visibility,
  type VisibilityPolicy,
} from "./protocol.ts";
import { ext, tr } from "./browser.ts";
import {
  mergePrivateLayout,
  makePrivateLayout,
  mergeVisibility,
  parsePrivateLayout,
  type MergeChoice,
  type MergeResult,
  type PrivateLayout,
} from "./private-layout.ts";
import {
  asPrivate,
  asPublic,
  projectPublic,
  AccessLost,
  verifyEditorAccess,
  readPrivateState,
  readPublicState,
  readPublicLayout,
  verifyViewer,
  type ConfigKind,
  type RemoteState,
} from "./remote-layout.ts";
import {
  clearPublishingEditor,
  revalidatePublishingEditor,
  cancelPublication,
  prepare,
  verifyPublication,
} from "./publishing.ts";
import {
  collectPages,
  readPage,
  sanitizeClone,
  viewer,
  PageAdapter,
  type RepoRow,
  type SourcePage,
} from "./github/page.ts";
import { node, clear, octicon } from "./ui/dom.ts";
import { closeAllMenus, dropdownButton, type MenuEntry } from "./ui/menu.ts";
import {
  chooseFolderDialog,
  closeAllModals,
  confirmDialog,
  flattenFolderChoices,
  promptDialog,
} from "./ui/dialog.ts";
import {
  renderTree,
  selectionBar,
  type DisplayRepo,
  type TreeController,
} from "./ui/tree.ts";
import { openPublishDialog } from "./ui/publish.ts";
import { openConfigDialog } from "./ui/config.ts";
import { openConflictDialog } from "./ui/conflicts.ts";
import { createBackup, readBackup } from "./backup.ts";

type Mode =
  | "developer"
  | "personal"
  | "customized"
  | "original"
  | "publicEdit"
  | "full";
type Draft = {
  base: Layout;
  layout: Layout;
  privateDerived?: boolean;
  basePolicies?: VisibilityPolicy[];
  publicBase?: Layout | null;
  privateBase?: string | null;
};
function restoreDraft(draft: Draft): Draft {
  const base = validated(draft.base);
  const layout = validated(draft.layout);
  return {
    base,
    layout,
    privateDerived: draft.privateDerived,
    ...(draft.basePolicies
      ? { basePolicies: validatePolicies(draft.basePolicies, base) }
      : {}),
    ...(draft.publicBase !== undefined
      ? {
          publicBase:
            draft.publicBase === null ? null : validated(draft.publicBase),
        }
      : {}),
    ...(draft.privateBase !== undefined
      ? {
          privateBase:
            draft.privateBase === null
              ? null
              : JSON.stringify(parsePrivateLayout(draft.privateBase)),
        }
      : {}),
  };
}
type Saved = {
  personal?: Layout;
  customized?: { base: Layout; layout: Layout };
  mode?: Mode;
  publicDraft?: Draft;
  fullDraft?: Draft;
  policyByMode?: Partial<Record<Mode, VisibilityPolicy[]>>;
};

const pendingWrites = new Map<string, Promise<void>>();

const allowedModes: Mode[] = [
  "developer",
  "personal",
  "customized",
  "original",
  "publicEdit",
  "full",
];

function validFolderName(value: string): string | null {
  const name = value.trim();
  if (!name) return tr("folderNameRequired");
  if ([...name].length > LIMIT.name) return tr("folderNameTooLong");
  if (
    /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/.test(name) ||
    [...name].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 0xd800 && code <= 0xdfff;
    })
  )
    return tr("folderNameInvalid");
  return null;
}

export class Session implements TreeController {
  abort = new AbortController();
  readonly root = node("section", "rc-root");
  readonly header = node("div", "rc-header");
  readonly editbar = node("div", "rc-editbar");
  readonly treeHost = node("div", "rc-tree-host");
  readonly adapter: PageAdapter;
  readonly display = new Map<string, DisplayRepo>();
  rows = new Map<string, RepoRow>();
  remote: Layout | null = null;
  privateOverlay: PrivateLayout | null = null;
  privateExpires = 0;
  privateVerified = false;
  privateBody: string | null = null;
  revalidating: Promise<void> | null = null;
  nextRevalidation = 0;
  draftConflictKey = "";
  draftChoices = new Map<string, MergeChoice>();
  privateMergeKey = "";
  privateMergeRemote: Layout | null = null;
  privateMergeOverlay: PrivateLayout | null = null;
  privateAttempted = false;
  privateRetryPending = false;
  privateMerge: MergeResult | null = null;
  conflictChoices = new Map<string, MergeChoice>();
  editorExpires = 0;
  verifiedEditor = false;
  notice = "";
  publishingBusy = false;
  waiting = false;
  collected = false;
  pages = 1;
  partial = false;
  search = "";
  filterTimer: number | undefined;
  mode: Mode = "developer";
  editMode = false;
  saved: Saved = {};
  expanded = new Map<string, boolean>();
  selection = new Set<string>();
  undoStack: Saved[] = [];
  redoStack: Saved[] = [];
  writeQueue = Promise.resolve();
  mutationAt = 0;
  key: string | null;

  constructor(
    readonly target: Target,
    readonly page: SourcePage,
    readonly url: string,
    readonly identity: string | null,
  ) {
    this.key = identity ? localKey(identity, target) : null;
    this.root.dataset.repocanopy = "true";
    this.root.setAttribute("aria-label", "RepoCanopy");
    this.header.className = "rc-header";
    this.editbar.className = "rc-editbar";
    this.editbar.hidden = true;
    this.root.append(this.header, this.editbar, this.treeHost);
    this.adapter = new PageAdapter(page, this.root, (value) => {
      if (this.search === value) return;
      this.search = value;
      // Native filtering fires on every keystroke. Rebuilding a tree that
      // holds the live GitHub rows is expensive, so coalesce fast typing into
      // one render instead of one render per character.
      if (this.filterTimer !== undefined) window.clearTimeout(this.filterTimer);
      this.filterTimer = window.setTimeout(() => {
        this.filterTimer = undefined;
        if (this.alive()) this.renderTree();
      }, 90);
    });
    for (const row of page.rows) if (row.live) this.adapter.remember(row);
    for (const row of page.rows) this.rows.set(row.name.toLowerCase(), row);
    this.syncDisplay();
  }

  alive() {
    return (
      !this.abort.signal.aborted &&
      this.root.isConnected &&
      this.page.container.isConnected &&
      location.href === this.url &&
      viewer(document) === this.identity
    );
  }

  dispose() {
    this.abort.abort();
    closeAllMenus();
    closeAllModals();
    if (this.filterTimer !== undefined) {
      window.clearTimeout(this.filterTimer);
      this.filterTimer = undefined;
    }
    this.privateOverlay = null;
    this.privateExpires = 0;
    this.privateMerge = null;
    this.conflictChoices.clear();
    this.editorExpires = 0;
    this.adapter.dispose(
      this.root.isConnected &&
        location.href === this.url &&
        viewer(document) === this.identity,
    );
    this.root.remove();
    this.saved = {};
    this.undoStack = [];
    this.redoStack = [];
    this.rows.clear();
    this.display.clear();
    this.selection.clear();
    this.privateBody = null;
    this.privateMergeOverlay = null;
    this.privateMergeRemote = null;
    this.draftChoices.clear();
  }

  markMutation() {
    this.mutationAt = performance.now();
  }

  recentlyMutated() {
    return performance.now() - this.mutationAt < 200;
  }

  async load() {
    const remote = this.fetchRemote(false);
    if (this.key)
      try {
        await pendingWrites.get(this.key);
        const stored = (await ext.storage.local.get(this.key))[this.key] as
          | Saved
          | undefined;
        if (stored && this.alive()) {
          if (stored.personal) this.saved.personal = validated(stored.personal);
          if (stored.customized)
            this.saved.customized = {
              base: validated(stored.customized.base),
              layout: validated(stored.customized.layout),
            };
          if (stored.publicDraft)
            this.saved.publicDraft = restoreDraft(stored.publicDraft);
          if (stored.fullDraft) {
            this.saved.fullDraft = restoreDraft(stored.fullDraft);
            this.saved.fullDraft.privateDerived =
              stored.fullDraft.privateDerived !== false;
          }
          if (
            stored.mode &&
            ["developer", "personal", "customized", "original"].includes(
              stored.mode,
            )
          )
            this.mode = stored.mode;
          const policies: Saved["policyByMode"] = {};
          for (const [mode, layout] of [
            ["personal", this.saved.personal],
            ["customized", this.saved.customized?.layout],
            ["publicEdit", this.saved.publicDraft?.layout],
            ["full", this.saved.fullDraft?.layout],
          ] as const)
            if (layout && stored.policyByMode?.[mode])
              policies[mode] = validatePolicies(
                stored.policyByMode[mode],
                layout,
              );
          this.saved.policyByMode = policies;
        }
      } catch {}
    if (!this.alive()) return;
    this.render();
    await remote;
    if (!this.alive()) return;
    if (
      this.identity &&
      this.identity !== "anonymous" &&
      this.identity === this.target.owner &&
      (this.mode === "developer" || this.mode === "full")
    )
      void this.autoSyncPrivate();
    this.render();
    if (this.layout() && this.mode !== "original") this.loadMore();
  }

  async fetchRemote(force: boolean) {
    try {
      const response = (await ext.runtime.sendMessage({
        kind: "config",
        ...this.target,
        force,
      })) as { value: unknown };
      if (this.alive()) {
        // Ignore an older cache response if a fresh editing session already
        // loaded its remote baseline.
        if (this.editMode || this.publishingBusy) return;
        const remote =
          response.value === null ? null : validated(response.value);
        if (JSON.stringify(this.remote) !== JSON.stringify(remote)) {
          this.conflictChoices.clear();
          this.privateMerge = null;
          this.privateMergeKey = "";
        }
        this.remote = remote;
      }
    } catch {}
  }

  syncDisplay() {
    const seen = new Set<string>();
    for (const row of this.rows.values()) {
      const key = row.name.toLowerCase();
      seen.add(key);
      const existing = this.display.get(key);
      if (existing && existing.live === row.live) {
        existing.public = row.public;
        continue;
      }
      const displayNode =
        row.live || existing?.live
          ? row.node
          : (existing?.node ?? sanitizeClone(row.node));
      this.display.set(key, {
        name: row.name,
        node: displayNode,
        public: row.public,
        live: row.live,
      });
    }
    for (const key of [...this.display.keys()])
      if (!seen.has(key)) this.display.delete(key);
  }

  loadMore(force = false) {
    if (this.waiting) return;
    // Page collection is complete once every page has been read. Mode
    // switches and private syncs do not change the repository list, so do not
    // re-fetch and rebuild the whole tree for them.
    if (this.collected && !force) return;
    this.waiting = true;
    this.partial = false;
    let rendered = "";
    const renderIfChanged = () => {
      const signature =
        [...this.rows.keys()].join("\u0000") +
        "|" +
        this.pages +
        "|" +
        this.partial;
      if (signature === rendered) return;
      rendered = signature;
      this.renderTree();
    };
    this.renderStatus();
    void collectPages(
      this.page,
      this.abort.signal,
      (rows, pages, partial) => {
        if (!this.alive()) return;
        for (const row of rows) {
          const key = row.name.toLowerCase();
          const existing = this.rows.get(key);
          if (!existing || (row.live && !existing.live))
            this.rows.set(key, row);
        }
        this.pages = pages;
        this.partial = partial;
        this.syncDisplay();
        this.renderStatus();
        renderIfChanged();
      },
      this.url,
    ).finally(() => {
      this.waiting = false;
      if (this.alive()) {
        this.renderStatus();
        renderIfChanged();
        if (!this.partial) this.collected = true;
      }
    });
  }

  persist() {
    if (!this.key || !this.alive()) return;
    const key = this.key;
    const snapshot = structuredClone({ ...this.saved, mode: this.mode });
    this.writeQueue = (pendingWrites.get(key) ?? Promise.resolve())
      .catch(() => {})
      .then(() => ext.storage.local.set({ [key]: snapshot }))
      .catch(() => {
        if (this.alive()) this.notice = tr("storageError");
        if (this.alive()) this.renderStatus();
      });
    const queued = this.writeQueue;
    pendingWrites.set(key, queued);
    void queued.finally(() => {
      if (pendingWrites.get(key) === queued) pendingWrites.delete(key);
    });
  }

  canPublish() {
    return (
      !!this.identity &&
      this.identity !== "anonymous" &&
      (this.target.owner === this.identity ||
        (this.target.organization && this.verifiedEditor))
    );
  }

  policies() {
    if (this.mode === "developer")
      return this.privateVerified
        ? (this.privateOverlay?.visibility ?? [])
        : [];
    return this.saved.policyByMode?.[this.mode] ?? [];
  }

  setPolicies(policies: VisibilityPolicy[]) {
    this.saved.policyByMode = {
      ...this.saved.policyByMode,
      [this.mode]: policies,
    };
  }

  privateView(): Layout | null {
    if (
      !this.privateOverlay ||
      !this.privateVerified ||
      Date.now() >= this.privateExpires ||
      !this.alive()
    )
      return null;
    const key = JSON.stringify([...this.conflictChoices]);
    if (
      key !== this.privateMergeKey ||
      this.privateMergeRemote !== this.remote ||
      this.privateMergeOverlay !== this.privateOverlay ||
      !this.privateMerge
    ) {
      this.privateMerge = mergePrivateLayout(
        this.remote,
        this.privateOverlay,
        this.conflictChoices,
      );
      this.privateMergeKey = key;
      this.privateMergeRemote = this.remote;
      this.privateMergeOverlay = this.privateOverlay;
    }
    return this.privateMerge.layout;
  }

  invalidatePrivate(confirmed = true) {
    this.privateRetryPending = !confirmed;
    const changed = this.privateVerified || !!this.privateOverlay;
    this.privateOverlay = null;
    this.privateBody = null;
    this.privateVerified = false;
    this.privateExpires = 0;
    this.privateMerge = null;
    this.privateMergeKey = "";
    this.conflictChoices.clear();
    this.draftChoices.clear();
    if (confirmed) {
      for (const [key, row] of this.rows)
        if (!row.public && !row.live) this.rows.delete(key);
      this.syncDisplay();
      this.collected = false;
      this.editorExpires = 0;
      this.verifiedEditor = false;
    }
    closeAllModals();
    closeAllMenus();
    this.selection.clear();
    this.undoStack = [];
    this.redoStack = [];
    // Never turn a private draft into a personal layout. A transient failure
    // suspends the view, without overwriting the durable draft or its base.
    if (confirmed && (this.mode === "full" || this.mode === "publicEdit")) {
      this.editMode = false;
      this.mode = "developer";
    }
    if (changed || confirmed) {
      this.notice = tr(
        confirmed ? "privateUnavailable" : "verificationPending",
      );
      this.render();
    }
  }

  async autoSyncPrivate(force = false) {
    if (!this.identity || this.identity === "anonymous" || !this.alive())
      return;
    if (this.revalidating) return this.revalidating;
    const identity = this.identity;
    this.privateAttempted = true;
    const run = async () => {
      try {
        const wasEditor = this.verifiedEditor;
        await verifyViewer(this.url, identity, this.abort.signal);
        if (!this.alive()) return;
        if (
          this.verifiedEditor ||
          (this.editMode &&
            (this.mode === "full" || this.mode === "publicEdit"))
        ) {
          if (this.target.organization)
            await verifyEditorAccess(this.target, identity, this.abort.signal);
          if (!this.alive()) return;
          this.verifiedEditor = true;
          this.editorExpires = Date.now() + 60000;
          if (!wasEditor) this.render();
        }
        let current: RemoteState;
        try {
          current = await readPrivateState(
            this.target,
            identity,
            this.abort.signal,
          );
        } catch (error) {
          if (this.alive()) {
            const hadPrivate = this.privateVerified || !!this.privateOverlay;
            if (error instanceof AccessLost) {
              this.privateRetryPending = false;
              if (hadPrivate) this.invalidatePrivate();
            } else {
              this.privateRetryPending = true;
              if (hadPrivate && Date.now() >= this.privateExpires)
                this.invalidatePrivate(false);
            }
          }
          if (force && this.alive()) {
            this.notice = tr("privateUnavailable");
            this.renderStatus();
          }
          return;
        }
        if (!this.alive()) return;
        const changed =
          !this.privateVerified || this.privateBody !== current.body;
        if (changed) {
          this.conflictChoices.clear();
          this.privateMerge = null;
          this.privateMergeKey = "";
        }
        this.privateBody = current.body;
        if (changed)
          this.privateOverlay =
            current.body === null ? null : asPrivate(current);
        this.privateVerified = true;
        this.privateRetryPending = false;
        this.privateExpires = Date.now() + 60000;
        if (changed || force) {
          this.notice = force ? tr("privateLoaded") : "";
          // Never replace an active draft during background verification.
          this.render();
          if (this.layout() && this.mode !== "original") this.loadMore();
        }
      } catch (error) {
        if (!this.alive()) return;
        if (error instanceof AccessLost) this.invalidatePrivate();
        else {
          this.privateRetryPending = true;
          if (Date.now() >= this.editorExpires && this.verifiedEditor) {
            this.verifiedEditor = false;
            this.invalidatePrivate(false);
            this.render();
          }
        }
      }
    };
    this.revalidating = run().finally(() => {
      this.revalidating = null;
      this.nextRevalidation = Date.now() + 10000;
    });
    return this.revalidating;
  }

  async syncPrivate() {
    await this.autoSyncPrivate(true);
  }

  layout(): Layout | null {
    if (this.mode === "original") return null;
    if (this.mode === "developer") return this.privateView() ?? this.remote;
    if (this.mode === "publicEdit")
      return this.verifiedEditor
        ? (this.saved.publicDraft?.layout ?? this.remote ?? empty())
        : null;
    if (this.mode === "full")
      return this.verifiedEditor &&
        (!this.saved.fullDraft?.privateDerived ||
          (this.privateVerified && Date.now() < this.privateExpires))
        ? (this.saved.fullDraft?.layout ??
            this.privateView() ??
            this.remote ??
            empty())
        : null;
    if (this.mode === "personal") return this.saved.personal ?? empty();
    const local = this.saved.customized;
    return local
      ? mergeLayouts(local.base, local.layout, this.remote ?? local.base)
      : (this.remote ?? empty());
  }

  editable() {
    return (
      this.alive() &&
      this.editMode &&
      !!this.key &&
      (this.mode === "personal" ||
        this.mode === "customized" ||
        (this.verifiedEditor &&
          Date.now() < this.editorExpires &&
          (this.mode !== "full" ||
            !this.saved.fullDraft?.privateDerived ||
            (this.privateVerified && Date.now() < this.privateExpires)) &&
          this.canPublish() &&
          (this.mode === "full" || this.mode === "publicEdit")))
    );
  }

  change(fn: (layout: Layout) => void) {
    if (!this.editable() || !this.alive()) return;
    try {
      const original = validated(this.layout() ?? empty());
      const draft = validated(original);
      fn(draft);
      const layout = validated(draft);
      this.remember();
      if (this.mode === "personal") this.saved.personal = layout;
      else if (this.mode === "publicEdit")
        this.saved.publicDraft = {
          ...this.saved.publicDraft,
          base:
            this.saved.publicDraft?.base ?? validated(this.remote ?? empty()),
          layout,
        };
      else if (this.mode === "full")
        this.saved.fullDraft = {
          ...this.saved.fullDraft,
          base:
            this.saved.fullDraft?.base ??
            validated(this.privateView() ?? this.remote ?? empty()),
          privateDerived:
            this.saved.fullDraft?.privateDerived === true ||
            !!this.privateView(),
          layout,
        };
      else
        this.saved.customized = {
          base: validated(this.remote ?? empty()),
          layout,
        };
      const previous = new Map(flatten(original.folders).map((f) => [f.id, f]));
      const next = new Map(flatten(layout.folders).map((f) => [f.id, f]));
      this.setPolicies(
        this.policies().filter((policy) => {
          const before = previous.get(policy.id);
          const after = next.get(policy.id);
          return (
            !!after &&
            (policy.visibility !== "public" ||
              (before?.name === after.name &&
                before.description === after.description))
          );
        }),
      );
      this.persist();
      this.renderTree();
      this.renderEditBar();
      this.renderStatus();
    } catch {
      this.notice = tr("invalid");
      this.renderStatus();
    }
  }

  remember() {
    this.undoStack.push(structuredClone(this.saved));
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
  }

  history(undo: boolean) {
    if (!this.editable() || !this.alive()) return;
    const from = undo ? this.undoStack : this.redoStack;
    const to = undo ? this.redoStack : this.undoStack;
    const previous = from.pop();
    if (!previous) return;
    to.push(structuredClone(this.saved));
    this.saved = previous;
    this.persist();
    this.render();
  }

  approvedPolicies(layout: Layout) {
    const source = new Map(
      flatten((this.layout() ?? empty()).folders).map((f) => [f.id, f]),
    );
    const candidate = new Map(flatten(layout.folders).map((f) => [f.id, f]));
    return this.policies().filter((policy) => {
      const before = source.get(policy.id),
        after = candidate.get(policy.id);
      return (
        !!after &&
        (policy.visibility !== "public" ||
          (before?.name === after.name &&
            before.description === after.description))
      );
    });
  }

  async projection(layout: Layout) {
    const result = await projectPublic(
      this.target,
      layout,
      this.approvedPolicies(layout),
      this.abort.signal,
    );
    if (!this.alive()) throw Error("Session changed");
    return result.layout;
  }

  async beginEdit() {
    if (!this.key || !this.alive() || this.editMode) return;
    if (this.canPublish()) {
      await this.beginPublisherEdit();
      return;
    }
    this.editMode = true;
    this.mode = this.remote ? "customized" : "personal";
    this.selection.clear();
    this.expanded.clear();
    this.persist();
    this.render();
    this.loadMore();
  }

  async beginPublisherEdit(preferred?: "full" | "publicEdit") {
    if (!this.key || !this.alive() || this.editMode || this.publishingBusy)
      return;
    const identity = this.identity;
    if (!identity || identity === "anonymous") return;
    this.publishingBusy = true;
    this.notice = tr("checking");
    this.renderStatus();
    try {
      await verifyViewer(this.url, identity, this.abort.signal);
      if (this.target.organization)
        await verifyEditorAccess(this.target, identity, this.abort.signal);
      const publicLayout = await readPublicLayout(
        this.target,
        this.abort.signal,
      );
      if (!this.alive()) return;
      this.remote = publicLayout;
      this.verifiedEditor = true;
      this.editorExpires = Date.now() + 60000;
      await this.autoSyncPrivate();
      if (!this.alive() || !this.verifiedEditor) return;
      this.mode =
        preferred === "publicEdit" ||
        (this.saved.fullDraft?.privateDerived && !this.privateVerified)
          ? "publicEdit"
          : "full";
      const full = this.mode === "full";
      const existing = full ? this.saved.fullDraft : this.saved.publicDraft;
      if (!existing) {
        const base = validated(
          (full ? this.privateView() : null) ?? publicLayout ?? empty(),
        );
        const policies = full
          ? (this.privateOverlay?.visibility ?? []).filter((p) =>
              flatten(base.folders).some((f) => f.id === p.id),
            )
          : [];
        const draft: Draft = {
          base,
          layout: validated(base),
          publicBase: publicLayout,
          basePolicies: policies,
          privateDerived: full && this.privateVerified,
          ...(full && this.privateVerified
            ? { privateBase: this.privateBody }
            : {}),
        };
        if (full) this.saved.fullDraft = draft;
        else this.saved.publicDraft = draft;
        this.setPolicies(policies);
      }
      this.editMode = true;
      this.notice = "";
      this.selection.clear();
      this.expanded.clear();
      this.persist();
      this.render();
      this.loadMore();
    } catch {
      if (this.alive()) {
        this.notice = tr("publishBlocked");
        this.renderStatus();
      }
    } finally {
      this.publishingBusy = false;
    }
  }

  finishEdit() {
    this.editMode = false;
    this.selection.clear();
    if (!this.canPublish()) this.mode = this.remote ? "customized" : "personal";
    this.persist();
    this.render();
  }

  switch(mode: Mode) {
    if (!this.alive()) return;
    if (mode === "full" || mode === "publicEdit") {
      if (this.editMode && this.mode === mode) return;
      this.editMode = false;
      void this.beginPublisherEdit(mode);
      return;
    }
    if (!this.key && (mode === "personal" || mode === "customized")) return;
    if (this.mode !== mode) {
      this.undoStack = [];
      this.redoStack = [];
    }
    this.mode = mode;
    this.editMode = false;
    this.selection.clear();
    this.search = "";
    this.persist();
    this.render();
    if (this.layout() && mode !== "original") this.loadMore();
  }

  render() {
    if (!this.alive()) return;
    this.markMutation();
    const layout = this.layout();
    const grouped = !!layout && this.mode !== "original";
    const named = !!this.identity && this.identity !== "anonymous";
    this.root.hidden = !grouped && !named && !this.remote;
    this.root.dataset.grouped = String(grouped);
    this.root.dataset.editing = String(this.editMode);
    if (grouped) this.adapter.hideNative();
    else {
      // The native list may own rows that the grouped tree moved. Put every
      // live row back before leaving grouped mode so Original List is intact.
      this.adapter.restoreRows();
      this.adapter.showNative();
    }
    this.renderHeader();
    this.renderEditBar();
    this.renderTree();
  }

  renderHeader() {
    closeAllMenus();
    clear(this.header);
    this.header.append(this.statusElement());
    const named = !!this.identity && this.identity !== "anonymous";
    if (this.root.hidden) return;
    const layout = this.layout();
    const entries: MenuEntry[] = [];
    if (this.editMode) {
      entries.push({
        type: "item",
        label: tr("doneEditing"),
        id: "done-editing",
        icon: "check",
        action: () => this.finishEdit(),
      });
    } else if (named) {
      entries.push({
        type: "item",
        label: tr("editFolders"),
        id: "edit-folders",
        icon: "pencil",
        action: () => void this.beginEdit(),
      });
      if (this.target.organization)
        entries.push({
          type: "item",
          label: tr("editPublished"),
          id: "edit-published",
          icon: "upload",
          action: () => void this.beginPublisherEdit(),
        });
    }
    if (this.canPublish())
      for (const mode of ["publicEdit", "full"] as const) {
        entries.push({
          type: "item",
          id: "edit-" + mode,
          label: tr(mode),
          icon: "pencil",
          checked: this.mode === mode && this.editMode,
          action: () => this.switch(mode),
        });
      }
    if (layout || this.mode === "original") {
      entries.push(
        { type: "separator" },
        { type: "label", label: tr("layoutSource") },
        {
          type: "item",
          label: tr("publishedLayout"),
          id: "layout-published",
          icon: "repo",
          checked: this.mode === "developer",
          disabled: !this.remote && !this.privateOverlay,
          action: () => this.switch("developer"),
        },
        {
          type: "item",
          label: tr("localLayout"),
          id: "layout-local",
          icon: "file-directory",
          checked: this.mode === "personal" || this.mode === "customized",
          disabled: !named,
          action: () =>
            this.switch(
              this.saved.personal || !this.remote ? "personal" : "customized",
            ),
        },
        {
          type: "item",
          label: tr("original"),
          id: "layout-original",
          icon: "list-unordered",
          checked: this.mode === "original",
          action: () => this.switch("original"),
        },
      );
    }
    if (layout) {
      entries.push(
        { type: "separator" },
        {
          type: "item",
          label: tr("expand"),
          id: "expand-all",
          icon: "maximize",
          action: () => this.expandAll(true),
        },
        {
          type: "item",
          label: tr("collapse"),
          id: "collapse-all",
          icon: "x",
          action: () => this.expandAll(false),
        },
        {
          type: "item",
          label: tr("refresh"),
          id: "refresh-layout",
          icon: "sync",
          action: () => {
            void this.fetchRemote(true).then(() => {
              if (!this.alive()) return;
              this.render();
              if (this.layout()) this.loadMore(true);
            });
          },
        },
      );
    }
    if (named) {
      if (this.identity === this.target.owner || this.target.organization)
        entries.push({
          type: "item",
          label: tr("createConfigRepo"),
          id: "create-config-repo",
          icon: "repo",
          action: () => {
            if (this.alive()) this.publishSetup();
          },
        });
      entries.push({
        type: "item",
        label: tr("syncPrivate"),
        id: "sync-private",
        icon: "lock",
        action: () => void this.syncPrivate(),
      });
    }
    if (this.privateMerge?.conflict)
      entries.push({
        type: "item",
        label: tr("reviewConflicts"),
        id: "review-conflicts",
        icon: "alert",
        action: () => this.reviewConflicts(),
      });
    if (this.canPublish() && this.editMode)
      entries.push({
        type: "item",
        label: tr("publishLayout"),
        id: "publish-layout",
        icon: "upload",
        action: () => this.publishEditor(),
      });
    if (layout || named)
      entries.push({
        type: "item",
        label: tr("advancedSettings"),
        id: "advanced-settings",
        icon: "gear",
        action: () => this.configEditor(),
      });
    if (this.privateAttempted) {
      entries.push(
        { type: "separator" },
        {
          type: "label",
          label: this.privateOverlay
            ? this.privateMerge?.conflict
              ? tr("privateConflictNotice")
              : tr("privateLoaded")
            : tr("privateUnavailable"),
        },
      );
    }
    const label =
      layout || this.mode === "original"
        ? tr("foldersMenu")
        : named
          ? tr("addFolders")
          : tr("foldersMenu");
    this.header.append(
      dropdownButton(label, entries, {
        icon: "file-directory",
        ariaLabel: tr("foldersMenu"),
      }),
    );
  }

  statusElement() {
    const status = node("span", "rc-status");
    status.setAttribute("role", "status");
    status.textContent = this.statusText();
    return status;
  }

  renderStatus() {
    const status = this.header.querySelector(".rc-status");
    if (status) status.textContent = this.statusText();
  }

  statusText() {
    const layout = this.layout();
    const pieces: string[] = [];
    if (this.waiting) pieces.push(tr("loadingRepositories"));
    if (layout) pieces.push(tr("repositoriesCount", String(this.rows.size)));
    else if (
      this.identity &&
      this.identity !== "anonymous" &&
      !this.root.hidden
    )
      pieces.push(tr("noLayoutHint"));
    if (this.partial) pieces.push(tr("partial"));
    if (this.notice) pieces.push(this.notice);
    return pieces.join(" · ");
  }

  renderEditBar() {
    clear(this.editbar);
    this.editbar.hidden = !this.editMode;
    if (!this.editMode) return;
    const note = node("span", "rc-editbar-note", tr("editingFolders"));
    const newFolder = node("button", "btn btn-sm");
    newFolder.type = "button";
    newFolder.dataset.rcAction = "new-folder";
    newFolder.append(octicon("plus", 16), node("span", "", tr("newFolder")));
    newFolder.onclick = () => this.createFolder(null);
    const undo = this.iconButton("undo", tr("undo"), () => this.history(true));
    const redo = this.iconButton("redo", tr("redo"), () => this.history(false));
    undo.disabled = !this.undoStack.length;
    redo.disabled = !this.redoStack.length;
    const done = node("button", "btn btn-sm", tr("done"));
    done.type = "button";
    done.onclick = () => this.finishEdit();
    this.editbar.append(note, newFolder, undo, redo, selectionBar(this), done);
    if (this.canPublish()) {
      const publish = node(
        "button",
        "btn btn-primary btn-sm",
        tr("publishEllipsis"),
      );
      publish.type = "button";
      publish.dataset.rcAction = "publish-layout";
      publish.onclick = () => this.publishEditor();
      this.editbar.append(publish);
    }
  }

  iconButton(
    name: "undo" | "redo",
    label: string,
    action: () => void,
  ): HTMLButtonElement {
    const element = node("button", "btn-o rc-icon-btn");
    element.type = "button";
    element.dataset.rcAction = name;
    element.setAttribute("aria-label", label);
    element.title = label;
    element.append(octicon(name, 16));
    element.onclick = action;
    return element;
  }

  expandAll(open: boolean) {
    for (const folder of flatten(this.layout()?.folders ?? []))
      this.expanded.set(folder.id, open);
    this.expanded.set("", open);
    // Toggle the existing <details> nodes instead of replacing the tree.
    // Replacing it would detach and re-insert every live GitHub row for a
    // menu action whose only effect is show/hide.
    this.markMutation();
    for (const details of this.treeHost.querySelectorAll<HTMLDetailsElement>(
      "details.rc-folder",
    ))
      details.open = open;
  }

  renderTree() {
    const layout = this.layout();
    if (!layout || this.mode === "original") {
      clear(this.treeHost);
      return;
    }
    this.markMutation();
    clear(this.treeHost);
    this.treeHost.append(renderTree(this));
    this.root.dataset.grouped = "true";
    this.adapter.hideNative();
  }

  // ----- TreeController -----
  treeLayout(): Layout {
    return this.layout() ?? empty();
  }

  treeEditing(): boolean {
    return this.editable();
  }

  treeSearch(): string {
    return this.search;
  }

  treeMutation() {
    this.markMutation();
  }

  get treeExpanded() {
    return this.expanded;
  }

  get treeSelection() {
    return this.selection;
  }

  treeRows(): Map<string, DisplayRepo> {
    if (this.mode !== "publicEdit") return this.display;
    const visible = new Map<string, DisplayRepo>();
    for (const [key, row] of this.display)
      if (row.public) visible.set(key, row);
    return visible;
  }

  treeVisibility(folder: Folder): Visibility {
    return (
      this.policies().find((policy) => policy.id === folder.id)?.visibility ??
      "auto"
    );
  }

  treeCreate(parent: string | null) {
    void this.createFolder(parent);
  }

  async createFolder(parent: string | null) {
    if (!this.editable()) return;
    const name = await promptDialog({
      title: tr("createFolderTitle"),
      message: parent
        ? tr("createSubfolderMessage")
        : tr("createFolderMessage"),
      label: tr("folderName"),
      confirmLabel: tr("createFolder"),
      validate: validFolderName,
    });
    if (name === null || !this.editable()) return;
    const trimmed = name.trim();
    this.change((layout) => {
      const folder: Folder = {
        id: crypto.randomUUID(),
        name: trimmed,
        repositories: [],
        children: [],
      };
      const target = flatten(layout.folders).find((item) => item.id === parent);
      (target ? target.children : layout.folders).push(folder);
    });
    if (parent) this.expanded.set(parent, true);
    this.renderTree();
    this.renderEditBar();
  }

  treeRename(folder: Folder) {
    void this.renameFolder(folder);
  }

  async renameFolder(folder: Folder) {
    if (!this.editable()) return;
    const name = await promptDialog({
      title: tr("renameFolderTitle"),
      label: tr("folderName"),
      value: folder.name,
      confirmLabel: tr("rename"),
      validate: validFolderName,
    });
    if (name === null || !this.editable()) return;
    this.change((layout) => {
      const target = flatten(layout.folders).find(
        (item) => item.id === folder.id,
      );
      if (target) target.name = name.trim();
    });
  }

  treeDescribe(folder: Folder) {
    void this.describeFolder(folder);
  }

  async describeFolder(folder: Folder) {
    if (!this.editable()) return;
    const value = await promptDialog({
      title: tr("descriptionLabel"),
      label: tr("descriptionLabel"),
      value: folder.description ?? "",
      confirmLabel: tr("save"),
      multiline: true,
      validate: (text) =>
        [...text].length > LIMIT.description
          ? tr("descriptionTooLong")
          : /\u0000|\u0007|\u007f/.test(text)
            ? tr("folderNameInvalid")
            : null,
    });
    if (value === null || !this.editable()) return;
    this.change((layout) => {
      const target = flatten(layout.folders).find(
        (item) => item.id === folder.id,
      );
      if (!target) return;
      if (value.trim()) target.description = value.trim();
      else delete target.description;
    });
  }

  treeDelete(folder: Folder) {
    void this.deleteFolder(folder);
  }

  async deleteFolder(folder: Folder) {
    if (!this.editable()) return;
    const confirmed = await confirmDialog({
      title: tr("deleteFolderTitle"),
      message: tr("confirmDelete"),
      confirmLabel: tr("delete"),
      danger: true,
    });
    if (!confirmed || !this.editable()) return;
    this.change((layout) => {
      const remove = (items: Folder[]): boolean => {
        const index = items.findIndex((item) => item.id === folder.id);
        if (index >= 0) {
          items.splice(index, 1);
          return true;
        }
        return items.some((item) => remove(item.children));
      };
      remove(layout.folders);
    });
  }

  treeNewSubfolder(folder: Folder) {
    void this.createFolder(folder.id);
  }

  treeMoveFolder(id: string, dest: string | null, before?: string) {
    if (!this.editable()) return;
    this.change((layout) => {
      const flat = flatten(layout.folders);
      const folder = flat.find((item) => item.id === id);
      if (
        !folder ||
        id === dest ||
        flatten(folder.children).some((child) => child.id === dest)
      )
        return;
      const source = [
        layout.folders,
        ...flat.map((item) => item.children),
      ].find((items) => items.some((item) => item.id === id));
      if (!source) return;
      source.splice(
        source.findIndex((item) => item.id === id),
        1,
      );
      const target =
        flat.find((item) => item.id === dest)?.children ?? layout.folders;
      const index = before
        ? target.findIndex((item) => item.id === before)
        : -1;
      target.splice(index < 0 ? target.length : index, 0, folder);
    });
    this.selection.clear();
    this.renderTree();
  }

  treeMoveFolderDialog(folder: Folder) {
    void this.moveFolderDialog(folder);
  }

  async moveFolderDialog(folder: Folder) {
    if (!this.editable()) return;
    const choices = flattenFolderChoices(
      flatten(this.layout()?.folders ?? []),
    ).filter(
      (choice) =>
        choice.id !== folder.id &&
        !flatten(folder.children).some((child) => child.id === choice.id),
    );
    const result = await chooseFolderDialog(choices, {
      title: tr("moveFolderTitle"),
      message: tr("moveFolderMessage"),
    });
    if (result !== undefined) this.treeMoveFolder(folder.id, result ?? null);
  }

  treeMoveRepos(
    names: string[],
    dest: string | null,
    add = false,
    before?: string,
  ) {
    if (!this.editable()) return;
    this.change((layout) => {
      const folders = flatten(layout.folders);
      const keys = new Set(names.map((name) => name.toLowerCase()));
      if (!add)
        for (const folder of folders)
          folder.repositories = folder.repositories.filter(
            (name) => !keys.has(name.toLowerCase()),
          );
      const target = folders.find((folder) => folder.id === dest);
      if (target) {
        const values = names.filter(
          (name) =>
            !target.repositories.some(
              (existing) => existing.toLowerCase() === name.toLowerCase(),
            ),
        );
        const position = before
          ? target.repositories.findIndex(
              (name) => name.toLowerCase() === before.toLowerCase(),
            )
          : -1;
        target.repositories.splice(
          position < 0 ? target.repositories.length : position,
          0,
          ...values,
        );
      }
    });
    this.selection.clear();
    this.renderTree();
    this.renderEditBar();
  }

  treeMoveReposDialog(names: string[]) {
    void this.moveReposDialog(names, false);
  }

  treeAddReposDialog(names: string[]) {
    void this.moveReposDialog(names, true);
  }

  async moveReposDialog(names: string[], add: boolean) {
    if (!this.editable() || !names.length) return;
    const layout = this.layout() ?? empty();
    const choices = flattenFolderChoices(flatten(layout.folders)).filter(
      (choice) => (add ? choice.id !== null : true),
    );
    const result = await chooseFolderDialog(choices, {
      title: add ? tr("addMembership") : tr("moveReposTitle"),
      message: tr("moveReposMessage", String(names.length)),
    });
    if (result === undefined || !this.editable()) return;
    this.treeMoveRepos(names, result, add);
  }

  treeRemoveMembership(folder: Folder, name: string) {
    if (!this.editable()) return;
    this.change((layout) => {
      const target = flatten(layout.folders).find(
        (item) => item.id === folder.id,
      );
      if (target)
        target.repositories = target.repositories.filter(
          (repo) => repo.toLowerCase() !== name.toLowerCase(),
        );
    });
  }

  treeReorderFolder(id: string, parent: string | null, delta: number) {
    if (!this.editable()) return;
    this.change((layout) => {
      const siblings =
        flatten(layout.folders).find((item) => item.id === parent)?.children ??
        layout.folders;
      const index = siblings.findIndex((item) => item.id === id);
      const next = index + delta;
      if (index >= 0 && next >= 0 && next < siblings.length)
        [siblings[index], siblings[next]] = [siblings[next], siblings[index]];
    });
  }

  treeReorderRepo(folderId: string, name: string, delta: number) {
    if (!this.editable()) return;
    this.change((layout) => {
      const repositories = flatten(layout.folders).find(
        (item) => item.id === folderId,
      )?.repositories;
      if (!repositories) return;
      const index = repositories.findIndex(
        (repo) => repo.toLowerCase() === name.toLowerCase(),
      );
      const next = index + delta;
      if (index >= 0 && next >= 0 && next < repositories.length)
        [repositories[index], repositories[next]] = [
          repositories[next],
          repositories[index],
        ];
    });
  }

  treeSetVisibility(folder: Folder, value: Visibility) {
    void this.setVisibility(folder, value);
  }

  async setVisibility(folder: Folder, value: Visibility) {
    if (!this.editable()) return;
    if (value === "public") {
      const confirmed = await confirmDialog({
        title: tr("confirmPublicFolderTitle"),
        message: tr("confirmPublicFolder"),
        confirmLabel: tr("visibility_public"),
      });
      if (!confirmed) return;
    }
    if (!this.editable() || !this.alive()) return;
    this.remember();
    this.setPolicies([
      ...this.policies().filter((policy) => policy.id !== folder.id),
      { id: folder.id, visibility: value },
    ]);
    this.persist();
    this.renderTree();
  }

  treeToggleSelect(name: string, selected: boolean) {
    if (!this.alive()) return;
    if (selected) this.selection.add(name);
    else this.selection.delete(name);
    this.renderEditBar();
    for (const checkbox of this.treeHost.querySelectorAll<HTMLInputElement>(
      "input[data-rc-select]",
    ))
      checkbox.checked = this.selection.has(checkbox.dataset.rcSelect ?? "");
  }

  treeClearSelection() {
    this.selection.clear();
    this.renderEditBar();
    for (const checkbox of this.treeHost.querySelectorAll<HTMLInputElement>(
      "input[data-rc-select]",
    ))
      checkbox.checked = false;
  }

  // ----- publishing -----
  currentDraft(): Layout {
    return validated(this.layout() ?? this.remote ?? empty());
  }

  async preparePublication() {
    if (
      !this.editable() ||
      !this.canPublish() ||
      !this.identity ||
      (this.mode !== "full" && this.mode !== "publicEdit")
    )
      throw Error("Draft unavailable");
    const identity = this.identity;
    const full = this.mode === "full";
    const saved = full ? this.saved.fullDraft : this.saved.publicDraft;
    if (!saved) throw Error("Missing edit baseline");
    const local = validated(saved.layout);
    const localPolicies = this.approvedPolicies(local);
    const before = JSON.stringify([saved, localPolicies]);
    await verifyViewer(this.url, identity, this.abort.signal);
    const published = await readPublicLayout(this.target, this.abort.signal);
    let privateState: RemoteState | undefined;
    if (full) {
      try {
        privateState = await readPrivateState(
          this.target,
          identity,
          this.abort.signal,
        );
      } catch (error) {
        if (saved.privateDerived || this.privateVerified) {
          if (error instanceof AccessLost && this.alive())
            this.invalidatePrivate();
          throw error;
        }
        // Public-only drafts may be published before the private repository
        // is initialized. Never treat a failed private read as a writable empty file.
        if (!(error instanceof AccessLost)) throw error;
      }
    }
    if (
      !this.alive() ||
      !this.editable() ||
      before !==
        JSON.stringify([
          full ? this.saved.fullDraft : this.saved.publicDraft,
          this.approvedPolicies(local),
        ])
    )
      throw Error("Draft changed");

    let latest = published ?? empty();
    let remotePolicies: VisibilityPolicy[] = [];
    if (privateState) {
      const changed =
        this.privateBody !== privateState.body ||
        JSON.stringify(this.remote) !== JSON.stringify(published);
      if (changed) this.conflictChoices.clear();
      this.remote = published;
      this.privateBody = privateState.body;
      this.privateVerified = true;
      this.privateExpires = Date.now() + 60000;
      this.privateOverlay =
        privateState.body === null ? null : asPrivate(privateState);
      this.privateMerge = null;
      if (this.privateOverlay) {
        const merged = mergePrivateLayout(
          published,
          this.privateOverlay,
          this.conflictChoices,
        );
        this.privateMerge = merged;
        if (merged.conflict) {
          this.reviewConflicts();
          throw Error("Private overlay conflict");
        }
        latest = merged.layout;
        remotePolicies = this.privateOverlay.visibility;
      }
    }
    // Conflict choices belong to this exact three-way input, not a folder ID
    // forever. A newer remote revision invalidates every earlier choice.
    const snapshot = JSON.stringify([
      before,
      published,
      privateState?.body,
      latest,
      remotePolicies,
    ]);
    if (this.draftConflictKey !== snapshot) {
      this.draftChoices.clear();
      this.draftConflictKey = snapshot;
    }
    const compute = () => {
      const result = mergePrivateLayout(
        latest,
        { version: 1, base: saved.base, layout: local, visibility: [] },
        this.draftChoices,
      );
      const policy = mergeVisibility(
        saved.basePolicies ?? [],
        remotePolicies,
        localPolicies,
        result.layout,
        this.draftChoices,
      );
      // A public approval authorizes exactly the reviewed label/description,
      // not a different label arriving from a concurrent private edit.
      const approved = (
        layout: Layout,
        policies: VisibilityPolicy[],
        id: string,
        f: Folder,
      ) =>
        policies.some((p) => p.id === id && p.visibility === "public") &&
        flatten(layout.folders).some(
          (item) =>
            item.id === id &&
            item.name === f.name &&
            item.description === f.description,
        );
      const mergedFolders = new Map(
        flatten(result.layout.folders).map((f) => [f.id, f]),
      );
      const visibility = policy.visibility.filter(
        (p) =>
          p.visibility !== "public" ||
          approved(local, localPolicies, p.id, mergedFolders.get(p.id)!) ||
          approved(latest, remotePolicies, p.id, mergedFolders.get(p.id)!),
      );
      return {
        layout: result.layout,
        visibility,
        conflicts: [...result.conflicts, ...policy.conflicts],
      };
    };
    const merged = compute();
    if (merged.conflicts.length) {
      openConflictDialog({
        draft: true,
        conflicts: merged.conflicts,
        alive: () => this.alive() && this.draftConflictKey === snapshot,
        choice: (key) => this.draftChoices.get(key),
        resolve: (key, choice) => {
          this.draftChoices.set(key, choice);
        },
        reset: () => this.draftChoices.clear(),
        result: () => JSON.stringify(compute().layout, null, 2),
      });
      throw Error("Concurrent draft conflict");
    }

    const projection = await projectPublic(
      this.target,
      merged.layout,
      merged.visibility,
      this.abort.signal,
      published,
    );
    if (!this.alive() || !this.editable()) throw Error("Session changed");
    const publicLayout = projection.layout;
    // Keep the original editing baseline until a verified remote revision was
    // actually merged. Persist the rebased draft as a new baseline so resolved
    // conflicts do not reappear after reopening the dialog or the browser.
    const rebased: Draft = {
      base: validated(latest),
      layout: merged.layout,
      publicBase: published,
      basePolicies: remotePolicies.filter((p) =>
        flatten(latest.folders).some((f) => f.id === p.id),
      ),
      privateDerived: full && (!!privateState || !!saved.privateDerived),
      ...(privateState ? { privateBase: privateState.body } : {}),
    };
    if (full) this.saved.fullDraft = rebased;
    else this.saved.publicDraft = rebased;
    this.remote = published;
    this.setPolicies(merged.visibility);
    this.persist();

    const old = flatten(published?.folders ?? []);
    const next = flatten(publicLayout.folders);
    const memberships = (folders: Folder[]) =>
      new Set(
        folders.flatMap((folder) =>
          folder.repositories.map(
            (repo) => folder.id + ":" + repo.toLowerCase(),
          ),
        ),
      );
    const oldMembers = memberships(old),
      newMembers = memberships(next);
    return {
      draft: merged.layout,
      publicLayout,
      fullLayout: merged.layout,
      published,
      names: projection.names,
      privateState,
      visibility: merged.visibility,
      fingerprint: JSON.stringify([
        published,
        privateState?.body,
        privateState?.branch,
        publicLayout,
        merged.layout,
        merged.visibility,
      ]),
      summary: [
        String(old.length),
        String(next.length),
        String([...newMembers].filter((item) => !oldMembers.has(item)).length),
        String([...oldMembers].filter((item) => !newMembers.has(item)).length),
      ] as [string, string, string, string],
    };
  }

  async publish(kind: ConfigKind, previewFingerprint: string) {
    if (this.publishingBusy || !this.canPublish() || !this.alive()) return;
    const filters = new URL(this.url).searchParams;
    const filtered = ["q", "query", "language", "type", "visibility"].some(
      (key) => {
        const value = filters.get(key);
        return !!value && value !== "all";
      },
    );
    if (
      !this.editable() ||
      (this.mode !== "full" && this.mode !== "publicEdit") ||
      (kind === "private" && this.mode !== "full") ||
      this.waiting ||
      this.partial ||
      !this.collected ||
      filtered
    ) {
      this.notice = tr("publishBlocked");
      this.renderStatus();
      return;
    }
    this.publishingBusy = true;
    this.notice = tr("checking");
    this.renderStatus();
    try {
      const view = await this.preparePublication();
      if (view.fingerprint !== previewFingerprint) {
        // Do not publish a result different from the one actually reviewed.
        this.notice = tr("publishConflict");
        closeAllModals();
        this.publishEditor();
        return;
      }
      const confirmed = await confirmDialog({
        title: tr(
          kind === "public"
            ? "confirmPublicPublishTitle"
            : "confirmPrivatePublishTitle",
        ),
        message: tr(
          kind === "public" ? "confirmPublicPublish" : "confirmPrivatePublish",
        ),
        confirmLabel: tr(
          kind === "public" ? "publishPublic" : "publishPrivate",
        ),
        danger: kind === "private",
      });
      if (!confirmed || !this.alive() || !this.editable() || !this.identity)
        return;
      const identity = this.identity;
      const state =
        kind === "public"
          ? await readPublicState(this.target, this.abort.signal)
          : await readPrivateState(this.target, identity, this.abort.signal);
      if (!this.alive()) return;
      const latestPublic = await readPublicLayout(
        this.target,
        this.abort.signal,
      );
      if (JSON.stringify(latestPublic) !== JSON.stringify(view.published))
        throw Error("Concurrent public update");
      if (view.privateState) {
        const latestPrivate =
          kind === "private"
            ? state
            : await readPrivateState(this.target, identity, this.abort.signal);
        if (
          latestPrivate.body !== view.privateState.body ||
          latestPrivate.branch !== view.privateState.branch
        )
          throw Error("Concurrent private update");
      }
      if (!this.alive() || !this.editable()) throw Error("Session changed");
      if (
        kind === "public" &&
        JSON.stringify(asPublic(state)) !== JSON.stringify(view.published)
      )
        throw Error("Concurrent public update");
      if (kind === "private" && !view.privateState)
        throw Error("Private target unavailable");
      const body =
        kind === "public"
          ? view.publicLayout
          : makePrivateLayout(
              view.published ?? empty(),
              view.draft,
              view.visibility,
            );
      const url = await prepare(
        identity,
        this.target,
        state,
        JSON.stringify(body),
        this.abort.signal,
        view.privateState,
      );
      if (this.alive() && this.editable()) location.assign(url);
    } catch {
      if (this.alive()) {
        this.notice = tr("publishBlocked");
        this.renderStatus();
      }
    } finally {
      this.publishingBusy = false;
    }
  }

  publishEditor() {
    if (!this.canPublish() || !this.alive() || !this.editable()) return;
    openPublishDialog({
      canPrivate: this.mode === "full",
      identity: this.identity ?? "",
      target: this.target,
      alive: () => this.alive() && this.editable(),
      draft: () => this.currentDraft(),
      prepare: () => this.preparePublication(),
      publish: (kind, fingerprint) => this.publish(kind, fingerprint),
      verify: async (kind) => {
        if (!this.alive() || !this.identity) return "publishBlocked";
        try {
          return await verifyPublication(
            this.identity,
            this.target,
            kind,
            this.abort.signal,
          );
        } catch {
          return "publishBlocked";
        }
      },
      cancelPending: async () => {
        if (!this.alive() || !this.identity) return;
        await Promise.all([
          cancelPublication(this.identity, this.target, "public"),
          cancelPublication(this.identity, this.target, "private"),
        ]);
      },
      saveDraft: () => this.persist(),
      advanced: () => this.configEditor(),
    });
  }

  reviewConflicts() {
    if (!this.privateMerge) return;
    const reviewedBody = this.privateBody;
    const reviewedPublic = JSON.stringify(this.remote);
    const initial = [...this.privateMerge.conflicts];
    openConflictDialog({
      conflicts: initial,
      alive: () =>
        this.alive() &&
        this.privateVerified &&
        this.privateBody === reviewedBody &&
        JSON.stringify(this.remote) === reviewedPublic,
      result: () => JSON.stringify(this.privateView(), null, 2),
      choice: (key) => this.conflictChoices.get(key),
      resolve: (key, choice) => {
        this.conflictChoices.set(key, choice);
        this.render();
      },
      reset: () => {
        this.conflictChoices.clear();
        this.render();
      },
    });
  }

  publishSetup() {
    const owner = this.target.owner;
    const publicRepo = this.target.organization ? ".github" : owner;
    // The setup links do not grant rights or change repository visibility.
    // GitHub asks the user to confirm owner, privacy and initialization.
    const options = [
      ["public", publicRepo],
      ["private", "repocanopy-private"],
    ];
    void chooseFolderDialog(
      options.map(([kind, repo]) => ({
        id: kind,
        label: repo + " (" + kind + ")",
        depth: 0,
      })),
      {
        title: tr("createConfigRepo"),
        message: tr("setupRepositoryNotice"),
        confirmLabel: tr("createConfigRepo"),
      },
    ).then((kind) => {
      if (!this.alive() || (kind !== "public" && kind !== "private")) return;
      const name = kind === "private" ? "repocanopy-private" : publicRepo;
      window.open(
        "https://github.com/new?" +
          new URLSearchParams({ name, owner, visibility: kind }),
        "_blank",
        "noopener,noreferrer",
      );
    });
  }

  configEditor() {
    if (!this.alive()) return;
    openConfigDialog({
      layout: () => this.currentDraft(),
      editable: () => this.editable(),
      alive: () => this.alive(),
      projection: (layout) => this.projection(layout),
      importLayout: (layout) =>
        this.change((draft) => {
          draft.folders = layout.folders;
        }),
      backup: (layout) => {
        if (!this.alive() || !this.identity) throw Error("Session unavailable");
        return createBackup(
          this.identity,
          this.target,
          layout,
          this.approvedPolicies(layout),
        );
      },
      restore: (raw) => {
        if (!this.editable() || !this.identity)
          throw Error("Editing unavailable");
        const backup = readBackup(raw, this.identity, this.target);
        this.change((draft) => {
          draft.folders = backup.layout.folders;
        });
        if (JSON.stringify(this.layout()) !== JSON.stringify(backup.layout))
          throw Error("Restore failed");
        this.setPolicies(backup.visibility);
        this.persist();
        this.render();
      },
      path: this.target.organization
        ? "repository-folders.json"
        : ".github/repository-folders.json",
      target: this.target,
    });
  }
}

document
  .querySelectorAll("[data-repocanopy]")
  .forEach((element) => element.remove());
let active: Session | null = null;
let timer: number | undefined;
let navigating = false;

function reconcile() {
  if (navigating) return;
  clearPublishingEditor();
  const url = location.href;
  let target: Target | null = null;
  try {
    target = targetFromURL(url);
  } catch {
    target = null;
  }
  const identity = viewer(document);
  if (
    active &&
    (active.url !== url ||
      !active.root.isConnected ||
      !active.page.container.isConnected ||
      active.identity !== identity)
  ) {
    active.dispose();
    active = null;
  }
  if (!target) {
    void import("./publishing.ts")
      .then((module) => module.attachPublishingEditor())
      .catch(() => {});
    return;
  }
  if (active) return;
  try {
    const page = readPage(document, target, url);
    if (!page) return;
    active = new Session(target, page, url, identity);
    void active.load();
  } catch {
    active = null;
  }
}

function schedule() {
  if (timer !== undefined) clearTimeout(timer);
  timer = window.setTimeout(reconcile, 100);
}

const observer = new MutationObserver((records) => {
  if (active && !active.alive()) {
    active.dispose();
    active = null;
  }
  clearPublishingEditor();
  if (
    records.some(
      (record) =>
        !(
          record.target instanceof Element &&
          record.target.closest(
            "[data-repocanopy], [data-repocanopy-publish], .rc-dialog",
          )
        ),
    )
  ) {
    if (active) {
      const external = records.some(
        (record) =>
          active &&
          !active.recentlyMutated() &&
          active.page.container.contains(record.target) &&
          record.type === "childList",
      );
      if (external) {
        active.dispose();
        active = null;
      }
    }
    schedule();
  }
});
observer.observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["content"],
});

function disposeSession() {
  active?.dispose();
  active = null;
  clearPublishingEditor(true);
  closeAllModals();
  closeAllMenus();
}

for (const event of ["turbo:before-cache", "turbo:before-render", "pjax:start"])
  window.addEventListener(
    event,
    () => {
      navigating = true;
      disposeSession();
    },
    true,
  );
window.addEventListener("turbo:before-visit", disposeSession, true);
window.addEventListener(
  "pagehide",
  () => {
    navigating = true;
    observer.disconnect();
    if (timer !== undefined) clearTimeout(timer);
    disposeSession();
  },
  true,
);
for (const event of ["turbo:load", "turbo:render", "pjax:end", "pageshow"])
  window.addEventListener(event, () => {
    navigating = false;
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["content"],
    });
    schedule();
  });
window.addEventListener("popstate", () => {
  navigating = false;
  disposeSession();
  schedule();
});
function resume() {
  if (active && !active.alive()) disposeSession();
  else if (active && (active.privateAttempted || active.verifiedEditor)) {
    if (active.privateVerified && Date.now() >= active.privateExpires)
      active.invalidatePrivate(false);
    void active.autoSyncPrivate();
  }
  void revalidatePublishingEditor(true);
  schedule();
}
window.addEventListener("focus", resume);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") resume();
});
schedule();

const lifecycle = window.setInterval(() => {
  try {
    if (!ext.runtime.id) throw Error("Extension disabled");
  } catch {
    disposeSession();
    observer.disconnect();
    clearInterval(lifecycle);
    return;
  }
  clearPublishingEditor();
  if (document.visibilityState === "visible") void revalidatePublishingEditor();
  if (active && !active.alive()) disposeSession();
  if (active && document.visibilityState === "visible") {
    const now = Date.now();
    if (
      now >= active.nextRevalidation &&
      (active.privateRetryPending ||
        (active.privateVerified && now >= active.privateExpires - 15000) ||
        (active.verifiedEditor && now >= active.editorExpires - 15000) ||
        (!active.verifiedEditor &&
          active.editMode &&
          (active.mode === "full" || active.mode === "publicEdit")) ||
        (!active.privateVerified &&
          !!active.saved.fullDraft?.privateDerived &&
          active.mode === "full"))
    )
      void active.autoSyncPrivate();
    if (active.privateVerified && now >= active.privateExpires)
      active.invalidatePrivate(false);
    if (active.verifiedEditor && now >= active.editorExpires) {
      active.verifiedEditor = false;
      active.notice = tr("verificationPending");
      active.render();
    }
  }
  if (!navigating && !active && targetFromURL(location.href)) schedule();
}, 1500);
