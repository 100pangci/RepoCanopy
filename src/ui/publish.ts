import { tr } from "../browser.ts";
import { flatten, type Folder, type Layout, type Target } from "../protocol.ts";
import { button, clear, node, octicon } from "./dom.ts";
import { openModal } from "./dialog.ts";

export type PublicationPreview = {
  draft: Layout;
  publicLayout: Layout;
  fullLayout: Layout;
  published: Layout | null;
  names: Set<string>;
  summary: [string, string, string, string];
  fingerprint: string;
  privateState?: unknown;
};

export type PublishController = {
  canPrivate: boolean;
  identity: string;
  target: Target;
  draft: () => Layout;
  prepare: () => Promise<PublicationPreview>;
  publish: (kind: "public" | "private", fingerprint: string) => void;
  alive: () => boolean;
  verify: (kind: "public" | "private") => Promise<string>;
  cancelPending: () => Promise<void>;
  saveDraft: () => void;
  advanced: () => void;
};

const statusKeys: Record<string, string> = {
  published: "published",
  pendingCommit: "pendingCommit",
  publishConflict: "publishConflict",
  noPending: "noPending",
  publishBlocked: "publishBlocked",
};

function folderLine(folder: Folder, depth: number): HTMLElement {
  const row = node("div", "rc-preview-folder");
  row.style.paddingLeft = `${depth * 20}px`;
  row.append(
    octicon("file-directory-fill", 16),
    node("span", "rc-preview-name", folder.name),
    node("span", "rc-count", String(folder.repositories.length)),
  );
  return row;
}

function folderRows(folders: readonly Folder[], depth = 0): HTMLElement[] {
  const rows: HTMLElement[] = [];
  for (const folder of folders) {
    rows.push(folderLine(folder, depth));
    rows.push(...folderRows(folder.children, depth + 1));
  }
  return rows;
}

function visibilityCount(layout: Layout, names: ReadonlySet<string>): number {
  let total = 0;
  for (const folder of flatten(layout.folders))
    for (const name of folder.repositories)
      if (names.has(name.toLowerCase())) total++;
  return total;
}

function previewPanel(
  title: string,
  description: string,
  layout: Layout,
  count: number,
): HTMLElement {
  const panel = node("section", "rc-publish-panel");
  const heading = node("h3", "rc-publish-heading");
  heading.append(octicon("file-directory", 16), node("span", "", title));
  panel.append(heading, node("p", "rc-publish-note", description));
  panel.append(
    node("p", "rc-publish-count", tr("previewRepositoryCount", String(count))),
  );
  const list = node("div", "rc-preview-tree");
  list.append(...folderRows(layout.folders));
  if (!layout.folders.length)
    list.append(node("p", "rc-empty", tr("noFolders")));
  panel.append(list);
  return panel;
}

function localFolders(layout: Layout): number {
  return flatten(layout.folders).filter(
    (folder) => !folder.repositories.length && !folder.children.length,
  ).length;
}

export function openPublishDialog(controller: PublishController) {
  const body = node("div", "rc-publish");
  const status = node("div", "rc-publish-status");
  const previews = node("div", "rc-publish-previews");
  const summary = node("dl", "rc-publish-summary");
  const notice = node("p", "rc-publish-notice");
  const advanced = node("div", "rc-publish-advanced");
  const targets = node("div", "rc-publish-targets");
  const previewHost = node("div");
  body.append(notice, summary, previewHost, targets, advanced, status);

  const footer = node("div", "rc-publish-footer");
  const advancedButton = button(tr("advancedSettings"), "btn btn-sm");
  advancedButton.prepend(octicon("gear", 16));
  const saveButton = button(tr("saveDraft"), "btn btn-sm");
  const cancelPending = button(tr("cancelPending"), "btn btn-sm");
  const closeButton = button(tr("close"), "btn btn-sm");
  closeButton.dataset.rcAction = "dialog-close";
  const publicButton = button(tr("publishPublic"), "btn btn-primary btn-sm");
  const privateButton = button(tr("publishPrivate"), "btn btn-danger btn-sm");
  footer.append(
    advancedButton,
    saveButton,
    cancelPending,
    node("span", "rc-spacer"),
    closeButton,
    publicButton,
    privateButton,
  );

  let closed = false;
  let fingerprint: string | null = null;
  let privateReady = false;
  const modal = openModal({
    title: tr("publishLayoutTitle"),
    body,
    footer,
    className: "rc-dialog-wide",
    onClose: () => {
      closed = true;
      fingerprint = null;
      clear(previewHost);
      clear(summary);
    },
  });
  const alive = () => !closed && modal.dialog.isConnected && controller.alive();
  closeButton.addEventListener("click", () => modal.close());
  advancedButton.addEventListener("click", () => {
    modal.close();
    controller.advanced();
  });
  saveButton.addEventListener("click", () => {
    if (!alive()) return;
    controller.saveDraft();
    notice.textContent = tr("draftSaved");
  });

  let busy = false;
  const setBusy = (value: boolean) => {
    busy = value;
    for (const element of [
      saveButton,
      cancelPending,
      publicButton,
      privateButton,
    ])
      element.disabled = value;
    publicButton.disabled = value || fingerprint === null;
    privateButton.disabled = value || fingerprint === null || !privateReady;
    status.setAttribute("aria-busy", String(value));
  };

  const refreshStatus = async () => {
    status.textContent = "";
    for (const kind of ["public", "private"] as const) {
      if (!alive()) return;
      if (kind === "private" && !controller.canPrivate) continue;
      const row = node("div", "rc-status-row");
      row.append(
        node(
          "span",
          "rc-status-label",
          tr(kind === "public" ? "publicTarget" : "privateTarget"),
        ),
      );
      const value = node("span", "rc-status-value", tr("checking"));
      row.append(value);
      status.append(row);
      try {
        const result = await controller.verify(kind);
        if (!alive()) return;
        value.textContent = tr(statusKeys[result] ?? result);
        value.dataset.state = result;
      } catch {
        value.textContent = tr("publishBlocked");
        value.dataset.state = "publishBlocked";
      }
    }
  };

  cancelPending.addEventListener("click", async () => {
    if (!alive()) return;
    setBusy(true);
    try {
      await controller.cancelPending();
      notice.textContent = tr("noPending");
      await refreshStatus();
    } finally {
      setBusy(false);
    }
  });

  publicButton.addEventListener("click", () => {
    if (busy || !alive() || fingerprint === null) return;
    notice.textContent = "";
    controller.publish("public", fingerprint);
  });
  privateButton.addEventListener("click", () => {
    if (busy || !alive() || fingerprint === null) return;
    notice.textContent = "";
    if (privateReady) controller.publish("private", fingerprint);
  });

  publicButton.hidden = false;
  privateButton.hidden = !controller.canPrivate;
  if (!controller.canPrivate) {
    advanced.classList.add("rc-publish-advanced-locked");
  }

  const targetLine = (title: string, value: string) => {
    const row = node("div", "rc-target-row");
    row.append(node("span", "rc-target-label", title), node("code", "", value));
    return row;
  };
  const target = controller.target;
  const owner = target.owner;
  targets.append(
    node("h3", "rc-publish-heading", tr("publishTargets")),
    targetLine(
      tr("publicTarget"),
      `${owner}/${target.organization ? ".github" : owner}`,
    ),
    targetLine(tr("privateTarget"), `${owner}/repocanopy-private`),
    node("p", "rc-publish-note", tr("privacyNotice")),
  );

  // Pure navigation; GitHub still owns repository creation and visibility.
  for (const [repo, visibility] of [
    [target.organization ? ".github" : owner, "public"],
    ["repocanopy-private", "private"],
  ]) {
    const link = node("a", "btn btn-sm", tr("createConfigRepo") + ": " + repo);
    link.href =
      "https://github.com/new?" +
      new URLSearchParams({ name: repo, visibility, owner });
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    targets.append(link);
  }

  const summaryItem = (label: string, value: string) => {
    const wrapper = node("div");
    wrapper.append(node("dt", "", label), node("dd", "", value));
    return wrapper;
  };

  void (async () => {
    setBusy(true);
    notice.textContent = tr("checking");
    try {
      const preview = await controller.prepare();
      if (!alive()) return;
      fingerprint = preview.fingerprint;
      privateReady = !!preview.privateState;
      const publicCount = visibilityCount(preview.publicLayout, preview.names);
      const privateCount = flatten(preview.fullLayout.folders).reduce(
        (sum, folder) => sum + folder.repositories.length,
        0,
      );
      summary.append(
        summaryItem(tr("summaryFoldersBefore"), preview.summary[0]),
        summaryItem(tr("summaryFoldersAfter"), preview.summary[1]),
        summaryItem(tr("summaryAdded"), preview.summary[2]),
        summaryItem(tr("summaryRemoved"), preview.summary[3]),
        summaryItem(
          tr("summaryEmptyFolders"),
          String(localFolders(preview.fullLayout)),
        ),
      );
      clear(previewHost);
      previews.append(
        previewPanel(
          tr("publicPreview"),
          tr("publicPreviewNote"),
          preview.publicLayout,
          publicCount,
        ),
      );
      if (controller.canPrivate)
        previews.append(
          previewPanel(
            tr("privatePreview"),
            tr("privatePreviewNote"),
            preview.fullLayout,
            privateCount,
          ),
        );
      previews.classList.toggle(
        "rc-publish-previews-single",
        !controller.canPrivate,
      );
      previewHost.append(previews);
      if (!preview.publicLayout.folders.length)
        previewHost.append(
          node("p", "rc-publish-warning", tr("publicPreviewEmpty")),
        );
      const changedPublic =
        JSON.stringify(preview.published) !==
        JSON.stringify(preview.publicLayout);
      if (preview.published && changedPublic)
        previewHost.append(
          node("p", "rc-publish-warning", tr("publicChangeWarning")),
        );
      notice.textContent = "";
      await refreshStatus();
    } catch {
      notice.textContent = tr("publishBlocked");
    } finally {
      setBusy(false);
    }
  })();
}
