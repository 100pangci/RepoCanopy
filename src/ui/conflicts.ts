import { tr } from "../browser.ts";
import type { MergeChoice, MergeConflict } from "../private-layout.ts";
import { button, node, octicon } from "./dom.ts";
import { openModal } from "./dialog.ts";

export type ConflictController = {
  conflicts: MergeConflict[];
  choice: (key: string) => MergeChoice | undefined;
  resolve: (key: string, choice: MergeChoice) => void;
  reset: () => void;
  draft?: boolean;
  alive?: () => boolean;
  result?: () => string;
};

function kindLabel(kind: MergeConflict["kind"]): string {
  switch (kind) {
    case "folder-name":
      return tr("conflictName");
    case "folder-description":
      return tr("conflictDescription");
    case "folder-parent":
      return tr("conflictParent");
    case "folder-deleted":
      return tr("conflictDeleted");
    case "visibility":
      return tr("folderVisibility");
    case "order":
      return tr("conflictOrder");
    case "membership":
      return tr("conflictMembership");
  }
}

export function openConflictDialog(controller: ConflictController) {
  const alive = controller.alive ?? (() => true);
  const body = node("div", "rc-conflicts");
  const publicLabel = controller.draft ? tr("useRemote") : tr("usePublic");
  const privateLabel = controller.draft ? tr("useLocal") : tr("usePrivate");
  const result = node("pre", "rc-json");
  const refresh = () => {
    if (controller.result && alive()) result.textContent = controller.result();
  };
  body.append(node("p", "rc-publish-note", tr("conflictIntro")));
  if (controller.conflicts.length) {
    const all = node("div", "rc-conflict-actions");
    const publicAll = button(
      controller.draft ? publicLabel : tr("usePublicAll"),
      "btn btn-sm",
    );
    const privateAll = button(
      controller.draft ? privateLabel : tr("usePrivateAll"),
      "btn btn-sm",
    );
    all.append(publicAll, privateAll);
    body.append(all);
    publicAll.addEventListener("click", () => {
      if (!alive()) return;
      for (const conflict of controller.conflicts)
        controller.resolve(conflict.key, "public");
      for (const input of body.querySelectorAll<HTMLInputElement>(
        'input[value="public"]',
      ))
        input.checked = true;
      refresh();
    });
    privateAll.addEventListener("click", () => {
      if (!alive()) return;
      for (const conflict of controller.conflicts)
        controller.resolve(conflict.key, "private");
      for (const input of body.querySelectorAll<HTMLInputElement>(
        'input[value="private"]',
      ))
        input.checked = true;
      refresh();
    });
  }

  for (const conflict of controller.conflicts) {
    const row = node("section", "rc-conflict");
    const heading = node("h3", "rc-conflict-heading");
    heading.append(
      octicon(
        conflict.kind === "folder-deleted" ? "alert" : "arrow-switch",
        16,
      ),
      node("span", "", kindLabel(conflict.kind)),
      node(
        "span",
        "rc-conflict-subject",
        conflict.repository ?? conflict.folderName ?? conflict.folderId ?? "",
      ),
    );
    row.append(heading);
    const grid = node("dl", "rc-conflict-grid");
    for (const [label, value] of [
      [tr("conflictBase"), conflict.base],
      [
        controller.draft ? publicLabel : tr("conflictPublicValue"),
        conflict.public,
      ],
      [
        controller.draft ? privateLabel : tr("conflictPrivateValue"),
        conflict.private,
      ],
    ] as const) {
      const wrapper = node("div");
      wrapper.append(node("dt", "", label), node("dd", "", value));
      grid.append(wrapper);
    }
    row.append(grid);
    const choices = node("div", "rc-conflict-choices");
    const current = controller.choice(conflict.key);
    for (const choice of ["public", "private"] as const) {
      const label = node("label", "rc-radio");
      const input = node("input");
      input.type = "radio";
      input.name = "conflict-" + conflict.key;
      input.value = choice;
      input.checked = current === choice;
      input.addEventListener("change", () => {
        if (!alive()) return;
        controller.resolve(conflict.key, choice);
        refresh();
        row.dataset.resolved = "true";
      });
      label.append(
        input,
        node("span", "", choice === "public" ? publicLabel : privateLabel),
      );
      choices.append(label);
    }
    row.append(choices);
    body.append(row);
  }
  if (!controller.conflicts.length)
    body.append(node("p", "rc-empty", tr("noConflicts")));

  if (controller.result) {
    refresh();
    body.append(result);
  }
  const footer = node("div");
  const reset = button(tr("resetConflicts"), "btn btn-sm");
  const close = button(tr("close"), "btn btn-primary btn-sm");
  footer.append(reset, node("span", "rc-spacer"), close);
  footer.classList.add("rc-conflict-footer");
  const modal = openModal({
    title: tr(controller.draft ? "draftConflict" : "reviewConflicts"),
    body,
    footer,
    className: "rc-dialog-wide",
  });
  close.addEventListener("click", () => modal.close());
  reset.addEventListener("click", () => {
    if (alive()) controller.reset();
    modal.close();
  });
}
