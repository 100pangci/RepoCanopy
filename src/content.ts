import {
  empty,
  validated,
  parseLayout,
  flatten,
  group,
  publicExport,
  validatePolicies,
  type VisibilityPolicy,
  localKey,
  targetFromURL,
  mergeLayouts,
  LIMIT,
  type Layout,
  type Folder,
  type Target,
} from "./protocol.ts";
import { ext, tr } from "./browser.ts";
import {
  readPage,
  viewer,
  safeCard,
  collectPages,
  type Page,
  type Repo,
} from "./github.ts";
type Mode = "developer" | "personal" | "customized" | "original";
type Saved = {
  personal?: Layout;
  customized?: { base: Layout; layout: Layout };
  mode?: Mode;
  policies?: VisibilityPolicy[];
};
const node = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (key: string, fn: () => void) => {
  const e = node("button", tr(key));
  e.type = "button";
  e.addEventListener("click", fn);
  return e;
};
const allowedModes: Mode[] = [
  "developer",
  "personal",
  "customized",
  "original",
];
class Session {
  abort = new AbortController();
  root = node("section");
  toolbar = node("div");
  tree = node("div");
  editor = node("div");
  status = node("p");
  remote: Layout | null = null;
  saved: Saved = {};
  mode: Mode = "developer";
  items: Repo[] = [];
  pages = 1;
  partial = false;
  search = "";
  expanded = new Map<string, boolean>();
  selection = new Set<string>();
  drag: { kind: "repo" | "folder"; id: string } | null = null;
  key: string | null;
  waiting = false;
  undoStack: Saved[] = [];
  redoStack: Saved[] = [];
  writeQueue = Promise.resolve();
  constructor(
    readonly target: Target,
    readonly page: Page,
    readonly url: string,
    readonly identity: string | null,
  ) {
    this.key = identity ? localKey(identity, target) : null;
    this.root.className = "rc-root";
    this.root.dataset.repocanopy = "true";
    this.root.setAttribute("aria-label", "RepoCanopy");
    this.toolbar.className = "rc-toolbar";
    this.tree.className = "rc-tree";
    this.status.setAttribute("role", "status");
    this.root.append(this.toolbar, this.status, this.editor, this.tree);
    page.container.before(this.root);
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
    this.root.remove();
  }
  async load() {
    const remote = this.fetchRemote(false);
    if (this.key)
      try {
        const s = (await ext.storage.local.get(this.key))[this.key] as
          | Saved
          | undefined;
        if (s) {
          if (s.personal) this.saved.personal = validated(s.personal);
          if (s.customized)
            this.saved.customized = {
              base: validated(s.customized.base),
              layout: validated(s.customized.layout),
            };
          if (s.mode && allowedModes.includes(s.mode)) this.mode = s.mode;
          const policyLayout =
            this.mode === "personal"
              ? this.saved.personal
              : this.saved.customized?.layout;
          if (policyLayout && s.policies)
            this.saved.policies = validatePolicies(s.policies, policyLayout);
        }
      } catch {}
    if (!this.alive()) return;
    this.items = this.page.items;
    this.render();
    await remote;
    if (!this.alive()) return;
    this.render();
    if (this.mode !== "original" && (this.remote || this.mode !== "developer"))
      this.loadMore();
  }
  async fetchRemote(force: boolean) {
    try {
      const r = (await ext.runtime.sendMessage({
        kind: "config",
        ...this.target,
        force,
      })) as { value: unknown };
      if (this.alive())
        this.remote = r.value === null ? null : validated(r.value);
    } catch {}
  }
  loadMore() {
    if (this.waiting) return;
    this.waiting = true;
    void collectPages(
      this.page,
      this.target,
      this.abort.signal,
      (items, pages, partial) => {
        if (!this.alive()) return;
        this.items = items;
        this.pages = pages;
        this.partial = partial;
        this.renderTree();
      },
      this.url,
    ).finally(() => {
      this.waiting = false;
    });
  }
  persist() {
    if (!this.key) return;
    const key = this.key,
      snapshot = structuredClone({ ...this.saved, mode: this.mode });
    this.writeQueue = this.writeQueue
      .catch(() => {})
      .then(() => ext.storage.local.set({ [key]: snapshot }))
      .catch(() => {
        if (this.alive()) this.status.textContent = tr("storageError");
      });
  }
  layout(): Layout | null {
    if (this.mode === "original") return null;
    if (this.mode === "developer") return this.remote;
    if (this.mode === "personal") return this.saved.personal ?? empty();
    const local = this.saved.customized;
    return local
      ? mergeLayouts(local.base, local.layout, this.remote ?? local.base)
      : (this.remote ?? empty());
  }
  editable() {
    return (
      !!this.key && (this.mode === "personal" || this.mode === "customized")
    );
  }
  change(fn: (layout: Layout) => void) {
    if (!this.editable() || !this.alive()) return;
    try {
      const draft = validated(this.layout() ?? empty());
      fn(draft);
      const layout = validated(draft);
      this.remember();
      if (this.mode === "personal") this.saved.personal = layout;
      else
        this.saved.customized = {
          base: validated(this.remote ?? empty()),
          layout,
        };
      this.saved.policies = (this.saved.policies ?? []).filter((p) =>
        flatten(layout.folders).some((f) => f.id === p.id),
      );
      this.persist();
      this.renderTree();
    } catch {
      this.status.textContent = tr("invalid");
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
  projection(layout: Layout, knownPublic: ReadonlySet<string>) {
    const ids = new Set(flatten(layout.folders).map((f) => f.id));
    return publicExport(
      layout,
      knownPublic,
      (this.saved.policies ?? []).filter((p) => ids.has(p.id)),
      this.remote ?? empty(),
    );
  }
  switch(mode: Mode) {
    if (!this.key && (mode === "personal" || mode === "customized")) return;
    if (this.mode !== mode) {
      this.undoStack = [];
      this.redoStack = [];
      this.saved.policies = [];
    }
    this.mode = mode;
    this.selection.clear();
    this.persist();
    this.render();
    if (mode !== "original" && (this.remote || mode !== "developer"))
      this.loadMore();
  }
  render() {
    this.toolbar.replaceChildren();
    this.editor.replaceChildren();
    const title = node("strong", "RepoCanopy"),
      select = node("select");
    select.setAttribute("aria-label", tr("mode"));
    for (const mode of allowedModes) {
      const option = node("option", tr(mode));
      option.value = mode;
      option.disabled =
        !this.key && (mode === "personal" || mode === "customized");
      select.append(option);
    }
    select.value = this.mode;
    select.onchange = () => this.switch(select.value as Mode);
    const search = node("input");
    search.type = "search";
    search.placeholder = tr("search");
    search.setAttribute("aria-label", tr("search"));
    search.value = this.search;
    search.oninput = () => {
      this.search = search.value;
      this.renderTree();
    };
    this.toolbar.append(
      title,
      select,
      search,
      button("expand", () => {
        for (const f of flatten(this.layout()?.folders ?? []))
          this.expanded.set(f.id, true);
        this.renderTree();
      }),
      button("collapse", () => {
        for (const f of flatten(this.layout()?.folders ?? []))
          this.expanded.set(f.id, false);
        this.renderTree();
      }),
      button("refresh", () => {
        void this.fetchRemote(true).then(() => {
          if (this.alive()) {
            this.render();
            if (this.layout()) this.loadMore();
          }
        });
      }),
      button("original", () => this.switch("original")),
    );
    if (this.editable())
      this.toolbar.append(
        button("newFolder", () => this.create(null)),
        button("undo", () => this.history(true)),
        button("redo", () => this.history(false)),
        button("moveSelected", () => this.moveSelected()),
        button("importExport", () => this.configEditor()),
        button("reset", () => {
          if (confirm(tr("confirmReset"))) {
            if (this.mode === "personal") delete this.saved.personal;
            else delete this.saved.customized;
            this.switch("developer");
          }
        }),
      );
    else if (this.layout())
      this.toolbar.append(button("importExport", () => this.configEditor()));
    this.renderTree();
  }
  create(parent: string | null) {
    const name = prompt(tr("folderName"));
    if (!name) return;
    this.change((l) => {
      const folder: Folder = {
        id: crypto.randomUUID(),
        name,
        repositories: [],
        children: [],
      };
      const p = flatten(l.folders).find((f) => f.id === parent);
      (p ? p.children : l.folders).push(folder);
    });
  }
  moveRepo(names: string[], dest: string | null, add = false, before?: string) {
    this.change((l) => {
      const fs = flatten(l.folders),
        keys = new Set(names.map((n) => n.toLowerCase()));
      if (!add)
        for (const f of fs)
          f.repositories = f.repositories.filter(
            (n) => !keys.has(n.toLowerCase()),
          );
      const target = fs.find((f) => f.id === dest);
      if (target) {
        const values = names.filter(
          (n) =>
            !target.repositories.some(
              (x) => x.toLowerCase() === n.toLowerCase(),
            ),
        );
        const pos = before
          ? target.repositories.findIndex(
              (n) => n.toLowerCase() === before.toLowerCase(),
            )
          : -1;
        target.repositories.splice(
          pos < 0 ? target.repositories.length : pos,
          0,
          ...values,
        );
      }
    });
    this.selection.clear();
    this.renderTree();
  }
  chooseFolder(exclude?: string): string | null | undefined {
    const list = flatten(this.layout()?.folders ?? []).filter(
      (f) => f.id !== exclude,
    );
    const answer = prompt(
      tr("chooseFolder") +
        "\n0: " +
        tr("uncategorized") +
        "\n" +
        list.map((f, i) => i + 1 + ": " + f.name).join("\n"),
    );
    if (answer === null) return undefined;
    if (answer.trim() === "0") return null;
    const index = Number(answer) - 1;
    return Number.isInteger(index) ? list[index]?.id : undefined;
  }
  moveSelected() {
    if (!this.selection.size) return;
    const dest = this.chooseFolder();
    if (dest !== undefined) this.moveRepo([...this.selection], dest);
  }
  moveFolder(id: string, dest: string | null, before?: string) {
    this.change((l) => {
      const flat = flatten(l.folders),
        f = flat.find((x) => x.id === id);
      if (!f || id === dest || flatten(f.children).some((x) => x.id === dest))
        return;
      const source = [l.folders, ...flat.map((x) => x.children)].find((a) =>
        a.some((x) => x.id === id),
      )!;
      source.splice(
        source.findIndex((x) => x.id === id),
        1,
      );
      const target = flat.find((x) => x.id === dest)?.children ?? l.folders;
      const index = before ? target.findIndex((x) => x.id === before) : -1;
      target.splice(index < 0 ? target.length : index, 0, f);
    });
  }
  folderMenu(f: Folder, parent: string | null) {
    const details = node("details");
    details.className = "rc-menu";
    details.append(node("summary", tr("actions")));
    const add = (key: string, fn: () => void) =>
      details.append(button(key, fn));
    add("rename", () => {
      const n = prompt(tr("folderName"), f.name);
      if (n)
        this.change((l) => {
          flatten(l.folders).find((x) => x.id === f.id)!.name = n;
        });
    });
    add("description", () => {
      const value = prompt(tr("description"), f.description ?? "");
      if (value !== null)
        this.change((l) => {
          const target = flatten(l.folders).find((x) => x.id === f.id)!;
          if (value) target.description = value;
          else delete target.description;
        });
    });
    const policy = node("select");
    policy.setAttribute("aria-label", tr("folderVisibility"));
    for (const value of ["auto", "public", "private"] as const) {
      const option = node("option", tr("visibility_" + value));
      option.value = value;
      policy.append(option);
    }
    policy.value =
      this.saved.policies?.find((p) => p.id === f.id)?.visibility ?? "auto";
    policy.onchange = () => {
      if (!this.alive() || !this.editable()) return;
      const value = policy.value;
      if (value !== "auto" && value !== "public" && value !== "private") return;
      if (value === "public" && !confirm(tr("confirmPublicFolder"))) {
        this.renderTree();
        return;
      }
      this.remember();
      this.saved.policies = [
        ...(this.saved.policies ?? []).filter((p) => p.id !== f.id),
        { id: f.id, visibility: value },
      ];
      this.persist();
      this.renderTree();
    };
    details.append(policy);
    add("newFolder", () => this.create(f.id));
    add("move", () => {
      const d = this.chooseFolder(f.id);
      if (d !== undefined) this.moveFolder(f.id, d);
    });
    for (const [key, delta] of [
      ["up", -1],
      ["down", 1],
    ] as const)
      add(key, () =>
        this.change((l) => {
          const siblings =
            flatten(l.folders).find((x) => x.id === parent)?.children ??
            l.folders;
          const i = siblings.findIndex((x) => x.id === f.id),
            j = i + delta;
          if (j >= 0 && j < siblings.length)
            [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
        }),
      );
    add("delete", () => {
      if (confirm(tr("confirmDelete")))
        this.change((l) => {
          const a =
            flatten(l.folders).find((x) => x.id === parent)?.children ??
            l.folders;
          a.splice(
            a.findIndex((x) => x.id === f.id),
            1,
          );
        });
    });
    return details;
  }
  drop(
    e: HTMLElement,
    dest: string | null,
    before?: string,
    folderBefore?: string,
  ) {
    if (!this.editable()) return;
    e.ondragover = (ev) => {
      if (this.drag) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    };
    e.ondrop = (ev) => {
      if (!this.drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      const d = this.drag;
      this.drag = null;
      if (d.kind === "repo")
        this.moveRepo([d.id], dest, ev.ctrlKey || ev.metaKey, before);
      else this.moveFolder(d.id, dest, folderBefore);
    };
  }
  draggable(e: HTMLElement, kind: "repo" | "folder", id: string) {
    if (!this.editable()) return;
    e.draggable = true;
    e.ondragstart = (ev) => {
      ev.stopPropagation();
      this.drag = { kind, id };
      ev.dataTransfer?.setData("text/plain", "RepoCanopy");
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "move";
    };
    e.ondragend = () => {
      this.drag = null;
    };
  }
  card(r: Repo, dest: string | null) {
    const wrap = node("div");
    wrap.className = "rc-card";
    wrap.append(safeCard(r.card));
    this.draggable(wrap, "repo", r.name);
    this.drop(wrap, dest, r.name);
    if (this.editable()) {
      const controls = node("div");
      controls.className = "rc-repo-controls";
      const check = node("input");
      check.type = "checkbox";
      check.checked = this.selection.has(r.name);
      check.setAttribute("aria-label", tr("selectRepo", r.name));
      check.onchange = () => {
        if (check.checked) this.selection.add(r.name);
        else this.selection.delete(r.name);
        for (const other of this.tree.querySelectorAll<HTMLInputElement>(
          "input[type=checkbox]",
        ))
          if (
            other.getAttribute("aria-label") ===
            check.getAttribute("aria-label")
          )
            other.checked = check.checked;
      };
      const move = button("move", () => {
        const d = this.chooseFolder();
        if (d !== undefined) this.moveRepo([r.name], d);
      });
      const add = button("addMembership", () => {
        const d = this.chooseFolder();
        if (d !== undefined && d !== null) this.moveRepo([r.name], d, true);
      });
      controls.append(check, move, add);
      if (dest !== null)
        controls.append(
          button("removeMembership", () =>
            this.change((l) => {
              const f = flatten(l.folders).find((x) => x.id === dest);
              if (f)
                f.repositories = f.repositories.filter(
                  (n) => n.toLowerCase() !== r.name.toLowerCase(),
                );
            }),
          ),
        );
      if (dest !== null)
        for (const [key, delta] of [
          ["up", -1],
          ["down", 1],
        ] as const)
          controls.append(
            button(key, () =>
              this.change((l) => {
                const a = flatten(l.folders).find(
                  (f) => f.id === dest,
                )?.repositories;
                if (!a) return;
                const i = a.findIndex(
                    (n) => n.toLowerCase() === r.name.toLowerCase(),
                  ),
                  j = i + delta;
                if (i >= 0 && j >= 0 && j < a.length)
                  [a[i], a[j]] = [a[j], a[i]];
              }),
            ),
          );
      wrap.prepend(controls);
    }
    return wrap;
  }
  renderTree() {
    if (!this.alive()) return;
    const layout = this.layout();
    this.tree.replaceChildren();
    this.root.dataset.grouped = String(!!layout);
    this.status.textContent = layout
      ? tr("progress", [String(this.items.length), String(this.pages)]) +
        (this.partial ? " · " + tr("partial") : "")
      : this.mode === "developer"
        ? tr("noConfig")
        : "";
    if (!layout) return;
    const result = group(layout, this.items),
      q = this.search.trim().toLowerCase();
    const matches = (r: Repo) =>
      !q ||
      r.name.toLowerCase().includes(q) ||
      (r.card.textContent ?? "").toLowerCase().includes(q);
    const matching = (f: Folder): boolean =>
      !q ||
      f.name.toLowerCase().includes(q) ||
      (result.folders.get(f.id) ?? []).some(matches) ||
      f.children.some(matching);
    const draw = (
      f: Folder,
      parent: string | null,
      all = false,
    ): HTMLElement | null => {
      if (!all && !matching(f)) return null;
      const d = node("details");
      d.className = "rc-folder";
      d.open = q ? true : (this.expanded.get(f.id) ?? this.items.length <= 200);
      d.ontoggle = () => {
        if (!q) this.expanded.set(f.id, d.open);
      };
      const head = node(
        "summary",
        f.name + " (" + (result.folders.get(f.id)?.length ?? 0) + ")",
      );
      this.draggable(head, "folder", f.id);
      this.drop(head, parent, undefined, f.id);
      this.drop(d, f.id);
      d.append(head);
      if (f.description) d.append(node("p", f.description));
      if (this.editable()) d.append(this.folderMenu(f, parent));
      const showAll = all || (!!q && f.name.toLowerCase().includes(q));
      // Defer constructing collapsed card contents until opened.
      const body = node("div");
      d.append(body);
      let built = false;
      const fill = () => {
        if (built) return;
        built = true;
        this.appendCards(
          body,
          (result.folders.get(f.id) ?? []).filter((r) => showAll || matches(r)),
          f.id,
        );
        for (const c of f.children) {
          const child = draw(c, f.id, showAll);
          if (child) body.append(child);
        }
      };
      if (d.open) fill();
      d.addEventListener("toggle", () => {
        if (d.open) fill();
      });
      return d;
    };
    for (const f of layout.folders) {
      const d = draw(f, null);
      if (d) this.tree.append(d);
    }
    const unc = node("details");
    unc.className = "rc-folder";
    unc.open = this.expanded.get("") ?? true;
    unc.ontoggle = () => this.expanded.set("", unc.open);
    unc.append(
      node(
        "summary",
        tr("uncategorized") + " (" + result.uncategorized.length + ")",
      ),
    );
    this.drop(unc, null);
    this.appendCards(unc, result.uncategorized.filter(matches), null);
    this.tree.append(unc);
    if (result.missing.length)
      this.tree.append(
        node("p", tr("unresolved", String(result.missing.length))),
      );
  }
  appendCards(container: HTMLElement, rows: Repo[], dest: string | null) {
    let offset = 0;
    const more = button("showMore", () => append());
    const append = () => {
      more.remove();
      const limit = Math.min(offset + 100, rows.length);
      for (; offset < limit; offset++)
        container.append(this.card(rows[offset], dest));
      if (offset < rows.length) container.append(more);
    };
    append();
  }
  configEditor() {
    this.editor.replaceChildren();
    const area = node("textarea");
    area.rows = 12;
    area.setAttribute("aria-label", tr("json"));
    area.value = JSON.stringify(
      this.projection(
        this.layout() ?? empty(),
        new Set(
          this.items.filter((r) => r.public).map((r) => r.name.toLowerCase()),
        ),
      ),
      null,
      2,
    );
    const note = node(
      "p",
      tr("privacyNotice") +
        " " +
        tr(
          "publishPath",
          this.target.organization
            ? "repository-folders.json"
            : ".github/repository-folders.json",
        ),
    );
    const feedback = node("p");
    feedback.setAttribute("role", "status");
    const validate = () => {
      try {
        const l = parseLayout(area.value);
        feedback.textContent = tr("valid");
        return l;
      } catch {
        feedback.textContent = tr("invalid");
        return null;
      }
    };
    const safe = () => {
      const l = validate();
      return l
        ? JSON.stringify(
            this.projection(
              l,
              new Set(
                this.items
                  .filter((r) => r.public)
                  .map((r) => r.name.toLowerCase()),
              ),
            ),
            null,
            2,
          )
        : null;
    };
    const pub = node("a", tr("publish"));
    pub.href =
      "https://github.com/" +
      this.target.owner +
      "/" +
      (this.target.organization ? ".github" : this.target.owner);
    pub.target = "_blank";
    pub.rel = "noopener noreferrer";
    this.editor.append(
      note,
      area,
      feedback,
      button("validate", () => {
        validate();
      }),
      button("preview", () => {
        const l = validate();
        if (l)
          feedback.textContent = flatten(l.folders)
            .map((f) => f.name + " (" + f.repositories.length + ")")
            .join(" / ");
      }),
      button("copy", () => {
        const s = safe();
        if (s !== null)
          void navigator.clipboard.writeText(s).then(
            () => {
              feedback.textContent = tr("copied");
            },
            () => {
              area.value = s;
              area.select();
            },
          );
      }),
      button("download", () => {
        const s = safe();
        if (s === null) return;
        const u = URL.createObjectURL(
          new Blob([s], { type: "application/json" }),
        );
        const a = node("a");
        a.href = u;
        a.download = "repository-folders.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
      }),
      pub,
      button("close", () => this.editor.replaceChildren()),
    );
    if (this.editable()) {
      this.editor.append(
        button("localExport", () => {
          if (!confirm(tr("localWarning"))) return;
          const layout = this.layout();
          if (!layout) return;
          const u = URL.createObjectURL(
            new Blob([JSON.stringify(layout, null, 2)], {
              type: "application/json",
            }),
          );
          const a = node("a");
          a.href = u;
          a.download = "repocanopy-local.json";
          a.click();
          setTimeout(() => URL.revokeObjectURL(u), 1000);
        }),
      );
      const file = node("input");
      file.type = "file";
      file.accept = ".json,application/json";
      file.onchange = () => {
        const f = file.files?.[0];
        if (f && f.size <= LIMIT.bytes)
          void f.text().then((s) => {
            if (this.alive()) {
              area.value = s;
              validate();
            }
          });
        else feedback.textContent = tr("invalid");
      };
      this.editor.append(
        file,
        button("import", () => {
          const l = validate();
          if (l && confirm(tr("confirmImport")))
            this.change((d) => {
              d.folders = l.folders;
            });
        }),
      );
    }
  }
}
document.querySelectorAll("[data-repocanopy]").forEach((e) => e.remove());
let active: Session | null = null,
  timer: number | undefined;
function reconcile() {
  const url = location.href,
    target = targetFromURL(url),
    identity = viewer(document);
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
  if (!target || active) return;
  const page = readPage(document, target, url);
  if (!page) return;
  active = new Session(target, page, url, identity);
  void active.load();
}
function schedule() {
  if (timer !== undefined) clearTimeout(timer);
  timer = window.setTimeout(reconcile, 100);
}
const observer = new MutationObserver((records) => {
  if (
    records.some(
      (r) =>
        !(r.target instanceof Element && r.target.closest("[data-repocanopy]")),
    )
  ) {
    if (
      active &&
      records.some(
        (r) =>
          active?.page.container.contains(r.target) && r.type === "childList",
      )
    ) {
      active.dispose();
      active = null;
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
window.addEventListener("pagehide", () => {
  active?.dispose();
  active = null;
});
schedule();

// A lightweight content-only lifecycle check; no background polling.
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
    (active && active.url !== location.href) ||
    (!active && targetFromURL(location.href))
  )
    schedule();
}, 1500);
