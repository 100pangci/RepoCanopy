import {
  empty,
  validated,
  flatten,
  mergeLayouts,
  publicExport,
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
  type MergeChoice,
  type MergeResult,
  type PrivateLayout,
} from "./private-layout.ts";
import {
  asPrivate,
  asPublic,
  freshPublicNames,
  readPrivateState,
  readPublicState,
  readPublicLayout,
  verifyViewer,
  type ConfigKind,
} from "./remote-layout.ts";
import {
  clearPublishingEditor,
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
import { dropdownButton, type MenuEntry } from "./ui/menu.ts";
import {
  chooseFolderDialog,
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

type Mode =
  | "developer"
  | "personal"
  | "customized"
  | "original"
  | "publicEdit"
  | "full";
type Draft = { base: Layout; layout: Layout; privateDerived?: boolean };
type Saved = {
  personal?: Layout;
  customized?: { base: Layout; layout: Layout };
  mode?: Mode;
  publicDraft?: Draft;
  fullDraft?: Draft;
  policyByMode?: Partial<Record<Mode, VisibilityPolicy[]>>;
};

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
  privateAttempted = false;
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
      location.href === this.url &&
      viewer(document) === this.identity
    );
  }

  dispose() {
    this.abort.abort();
    if (this.filterTimer !== undefined) {
      window.clearTimeout(this.filterTimer);
      this.filterTimer = undefined;
    }
    this.privateOverlay = null;
    this.privateExpires = 0;
    this.privateMerge = null;
    this.conflictChoices.clear();
    this.editorExpires = 0;
    this.adapter.dispose();
    this.root.remove();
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
        const stored = (await ext.storage.local.get(this.key))[this.key] as
          | Saved
          | undefined;
        if (stored) {
          if (stored.personal) this.saved.personal = validated(stored.personal);
          if (stored.customized)
            this.saved.customized = {
              base: validated(stored.customized.base),
              layout: validated(stored.customized.layout),
            };
          if (stored.publicDraft)
            this.saved.publicDraft = {
              base: validated(stored.publicDraft.base),
              layout: validated(stored.publicDraft.layout),
            };
          if (stored.fullDraft)
            this.saved.fullDraft = {
              base: validated(stored.fullDraft.base),
              layout: validated(stored.fullDraft.layout),
              privateDerived: stored.fullDraft.privateDerived !== false,
            };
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
      if (this.alive())
        this.remote =
          response.value === null ? null : validated(response.value);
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
    if (!this.key) return;
    const key = this.key;
    const snapshot = structuredClone({ ...this.saved, mode: this.mode });
    this.writeQueue = this.writeQueue
      .catch(() => {})
      .then(() => ext.storage.local.set({ [key]: snapshot }))
      .catch(() => {
        if (this.alive()) this.notice = tr("storageError");
        if (this.alive()) this.renderStatus();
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
      Date.now() >= this.privateExpires ||
      !this.alive()
    ) {
      this.privateMerge = null;
      return null;
    }
    this.privateMerge = mergePrivateLayout(
      this.remote,
      this.privateOverlay,
      this.conflictChoices,
    );
    return this.privateMerge.layout;
  }

  // A draft may exist from edits made while the private overlay was still in
  // flight (or before it ever loaded). Folding the overlay into that draft
  // keeps its private folders and memberships instead of letting a later
  // private publication silently drop them.
  private reconcileFullDraft() {
    const draft = this.saved.fullDraft;
    if (!draft || draft.privateDerived) return;
    const view = this.privateView();
    if (!view || this.privateMerge?.conflict) return;
    this.saved.fullDraft = {
      base: validated(draft.base),
      layout: mergeLayouts(draft.base, draft.layout, view),
      privateDerived: true,
    };
    this.persist();
  }

  invalidatePrivate() {
    if (!this.privateOverlay && !this.verifiedEditor) return;
    this.privateOverlay = null;
    this.privateExpires = 0;
    this.privateMerge = null;
    this.conflictChoices.clear();
    this.editorExpires = 0;
    this.verifiedEditor = false;
    if (this.mode === "full" || this.mode === "publicEdit") {
      this.editMode = false;
      this.mode = "developer";
    }
    this.render();
  }

  async autoSyncPrivate() {
    if (!this.identity || this.identity === "anonymous" || !this.alive())
      return;
    this.privateAttempted = true;
    try {
      const current = await readPrivateState(
        this.target,
        this.identity,
        this.abort.signal,
      );
      if (!this.alive()) return;
      this.privateOverlay = asPrivate(current);
      this.privateExpires = Date.now() + 60000;
      this.privateMerge = mergePrivateLayout(
        this.remote,
        this.privateOverlay,
        this.conflictChoices,
      );
      this.reconcileFullDraft();
      this.render();
      if (this.layout() && this.mode !== "original") this.loadMore();
    } catch {
      // No readable private layout: keep the native/public experience.
    }
  }

  async syncPrivate() {
    if (!this.identity || this.identity === "anonymous" || !this.alive())
      return;
    this.privateAttempted = true;
    this.privateOverlay = null;
    this.privateExpires = 0;
    this.privateMerge = null;
    this.conflictChoices.clear();
    this.notice = tr("checking");
    this.render();
    try {
      const current = await readPrivateState(
        this.target,
        this.identity,
        this.abort.signal,
      );
      if (!this.alive()) return;
      this.remote = await readPublicLayout(this.target, this.abort.signal);
      if (!this.alive()) return;
      this.privateOverlay = asPrivate(current);
      this.privateExpires = Date.now() + 60000;
      this.privateMerge = mergePrivateLayout(
        this.remote,
        this.privateOverlay,
        this.conflictChoices,
      );
      this.notice = tr(
        this.privateMerge.conflict ? "privateConflictNotice" : "privateLoaded",
      );
      this.reconcileFullDraft();
      this.render();
      if (this.layout() && this.mode !== "original") this.loadMore();
    } catch {
      if (!this.alive()) return;
      this.notice = tr("privateUnavailable");
      this.render();
    }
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
        (!this.saved.fullDraft?.privateDerived || this.privateView())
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
      this.editMode &&
      !!this.key &&
      (this.mode === "personal" ||
        this.mode === "customized" ||
        (this.verifiedEditor &&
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
          base:
            this.saved.publicDraft?.base ?? validated(this.remote ?? empty()),
          layout,
        };
      else if (this.mode === "full")
        this.saved.fullDraft = {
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

  projection(
    layout: Layout,
    knownPublic: ReadonlySet<string>,
    published = this.remote ?? empty(),
  ) {
    const source = new Map(
      flatten((this.layout() ?? empty()).folders).map((folder) => [
        folder.id,
        folder,
      ]),
    );
    const candidate = new Map(
      flatten(layout.folders).map((folder) => [folder.id, folder]),
    );
    return publicExport(
      layout,
      knownPublic,
      this.policies().filter((policy) => {
        const before = source.get(policy.id);
        const after = candidate.get(policy.id);
        return (
          !!after &&
          (policy.visibility !== "public" ||
            (before?.name === after.name &&
              before.description === after.description))
        );
      }),
      published,
    );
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

  async beginPublisherEdit() {
    if (!this.key || !this.alive() || this.editMode) return;
    const identity = this.identity;
    if (!identity || identity === "anonymous") return;
    if (!this.verifiedEditor) {
      this.notice = tr("checking");
      this.renderStatus();
      try {
        await verifyViewer(this.url, identity, this.abort.signal);
      } catch {
        if (this.alive()) {
          this.notice = tr("publishBlocked");
          this.renderStatus();
        }
        return;
      }
      if (!this.alive()) return;
      this.verifiedEditor = true;
      this.editorExpires = Date.now() + 60000;
      this.notice = "";
    }
    this.editMode = true;
    this.mode = "full";
    this.selection.clear();
    this.expanded.clear();
    this.persist();
    this.render();
    if (!this.privateOverlay) void this.autoSyncPrivate();
    this.loadMore();
  }

  finishEdit() {
    this.editMode = false;
    this.selection.clear();
    if (this.canPublish()) {
      if (this.remote || this.privateView()) this.mode = "developer";
      else {
        const local = this.layout();
        if (local) this.saved.personal = local;
        this.mode = "personal";
      }
    } else this.mode = this.remote ? "customized" : "personal";
    this.persist();
    this.render();
  }

  switch(mode: Mode) {
    if (!this.key && (mode === "personal" || mode === "customized")) return;
    if (
      mode === "full" &&
      this.saved.fullDraft?.privateDerived &&
      !this.privateView()
    ) {
      this.notice = tr("privateUnavailable");
      this.render();
      return;
    }
    if ((mode === "full" || mode === "publicEdit") && !this.verifiedEditor) {
      if (!this.canPublish() || !this.identity) return;
      const identity = this.identity;
      void verifyViewer(this.url, identity, this.abort.signal)
        .then(() => {
          if (!this.alive()) return;
          this.verifiedEditor = true;
          this.editorExpires = Date.now() + 60000;
          this.editMode = true;
          this.switch(mode);
        })
        .catch(() => {
          if (this.alive()) {
            this.notice = tr("publishBlocked");
            this.render();
          }
        });
      return;
    }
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
    if (name === null) return;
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
    if (name === null) return;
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
    if (value === null) return;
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
    if (!confirmed) return;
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
    if (result === undefined) return;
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
    this.remember();
    this.setPolicies([
      ...this.policies().filter((policy) => policy.id !== folder.id),
      { id: folder.id, visibility: value },
    ]);
    this.persist();
    this.renderTree();
  }

  treeToggleSelect(name: string, selected: boolean) {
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

  async preparePublication(): Promise<{
    draft: Layout;
    publicLayout: Layout;
    fullLayout: Layout;
    published: Layout | null;
    names: Set<string>;
    summary: [string, string, string, string];
  }> {
    const draft = this.currentDraft();
    const names = await freshPublicNames(this.target, this.abort.signal);
    const published = await readPublicLayout(this.target, this.abort.signal);
    const publicLayout = this.projection(draft, names, published ?? empty());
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
    const before = memberships(old);
    const after = memberships(next);
    const fullLayout =
      this.mode === "full" || this.mode === "publicEdit"
        ? draft
        : this.mode === "personal" || this.mode === "customized"
          ? draft
          : draft;
    return {
      draft,
      publicLayout,
      fullLayout,
      published,
      names,
      summary: [
        String(old.length),
        String(next.length),
        String([...after].filter((item) => !before.has(item)).length),
        String([...before].filter((item) => !after.has(item)).length),
      ],
    };
  }

  async publish(kind: ConfigKind) {
    if (this.publishingBusy || !this.canPublish()) return;
    const filters = new URL(this.url).searchParams;
    const filtered = ["q", "query", "language", "type", "visibility"].some(
      (key) => {
        const value = filters.get(key);
        return !!value && value !== "all";
      },
    );
    if (
      !this.verifiedEditor ||
      (this.mode !== "full" && this.mode !== "publicEdit") ||
      (kind === "private" &&
        (this.mode !== "full" || this.privateMerge?.conflict)) ||
      this.waiting ||
      this.partial ||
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
      const confirmed = await confirmDialog({
        title:
          kind === "public"
            ? tr("confirmPublicPublishTitle")
            : tr("confirmPrivatePublishTitle"),
        message: tr(
          kind === "public" ? "confirmPublicPublish" : "confirmPrivatePublish",
        ),
        confirmLabel: tr(
          kind === "public" ? "publishPublic" : "publishPrivate",
        ),
        danger: kind === "private",
      });
      if (!confirmed) return;
      const identity = this.identity;
      if (!identity) return;
      if (kind === "public") {
        const state = await readPublicState(this.target, this.abort.signal);
        if (
          JSON.stringify(asPublic(state)) === JSON.stringify(view.published)
        ) {
          const url = await prepare(
            identity,
            this.target,
            state,
            JSON.stringify(view.publicLayout),
          );
          if (this.alive()) location.assign(url);
        } else throw Error("Concurrent public update");
      } else {
        const state = await readPrivateState(
          this.target,
          identity,
          this.abort.signal,
        );
        if (!this.alive()) return;
        const old = state.body === null ? null : asPrivate(state);
        if (old && mergePrivateLayout(view.publicLayout, old).conflict)
          throw Error("Private base conflict");
        const full = makePrivateLayout(
          view.publicLayout,
          view.draft,
          this.policies().filter((policy) =>
            flatten(view.draft.folders).some(
              (folder) => folder.id === policy.id,
            ),
          ),
        );
        const url = await prepare(
          identity,
          this.target,
          state,
          JSON.stringify(full),
        );
        if (this.alive()) location.assign(url);
      }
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
    if (!this.canPublish() || !this.alive()) return;
    openPublishDialog({
      canPrivate:
        this.mode === "full" &&
        !!this.privateOverlay &&
        !this.privateMerge?.conflict,
      identity: this.identity ?? "",
      target: this.target,
      draft: () => this.currentDraft(),
      prepare: () => this.preparePublication(),
      publish: (kind) => this.publish(kind),
      verify: async (kind) => {
        const identity = this.identity;
        if (!identity) return "publishBlocked";
        try {
          return await verifyPublication(identity, this.target, kind);
        } catch {
          return "publishBlocked";
        }
      },
      cancelPending: async () => {
        const identity = this.identity;
        if (!identity) return;
        await Promise.all([
          cancelPublication(identity, this.target, "public"),
          cancelPublication(identity, this.target, "private"),
        ]);
      },
      saveDraft: () => {
        this.persist();
      },
      advanced: () => this.configEditor(),
    });
  }

  reviewConflicts() {
    if (!this.privateMerge) return;
    const initial = [...this.privateMerge.conflicts];
    openConflictDialog({
      conflicts: initial,
      choice: (key) => this.conflictChoices.get(key),
      resolve: (key, choice) => {
        this.conflictChoices.set(key, choice);
        this.reconcileFullDraft();
        this.render();
      },
      reset: () => {
        this.conflictChoices.clear();
        this.render();
      },
    });
  }

  configEditor() {
    openConfigDialog({
      layout: () => this.currentDraft(),
      editable: () => this.editable(),
      projection: (layout) =>
        this.projection(layout, new Set(this.rows.keys())),
      importLayout: (layout) =>
        this.change((draft) => {
          draft.folders = layout.folders;
        }),
      localLayout: () => this.layout(),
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

function reconcile() {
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
    if (!page || !page.rows.length) return;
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
observer.observe(document.documentElement, { childList: true, subtree: true });

for (const event of [
  "turbo:load",
  "turbo:render",
  "pjax:end",
  "popstate",
  "pageshow",
])
  window.addEventListener(event, schedule);
window.addEventListener("focus", () => {
  if (active && (active.privateOverlay || active.verifiedEditor)) {
    const session = active;
    if (session.identity)
      void verifyViewer(
        session.url,
        session.identity,
        session.abort.signal,
      ).catch(() => {
        if (session.alive()) session.invalidatePrivate();
      });
  }
  schedule();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") active?.invalidatePrivate();
  else schedule();
});
window.addEventListener("pagehide", () => {
  active?.dispose();
  active = null;
});
schedule();

const lifecycle = window.setInterval(() => {
  try {
    if (!ext.runtime.id) {
      active?.dispose();
      active = null;
      observer.disconnect();
      clearInterval(lifecycle);
      return;
    }
  } catch {
    active?.dispose();
    active = null;
    observer.disconnect();
    clearInterval(lifecycle);
    return;
  }
  if (
    active &&
    ((active.privateExpires && Date.now() >= active.privateExpires) ||
      (active.editorExpires && Date.now() >= active.editorExpires))
  )
    active.invalidatePrivate();
  if (
    (active &&
      (active.url !== location.href || active.identity !== viewer(document))) ||
    (!active && targetFromURL(location.href))
  )
    schedule();
}, 1500);
