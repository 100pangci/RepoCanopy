import { tr } from "../browser.ts";
import {
  flatten,
  group,
  type Folder,
  type Layout,
  type Visibility,
} from "../protocol.ts";
import { button, clear, iconButton, node, octicon } from "./dom.ts";
import { createMenu, menuSummary } from "./menu.ts";

export type DisplayRepo = {
  name: string;
  node: HTMLElement;
  public: boolean;
  live: boolean;
};

export interface TreeController {
  treeLayout(): Layout;
  treeEditing(): boolean;
  treeSearch(): string;
  treeMutation(): void;
  treeExpanded: Map<string, boolean>;
  treeSelection: Set<string>;
  treeRows(): Map<string, DisplayRepo>;
  treeVisibility(folder: Folder): Visibility;
  treeCreate(parent: string | null): void;
  treeRename(folder: Folder): void;
  treeDescribe(folder: Folder): void;
  treeDelete(folder: Folder): void;
  treeNewSubfolder(folder: Folder): void;
  treeMoveFolder(id: string, dest: string | null, before?: string): void;
  treeMoveFolderDialog(folder: Folder): void;
  treeMoveRepos(
    names: string[],
    dest: string | null,
    add?: boolean,
    before?: string,
  ): void;
  treeMoveReposDialog(names: string[]): void;
  treeAddReposDialog(names: string[]): void;
  treeRemoveMembership(folder: Folder, name: string): void;
  treeReorderFolder(id: string, parent: string | null, delta: number): void;
  treeReorderRepo(folderId: string, name: string, delta: number): void;
  treeSetVisibility(folder: Folder, value: Visibility): void;
  treeToggleSelect(name: string, selected: boolean): void;
  treeClearSelection(): void;
}

type DragPayload =
  | { kind: "repo"; names: string[] }
  | { kind: "folder"; id: string };

const PAYLOAD = "application/x-repocanopy";
let activeDrag: DragPayload | null = null;

function parsePayload(raw: string | undefined): DragPayload | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.kind === "repo" && Array.isArray(value.names))
      return {
        kind: "repo",
        names: value.names.filter((n: unknown) => typeof n === "string"),
      };
    if (value?.kind === "folder" && typeof value.id === "string")
      return { kind: "folder", id: value.id };
  } catch {
    return null;
  }
  return null;
}

function readPayload(event: DragEvent): DragPayload | null {
  return parsePayload(event.dataTransfer?.getData(PAYLOAD)) ?? activeDrag;
}

function setDrop(
  element: HTMLElement,
  zone: "before" | "inside" | "after" | null,
) {
  element.classList.remove("rc-drop-before", "rc-drop-inside", "rc-drop-after");
  if (zone) element.classList.add("rc-drop-" + zone);
}

function clearDrops(root: HTMLElement) {
  for (const element of root.querySelectorAll<HTMLElement>(
    ".rc-drop-before, .rc-drop-inside, .rc-drop-after",
  ))
    element.classList.remove(
      "rc-drop-before",
      "rc-drop-inside",
      "rc-drop-after",
    );
}

function zoneFor(event: DragEvent, element: HTMLElement, allowInside: boolean) {
  const rect = element.getBoundingClientRect();
  const offset = event.clientY - rect.top;
  if (allowInside && offset > 8 && offset < rect.height - 8)
    return "inside" as const;
  return offset < rect.height / 2 ? ("before" as const) : ("after" as const);
}

type ToggleAnchor = { height: number; scrollY: number; bottom: number };

function rememberToggleAnchor(details: HTMLDetailsElement): ToggleAnchor {
  return {
    height: details.offsetHeight,
    scrollY: window.scrollY,
    bottom: details.getBoundingClientRect().bottom,
  };
}

// Collapsing or expanding a folder that is entirely above the viewport
// shortens/lengthens the page above the reader's position. Browsers do not
// always apply scroll anchoring here, which makes the visible rows jump.
// Compensate explicitly, but only when nothing visible changed and the
// browser has not already adjusted the scroll position itself.
function anchorOffscreenToggle(
  details: HTMLDetailsElement,
  before: ToggleAnchor | null,
) {
  if (!before || window.scrollY !== before.scrollY) return;
  if (before.bottom > 0) return;
  const delta = details.offsetHeight - before.height;
  if (delta !== 0) window.scrollBy(0, delta);
}

function visibilityLabel(value: Visibility): string {
  return tr(
    value === "auto"
      ? "visibility_auto"
      : value === "public"
        ? "visibility_public"
        : "visibility_private",
  );
}

export function renderTree(controller: TreeController): HTMLElement {
  const tree = node("div", "rc-tree");
  const layout = controller.treeLayout();
  const editing = controller.treeEditing();
  const rows = [...controller.treeRows().values()];
  const result = group(layout, rows);
  const query = controller.treeSearch().trim().toLowerCase();
  const rowMatches = (row: DisplayRepo) =>
    !query ||
    row.name.toLowerCase().includes(query) ||
    (row.node.textContent ?? "").toLowerCase().includes(query);
  const folderMatches = (folder: Folder): boolean =>
    !query ||
    folder.name.toLowerCase().includes(query) ||
    (folder.description ?? "").toLowerCase().includes(query) ||
    (result.folders.get(folder.id) ?? []).some(rowMatches) ||
    folder.children.some(folderMatches);
  const countOf = (folder: Folder): number =>
    (result.folders.get(folder.id) ?? []).length +
    folder.children.reduce((sum, child) => sum + countOf(child), 0);
  const defaultOpen = rows.length <= 200;

  const attachDrop = (
    target: HTMLElement,
    options: {
      folder: string | null;
      folderBefore?: string;
      folderAfter?: string;
      folderInside?: string;
      repoDest?: string | null;
      repoInsideDest?: string | null;
      allowInside: boolean;
      signal: AbortSignal;
      repoBefore?: (zone: "before" | "after") => string | undefined;
    },
  ) => {
    target.addEventListener(
      "dragover",
      (event) => {
        if (!activeDrag || !editing) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const zone = zoneFor(event, target, options.allowInside);
        setDrop(target, zone);
      },
      { signal: options.signal },
    );
    target.addEventListener(
      "dragleave",
      (event) => {
        if (target.contains(event.relatedTarget as Node | null)) return;
        setDrop(target, null);
      },
      { signal: options.signal },
    );
    target.addEventListener(
      "drop",
      (event) => {
        const payload = readPayload(event);
        if (!payload || !editing) return;
        event.preventDefault();
        event.stopPropagation();
        const zone = zoneFor(event, target, options.allowInside);
        setDrop(target, null);
        clearDrops(tree);
        activeDrag = null;
        if (payload.kind === "folder") {
          const dest =
            zone === "inside"
              ? (options.folderInside ?? options.folder)
              : options.folder;
          const before =
            zone === "inside"
              ? undefined
              : zone === "before"
                ? options.folderBefore
                : options.folderAfter;
          if (dest !== undefined)
            controller.treeMoveFolder(payload.id, dest ?? null, before);
        } else {
          const dest =
            zone === "inside" && options.repoInsideDest !== undefined
              ? options.repoInsideDest
              : options.repoDest !== undefined
                ? options.repoDest
                : options.folder;
          controller.treeMoveRepos(
            payload.names,
            dest ?? null,
            event.ctrlKey || event.metaKey,
            zone === "inside" ? undefined : options.repoBefore?.(zone),
          );
        }
      },
      { signal: options.signal },
    );
  };

  const makeRepoNode = (row: DisplayRepo, folder: Folder | null) => {
    const element = row.node;
    element.classList.add("rc-repo-item");
    element.dataset.rcRepo = row.name;
    const previous = (element as HTMLElement & { rcAbort?: AbortController })
      .rcAbort;
    previous?.abort();
    if (editing) {
      const abort = new AbortController();
      (element as HTMLElement & { rcAbort?: AbortController }).rcAbort = abort;
      element.draggable = true;
      if (!element.querySelector(":scope > .rc-repo-gutter")) {
        const gutter = node("div", "rc-repo-gutter");
        const checkbox = node("input");
        checkbox.type = "checkbox";
        checkbox.dataset.rcSelect = row.name;
        checkbox.checked = controller.treeSelection.has(row.name);
        checkbox.setAttribute("aria-label", tr("selectRepo", row.name));
        checkbox.addEventListener("change", () => {
          controller.treeToggleSelect(row.name, checkbox.checked);
        });
        const grip = node("span", "rc-grip");
        grip.append(octicon("grabber", 16));
        grip.setAttribute("aria-hidden", "true");
        const summary = menuSummary({
          icon: "kebab-horizontal",
          ariaLabel: tr("repoActions", row.name),
          className: "btn-o rc-icon-btn",
        });
        const menu = createMenu(
          summary,
          [
            {
              type: "item",
              label: tr("move"),
              id: "move-repo",
              icon: "arrow-switch",
              action: () => controller.treeMoveReposDialog([row.name]),
            },
            {
              type: "item",
              label: tr("addMembership"),
              id: "add-membership",
              icon: "plus",
              action: () => controller.treeAddReposDialog([row.name]),
            },
            ...(folder
              ? [
                  {
                    type: "item" as const,
                    label: tr("removeMembership"),
                    id: "remove-membership",
                    icon: "x" as const,
                    action: () =>
                      controller.treeRemoveMembership(folder, row.name),
                  },
                ]
              : []),
            { type: "separator" },
            ...(folder
              ? [
                  {
                    type: "item" as const,
                    label: tr("up"),
                    id: "repo-up",
                    icon: "arrow-up" as const,
                    action: () =>
                      controller.treeReorderRepo(folder.id, row.name, -1),
                  },
                  {
                    type: "item" as const,
                    label: tr("down"),
                    id: "repo-down",
                    icon: "arrow-down" as const,
                    action: () =>
                      controller.treeReorderRepo(folder.id, row.name, 1),
                  },
                ]
              : []),
          ],
          { popClassName: "rc-menu-pop-start" },
        );
        gutter.append(checkbox, grip, menu);
        element.prepend(gutter);
      }
      element.addEventListener(
        "dragstart",
        (event) => {
          event.stopPropagation();
          const selected = controller.treeSelection.has(row.name)
            ? [...controller.treeSelection]
            : [row.name];
          const payload: DragPayload = { kind: "repo", names: selected };
          activeDrag = payload;
          event.dataTransfer?.setData(PAYLOAD, JSON.stringify(payload));
          event.dataTransfer?.setData("text/plain", row.name);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          element.classList.add("rc-dragging");
          clearDrops(tree);
        },
        { signal: abort.signal },
      );
      element.addEventListener(
        "dragend",
        (event) => {
          event.stopPropagation();
          activeDrag = null;
          element.classList.remove("rc-dragging");
          clearDrops(tree);
        },
        { signal: abort.signal },
      );
      attachDrop(element, {
        folder: folder ? folder.id : null,
        repoDest: folder ? folder.id : null,
        allowInside: false,
        signal: abort.signal,
        repoBefore: (zone) => {
          if (zone === "before") return row.name;
          let next = element.nextElementSibling;
          while (next && !next.classList.contains("rc-repo-item"))
            next = next.nextElementSibling;
          return (next as HTMLElement | null)?.dataset.rcRepo ?? undefined;
        },
      });
    } else {
      const abort = (element as HTMLElement & { rcAbort?: AbortController })
        .rcAbort;
      abort?.abort();
      (element as HTMLElement & { rcAbort?: AbortController }).rcAbort =
        undefined;
      element.querySelector(":scope > .rc-repo-gutter")?.remove();
      element.classList.remove("rc-dragging");
      if (element.hasAttribute("draggable"))
        element.removeAttribute("draggable");
    }
    return element;
  };

  const draw = (
    folder: Folder,
    parent: string | null,
    forcedOpen = false,
    inheritedShow = false,
  ): HTMLElement | null => {
    const nameMatch =
      !query ||
      folder.name.toLowerCase().includes(query) ||
      (folder.description ?? "").toLowerCase().includes(query);
    const showAll = inheritedShow || nameMatch;
    if (query && !showAll && !folderMatches(folder)) return null;
    const siblings = parent
      ? (flatten(layout.folders).find((item) => item.id === parent)?.children ??
        [])
      : layout.folders;
    const position = siblings.findIndex((item) => item.id === folder.id);
    const folderAfter = position >= 0 ? siblings[position + 1]?.id : undefined;
    const dropAbort = new AbortController();
    const details = node("details", "rc-folder");
    const open = query
      ? true
      : forcedOpen || (controller.treeExpanded.get(folder.id) ?? defaultOpen);
    details.open = open;
    details.dataset.rcFolder = folder.id;
    const count = countOf(folder);
    const summary = node("summary", "rc-folder-head");
    summary.append(octicon("chevron-right", 16, "octicon rc-chevron"));
    if (editing) {
      const grip = node("span", "rc-folder-grip");
      grip.append(octicon("grabber", 16));
      grip.setAttribute("aria-hidden", "true");
      summary.append(grip);
      details.draggable = true;
      details.addEventListener(
        "dragstart",
        (event) => {
          event.stopPropagation();
          const payload: DragPayload = { kind: "folder", id: folder.id };
          activeDrag = payload;
          event.dataTransfer?.setData(PAYLOAD, JSON.stringify(payload));
          event.dataTransfer?.setData("text/plain", folder.name);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          details.classList.add("rc-dragging");
          clearDrops(tree);
        },
        { signal: dropAbort.signal },
      );
      details.addEventListener(
        "dragend",
        () => {
          activeDrag = null;
          details.classList.remove("rc-dragging");
          clearDrops(tree);
        },
        { signal: dropAbort.signal },
      );
    }
    summary.append(
      octicon("file-directory-fill", 16, "octicon rc-folder-icon"),
      node("span", "rc-folder-name", folder.name),
      node("span", "rc-count", String(count)),
    );
    details.append(summary);

    if (folder.description) {
      details.append(node("p", "rc-folder-desc", folder.description));
    }

    if (editing) {
      const actions = node("div", "rc-folder-actions");
      const icon = node("summary", "btn-o rc-icon-btn");
      icon.setAttribute("aria-label", tr("folderActions", folder.name));
      icon.setAttribute("aria-haspopup", "menu");
      icon.append(octicon("kebab-horizontal", 16));
      const visibility = controller.treeVisibility(folder);
      actions.append(
        createMenu(icon, [
          {
            type: "item",
            label: tr("rename"),
            id: "rename-folder",
            icon: "pencil",
            action: () => controller.treeRename(folder),
          },
          {
            type: "item",
            label: tr("description"),
            id: "describe-folder",
            icon: "paintbrush",
            action: () => controller.treeDescribe(folder),
          },
          {
            type: "item",
            label: tr("newFolder"),
            id: "new-subfolder",
            icon: "plus",
            action: () => controller.treeNewSubfolder(folder),
          },
          { type: "separator" },
          { type: "label", label: tr("folderVisibility") },
          ...(["auto", "public", "private"] as const).map((value) => ({
            type: "item" as const,
            label: visibilityLabel(value),
            id: "visibility-" + value,
            icon: "eye" as const,
            checked: visibility === value,
            action: () => controller.treeSetVisibility(folder, value),
          })),
          { type: "separator" },
          {
            type: "item",
            label: tr("move"),
            id: "move-folder",
            icon: "arrow-switch",
            action: () => controller.treeMoveFolderDialog(folder),
          },
          {
            type: "item",
            label: tr("up"),
            id: "folder-up",
            icon: "arrow-up",
            action: () => controller.treeReorderFolder(folder.id, parent, -1),
          },
          {
            type: "item",
            label: tr("down"),
            id: "folder-down",
            icon: "arrow-down",
            action: () => controller.treeReorderFolder(folder.id, parent, 1),
          },
          { type: "separator" },
          {
            type: "item",
            label: tr("delete"),
            id: "delete-folder",
            icon: "trash",
            danger: true,
            action: () => controller.treeDelete(folder),
          },
        ]),
      );
      details.append(actions);

      attachDrop(summary, {
        folder: parent,
        folderBefore: folder.id,
        folderAfter,
        folderInside: folder.id,
        repoDest: parent,
        repoInsideDest: folder.id,
        allowInside: true,
        signal: dropAbort.signal,
      });
      details.addEventListener(
        "dragover",
        (event) => {
          if (!activeDrag) return;
          event.preventDefault();
          event.stopPropagation();
          setDrop(summary, "inside");
        },
        { signal: dropAbort.signal },
      );
      details.addEventListener(
        "drop",
        (event) => {
          const payload = readPayload(event);
          if (!payload || !editing) return;
          event.preventDefault();
          event.stopPropagation();
          clearDrops(tree);
          activeDrag = null;
          if (payload.kind === "folder")
            controller.treeMoveFolder(payload.id, folder.id);
          else
            controller.treeMoveRepos(
              payload.names,
              folder.id,
              event.ctrlKey || event.metaKey,
            );
        },
        { signal: dropAbort.signal },
      );
    }

    const body = node("ul", "rc-folder-body");
    details.append(body);
    let built = false;
    const build = () => {
      if (built) return;
      built = true;
      // Building re-parents live GitHub rows; tell the session this is ours so
      // the page observer does not mistake the removals for an external list
      // update and tear the whole tree down.
      controller.treeMutation();
      for (const child of folder.children) {
        const element = draw(child, folder.id, false, showAll);
        if (element) {
          const item = node("li", "rc-folder-item");
          item.append(element);
          body.append(item);
        }
      }
      for (const row of result.folders.get(folder.id) ?? []) {
        if (query && !showAll && !rowMatches(row)) continue;
        body.append(makeRepoNode(row, folder));
      }
      if (!body.childElementCount) {
        body.append(node("li", "rc-empty", tr("emptyFolder")));
      }
    };
    if (open) build();
    let anchor: ToggleAnchor | null = null;
    summary.addEventListener("click", () => {
      anchor = rememberToggleAnchor(details);
    });
    details.addEventListener("toggle", () => {
      if (!query) controller.treeExpanded.set(folder.id, details.open);
      if (details.open) build();
      anchorOffscreenToggle(details, anchor);
      anchor = null;
    });
    return details;
  };

  for (const folder of layout.folders) {
    const element = draw(folder, null);
    if (element) tree.append(element);
  }

  const uncategorized = result.uncategorized.filter(rowMatches);
  if (uncategorized.length || editing) {
    const details = node("details", "rc-folder rc-uncategorized");
    details.open = query
      ? true
      : (controller.treeExpanded.get("") ??
        (editing ? true : rows.length <= 200));
    const summary = node("summary", "rc-folder-head");
    summary.append(
      octicon("chevron-right", 16, "octicon rc-chevron"),
      octicon("file-directory-fill", 16, "octicon rc-folder-icon"),
      node("span", "rc-folder-name", tr("uncategorizedShort")),
      node("span", "rc-count", String(uncategorized.length)),
    );
    details.append(summary);
    const body = node("ul", "rc-folder-body");
    let built = false;
    const build = () => {
      if (built) return;
      built = true;
      controller.treeMutation();
      for (const row of uncategorized) body.append(makeRepoNode(row, null));
      if (!body.childElementCount)
        body.append(node("li", "rc-empty", tr("emptyFolder")));
    };
    if (details.open) build();
    let anchor: ToggleAnchor | null = null;
    summary.addEventListener("click", () => {
      anchor = rememberToggleAnchor(details);
    });
    details.addEventListener("toggle", () => {
      if (!query) controller.treeExpanded.set("", details.open);
      if (details.open) build();
      anchorOffscreenToggle(details, anchor);
      anchor = null;
    });
    if (editing) {
      const dropAbort = new AbortController();
      attachDrop(summary, {
        folder: null,
        repoDest: null,
        repoInsideDest: null,
        allowInside: true,
        signal: dropAbort.signal,
      });
      details.addEventListener(
        "dragover",
        (event) => {
          if (!activeDrag) return;
          event.preventDefault();
          event.stopPropagation();
          setDrop(summary, "inside");
        },
        { signal: dropAbort.signal },
      );
      details.addEventListener(
        "drop",
        (event) => {
          const payload = readPayload(event);
          if (!payload || !editing) return;
          event.preventDefault();
          event.stopPropagation();
          clearDrops(tree);
          activeDrag = null;
          if (payload.kind === "folder")
            controller.treeMoveFolder(payload.id, null);
          else
            controller.treeMoveRepos(
              payload.names,
              null,
              event.ctrlKey || event.metaKey,
            );
        },
        { signal: dropAbort.signal },
      );
    }
    details.append(body);
    tree.append(details);
  }

  if (result.missing.length && !query) {
    tree.append(
      node("p", "rc-empty", tr("unresolved", String(result.missing.length))),
    );
  }
  if (!tree.childElementCount) {
    tree.append(node("p", "rc-empty", tr("noMatches")));
  }
  return tree;
}

export function selectionBar(controller: TreeController): HTMLElement {
  const bar = node("div", "rc-batch");
  if (!controller.treeSelection.size) {
    bar.hidden = true;
    return bar;
  }
  bar.append(
    node(
      "span",
      "",
      tr("selectedCount", String(controller.treeSelection.size)),
    ),
    button(tr("moveSelected"), "btn btn-sm"),
    button(tr("clear"), "btn btn-sm"),
  );
  const [move, clearButton] = bar.querySelectorAll("button");
  move.dataset.rcAction = "move-selected";
  clearButton.dataset.rcAction = "clear-selection";
  move.addEventListener("click", () =>
    controller.treeMoveReposDialog([...controller.treeSelection]),
  );
  clearButton.addEventListener("click", () => controller.treeClearSelection());
  return bar;
}
