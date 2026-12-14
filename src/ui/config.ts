import { tr } from "../browser.ts";
import { parseLayout, type Layout, type Target } from "../protocol.ts";
import { button, node, octicon } from "./dom.ts";
import { confirmDialog, openModal } from "./dialog.ts";

export type ConfigController = {
  layout: () => Layout;
  editable: () => boolean;
  alive: () => boolean;
  projection: (layout: Layout) => Promise<Layout>;
  importLayout: (layout: Layout) => void;
  backup: (layout: Layout) => string;
  restore: (raw: string) => void;
  path: string;
  target: Target;
};

async function copyText(value: string) {
  await navigator.clipboard.writeText(value);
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
  body.append(
    node("p", "rc-publish-note", tr("advancedIntro")),
    node("p", "rc-publish-note", tr("sensitiveBackupNotice")),
    node(
      "p",
      "rc-publish-note",
      tr(
        "advancedPath",
        controller.target.organization
          ? `${controller.target.owner}/.github/${controller.path}`
          : `${controller.target.owner}/${controller.path}`,
      ),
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
  body.append(field, error);

  const footer = node("div", "rc-config-footer");
  const validateButton = button(tr("validate"), "btn btn-sm");
  const previewButton = button(tr("publicExportPreview"), "btn btn-sm");
  const copyButton = button(tr("publicExportCopy"), "btn btn-sm");
  const downloadButton = button(tr("publicExportDownload"), "btn btn-sm");
  downloadButton.prepend(octicon("download", 16));
  const backupButton = button(tr("privateBackupDownload"), "btn btn-sm");
  const restoreButton = button(tr("privateBackupRestore"), "btn btn-sm");
  restoreButton.disabled = !controller.editable();
  const importButton = button(tr("import"), "btn btn-sm");
  importButton.dataset.rcAction = "config-import";
  importButton.disabled = !controller.editable();
  const closeButton = button(tr("close"), "btn btn-sm");
  closeButton.dataset.rcAction = "dialog-close";
  footer.append(
    validateButton,
    previewButton,
    copyButton,
    downloadButton,
    backupButton,
    restoreButton,
    importButton,
    node("span", "rc-spacer"),
    closeButton,
  );

  let closed = false;
  const modal = openModal({
    title: tr("advancedSettings"),
    body,
    footer,
    className: "rc-dialog-wide",
    onClose: () => {
      closed = true;
      textarea.value = "";
    },
  });
  const alive = () => !closed && modal.dialog.isConnected && controller.alive();
  closeButton.addEventListener("click", () => modal.close());

  const read = (): Layout | null => {
    if (!alive()) return null;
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
    if (read()) error.textContent = tr("valid");
  });

  // No raw textarea or page inventory may reach a public export sink.
  let busy = false;
  const publicOutput = async (
    sink: (value: string) => void | Promise<void>,
  ) => {
    if (busy) return;
    const layout = read();
    if (!layout) return;
    busy = true;
    previewButton.disabled =
      copyButton.disabled =
      downloadButton.disabled =
        true;
    error.textContent = tr("checking");
    try {
      const projection = await controller.projection(layout);
      if (!alive()) return;
      await sink(JSON.stringify(projection, null, 2));
      if (alive()) error.textContent = tr("publicExportNotice");
    } catch {
      if (alive()) error.textContent = tr("publishBlocked");
    } finally {
      busy = false;
      previewButton.disabled =
        copyButton.disabled =
        downloadButton.disabled =
          false;
    }
  };
  previewButton.addEventListener(
    "click",
    () =>
      void publicOutput((value) => {
        const pre = node("pre", "rc-json", value);
        const close = button(tr("close"), "btn btn-sm");
        const preview = openModal({
          title: tr("publicExportPreview"),
          body: pre,
          footer: close,
          className: "rc-dialog-wide",
        });
        close.addEventListener("click", () => preview.close());
      }),
  );
  copyButton.addEventListener("click", () => void publicOutput(copyText));
  downloadButton.addEventListener(
    "click",
    () =>
      void publicOutput((value) => download(value, "repository-folders.json")),
  );
  backupButton.addEventListener("click", async () => {
    const layout = read();
    if (!layout) return;
    const confirmed = await confirmDialog({
      title: tr("privateBackupDownload"),
      message: tr("sensitiveBackupNotice"),
      danger: true,
    });
    if (!confirmed || !alive()) return;
    try {
      download(
        controller.backup(layout),
        "repocanopy-sensitive-local-backup.json",
      );
    } catch {
      error.textContent = tr("invalid");
    }
  });
  restoreButton.addEventListener("click", async () => {
    if (!alive() || !controller.editable()) return;
    const raw = textarea.value;
    if (
      !(await confirmDialog({
        title: tr("privateBackupRestore"),
        message: tr("confirmImportMessage"),
        confirmLabel: tr("import"),
      }))
    )
      return;
    if (!alive() || !controller.editable()) return;
    try {
      controller.restore(raw);
      textarea.value = JSON.stringify(controller.layout(), null, 2);
      error.textContent = tr("valid");
    } catch {
      error.textContent = tr("invalid");
    }
  });
  importButton.addEventListener("click", async () => {
    const layout = read();
    if (!layout) return;
    const confirmed = await confirmDialog({
      title: tr("confirmImport"),
      message: tr("confirmImportMessage"),
      confirmLabel: tr("import"),
    });
    if (!confirmed || !alive() || !controller.editable()) return;
    controller.importLayout(layout);
    textarea.value = JSON.stringify(layout, null, 2);
    error.textContent = tr("valid");
  });
}
