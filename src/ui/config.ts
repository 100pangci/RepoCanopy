import { tr } from "../browser.ts";
import { parseLayout, type Layout, type Target } from "../protocol.ts";
import { button, node, octicon } from "./dom.ts";
import { confirmDialog, openModal } from "./dialog.ts";

export type ConfigController = {
  layout: () => Layout;
  editable: () => boolean;
  projection: (layout: Layout) => Layout;
  importLayout: (layout: Layout) => void;
  localLayout: () => Layout | null;
  path: string;
  target: Target;
};

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function download(value: string, filename: string) {
  const blob = new Blob([value], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = node("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function openConfigDialog(controller: ConfigController) {
  const body = node("div", "rc-config");
  const note = node("p", "rc-publish-note", tr("advancedIntro"));
  const targetLine = node(
    "p",
    "rc-publish-note",
    tr(
      "advancedPath",
      controller.target.organization
        ? `${controller.target.owner}/.github/${controller.path}`
        : `${controller.target.owner}/${controller.path}`,
    ),
  );
  const field = node("label", "rc-field");
  const textarea = node("textarea", "form-control rc-json");
  textarea.rows = 18;
  textarea.spellcheck = false;
  textarea.value = JSON.stringify(controller.layout(), null, 2);
  textarea.setAttribute("aria-label", tr("json"));
  textarea.readOnly = !controller.editable();
  const error = node("div", "rc-dialog-error");
  error.setAttribute("role", "alert");
  field.append(textarea);
  body.append(note, targetLine, field, error);

  const footer = node("div", "rc-config-footer");
  const validateButton = button(tr("validate"), "btn btn-sm");
  const copyButton = button(tr("copyJson"), "btn btn-sm");
  const downloadButton = button(tr("downloadJson"), "btn btn-sm");
  downloadButton.prepend(octicon("download", 16));
  const importButton = button(tr("import"), "btn btn-sm");
  importButton.dataset.rcAction = "config-import";
  importButton.disabled = !controller.editable();
  const localExport = button(tr("publicExportCopy"), "btn btn-sm");
  const closeButton = button(tr("close"), "btn btn-sm");
  closeButton.dataset.rcAction = "dialog-close";
  footer.append(
    validateButton,
    copyButton,
    downloadButton,
    importButton,
    localExport,
    node("span", "rc-spacer"),
    closeButton,
  );

  const modal = openModal({
    title: tr("advancedSettings"),
    body,
    footer,
    className: "rc-dialog-wide",
  });
  closeButton.addEventListener("click", () => modal.close());

  const read = (): Layout | null => {
    try {
      const layout = parseLayout(textarea.value);
      error.textContent = "";
      return layout;
    } catch {
      error.textContent = tr("invalid");
      return null;
    }
  };

  validateButton.addEventListener("click", () => {
    const layout = read();
    if (layout) error.textContent = tr("valid");
  });

  copyButton.addEventListener("click", async () => {
    if (!(await copyText(textarea.value))) {
      textarea.select();
      document.execCommand("copy");
    }
    error.textContent = tr("copied");
  });

  downloadButton.addEventListener("click", () => {
    download(textarea.value, "repository-folders.json");
    error.textContent = tr("copied");
  });

  localExport.addEventListener("click", async () => {
    const layout = controller.localLayout();
    if (!layout) return;
    const value = JSON.stringify(controller.projection(layout), null, 2);
    if (!(await copyText(value))) {
      textarea.value = value;
      textarea.select();
      document.execCommand("copy");
      textarea.value = JSON.stringify(controller.layout(), null, 2);
    }
    error.textContent = tr("publicExportNotice");
  });

  importButton.addEventListener("click", async () => {
    const layout = read();
    if (!layout) return;
    const confirmed = await confirmDialog({
      title: tr("confirmImport"),
      message: tr("confirmImportMessage"),
      confirmLabel: tr("import"),
    });
    if (!confirmed) return;
    controller.importLayout(layout);
    textarea.value = JSON.stringify(layout, null, 2);
    error.textContent = tr("valid");
  });
}
