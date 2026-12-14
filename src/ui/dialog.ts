import { tr } from "../browser.ts";
import { button, node, octicon } from "./dom.ts";
import type { Folder } from "../protocol.ts";

export type Modal = {
  dialog: HTMLDialogElement;
  box: HTMLElement;
  body: HTMLElement;
  footer: HTMLElement;
  close: () => void;
};

const mounted = new Map<HTMLDialogElement, () => void>();
let sequence = 0;
export function closeAllModals() {
  for (const close of [...mounted.values()]) close();
}

export function openModal(options: {
  title: string;
  body: HTMLElement;
  footer: HTMLElement;
  className?: string;
  onClose?: () => void;
}): Modal {
  const dialog = node("dialog", "rc-dialog " + (options.className ?? ""));
  const box = node("div", "rc-dialog-box");
  const header = node("div", "rc-dialog-header", options.title);
  header.id = "rc-dialog-title-" + ++sequence;
  dialog.setAttribute("aria-labelledby", header.id);
  const body = node("div", "rc-dialog-body");
  body.append(options.body);
  const footer = node("div", "rc-dialog-footer");
  footer.append(options.footer);
  box.append(header, body, footer);
  dialog.append(box);
  const close = () => {
    if (dialog.open) dialog.close();
    finish();
  };
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    mounted.delete(dialog);
    options.onClose?.();
    dialog.remove();
  };
  dialog.addEventListener("close", finish);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  // Keep focus inside the dialog and avoid leaking keystrokes to GitHub.
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });
  mounted.set(dialog, close);
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, box, body, footer, close };
}

export function confirmDialog(options: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const cancel = button(options.cancelLabel ?? tr("cancel"), "btn");
    const confirm = button(
      options.confirmLabel ?? tr("confirm"),
      "btn" + (options.danger ? " btn-danger" : " btn-primary"),
    );
    const modal = openModal({
      title: options.title,
      body: node("p", "", options.message),
      footer: node("div"),
      onClose: () => resolve(result),
    });
    cancel.addEventListener("click", () => modal.close());
    confirm.addEventListener("click", () => {
      result = true;
      modal.close();
    });
    modal.footer.append(cancel, confirm);
    confirm.focus();
  });
}

export function promptDialog(options: {
  title: string;
  message?: string;
  label: string;
  value?: string;
  placeholder?: string;
  confirmLabel?: string;
  multiline?: boolean;
  validate?: (value: string) => string | null;
}): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const field = node("label", "rc-field");
    const caption = node("span", "", options.label);
    const input = options.multiline
      ? node("textarea", "form-control")
      : node("input", "form-control");
    if (input instanceof HTMLTextAreaElement) {
      input.rows = 4;
      input.value = options.value ?? "";
    } else {
      input.type = "text";
      input.value = options.value ?? "";
      if (options.placeholder) input.placeholder = options.placeholder;
    }
    input.setAttribute("aria-label", options.label);
    const error = node("div", "rc-dialog-error");
    error.setAttribute("role", "alert");
    field.append(caption, input);
    const body = node("div");
    if (options.message) body.append(node("p", "", options.message));
    body.append(field, error);

    const cancel = button(tr("cancel"), "btn");
    const submit = button(
      options.confirmLabel ?? tr("confirm"),
      "btn btn-primary",
    );
    const modal = openModal({
      title: options.title,
      body,
      footer: node("div"),
      onClose: () => resolve(result),
    });
    cancel.addEventListener("click", () => modal.close());
    const accept = () => {
      const value = input.value;
      const problem = options.validate?.(value) ?? null;
      if (problem) {
        error.textContent = problem;
        input.focus();
        return;
      }
      result = value;
      modal.close();
    };
    submit.addEventListener("click", accept);
    input.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Enter" && !options.multiline) {
        (event as KeyboardEvent).preventDefault();
        accept();
      }
    });
    modal.footer.append(cancel, submit);
    input.focus();
    input.select?.();
  });
}

export type FolderChoice = { id: string | null; label: string; depth: number };

export function chooseFolderDialog(
  choices: readonly FolderChoice[],
  options: { title?: string; message?: string; confirmLabel?: string } = {},
): Promise<string | null | undefined> {
  return new Promise((resolve) => {
    let selected: string | null | undefined = undefined;
    let result: string | null | undefined = undefined;
    const search = node("input", "form-control");
    search.type = "search";
    search.placeholder = tr("folderSearch");
    search.setAttribute("aria-label", tr("folderSearch"));
    const list = node("div", "rc-picker");
    list.setAttribute("role", "listbox");
    const buttons: HTMLButtonElement[] = [];
    for (const choice of choices) {
      const item = button("", "rc-picker-item");
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", "false");
      item.append(node("span", "rc-picker-indent"));
      const indent = item.firstElementChild as HTMLElement;
      indent.style.width = String(choice.depth * 16) + "px";
      item.append(
        octicon(
          choice.id === null ? "file-directory" : "file-directory-fill",
          16,
        ),
      );
      item.append(node("span", "", choice.label));
      item.addEventListener("click", () => {
        selected = choice.id;
        for (const other of buttons)
          other.setAttribute("aria-selected", String(other === item));
        submit.disabled = false;
      });
      item.addEventListener("dblclick", () => {
        selected = choice.id;
        result = choice.id;
        modal.close();
      });
      buttons.push(item);
      list.append(item);
    }
    const empty = node("div", "rc-picker-note", tr("noFolders"));
    list.append(empty);
    const filter = () => {
      const query = search.value.trim().toLowerCase();
      let visible = 0;
      for (let i = 0; i < choices.length; i++) {
        const show = !query || choices[i].label.toLowerCase().includes(query);
        buttons[i].hidden = !show;
        if (show) visible++;
      }
      empty.hidden = visible > 0;
    };
    search.addEventListener("input", filter);
    const body = node("div");
    if (options.message) body.append(node("p", "", options.message));
    body.append(search, list);
    const cancel = button(tr("cancel"), "btn");
    const submit = button(
      options.confirmLabel ?? tr("moveHere"),
      "btn btn-primary",
    );
    submit.disabled = true;
    const modal = openModal({
      title: options.title ?? tr("chooseFolderTitle"),
      body,
      footer: node("div"),
      onClose: () => resolve(result),
    });
    cancel.addEventListener("click", () => {
      result = undefined;
      modal.close();
    });
    submit.addEventListener("click", () => {
      result = selected;
      modal.close();
    });
    modal.footer.append(cancel, submit);
    const initial =
      choices.findIndex((choice) => choice.id === null) >= 0
        ? choices.findIndex((choice) => choice.id === null)
        : 0;
    if (buttons[initial]) {
      selected = choices[initial].id;
      buttons[initial].setAttribute("aria-selected", "true");
      submit.disabled = false;
      buttons[initial].focus();
    } else search.focus();
  });
}

export function flattenFolderChoices(
  folders: readonly Folder[],
): FolderChoice[] {
  const choices: FolderChoice[] = [
    { id: null, label: tr("uncategorizedRoot"), depth: 0 },
  ];
  const visit = (items: readonly Folder[], depth: number) => {
    for (const folder of items) {
      choices.push({ id: folder.id, label: folder.name, depth });
      visit(folder.children, depth + 1);
    }
  };
  visit(folders, 1);
  return choices;
}
