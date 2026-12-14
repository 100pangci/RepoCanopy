import { button, node, octicon, type IconName } from "./dom.ts";

export type MenuEntry =
  | {
      type: "item";
      label: string;
      id?: string;
      icon?: IconName;
      danger?: boolean;
      checked?: boolean;
      disabled?: boolean;
      action: () => void;
    }
  | { type: "separator" }
  | { type: "label"; label: string };

export function menuSummary(options: {
  label?: string;
  icon?: IconName;
  trailingIcon?: IconName;
  ariaLabel?: string;
  className?: string;
}): HTMLElement {
  const summary = node("summary", options.className ?? "btn btn-sm");
  if (options.ariaLabel) summary.setAttribute("aria-label", options.ariaLabel);
  summary.setAttribute("aria-haspopup", "menu");
  if (options.icon) summary.append(octicon(options.icon, 16));
  if (options.label) summary.append(node("span", "", options.label));
  if (options.trailingIcon) summary.append(octicon(options.trailingIcon, 16));
  return summary;
}

const openMenus = new Map<HTMLDetailsElement, () => void>();
export function closeAllMenus() {
  for (const [menu, stop] of openMenus) {
    menu.open = false;
    stop();
  }
}

export function createMenu(
  summary: HTMLElement,
  entries: readonly MenuEntry[],
  options: { popClassName?: string } = {},
): HTMLDetailsElement {
  const details = node("details", "rc-menu");
  const pop = node("div", "rc-menu-pop " + (options.popClassName ?? ""));
  pop.setAttribute("role", "menu");
  for (const entry of entries) {
    if (entry.type === "separator") {
      const line = node("div", "rc-menu-separator");
      line.setAttribute("role", "separator");
      pop.append(line);
    } else if (entry.type === "label") {
      pop.append(node("div", "rc-menu-label", entry.label));
    } else {
      const item = node("button", "rc-menu-item");
      item.type = "button";
      if (entry.id) item.dataset.rcAction = entry.id;
      item.setAttribute("role", "menuitem");
      if (entry.checked !== undefined) {
        item.setAttribute("role", "menuitemradio");
        item.setAttribute("aria-checked", String(entry.checked));
      }
      if (entry.disabled) item.disabled = true;
      if (entry.icon) item.append(octicon(entry.icon, 16));
      item.append(node("span", "", entry.label));
      if (entry.danger) item.classList.add("rc-menu-item-danger");
      item.addEventListener("click", () => {
        if (item.disabled || !details.isConnected) return;
        details.open = false;
        entry.action();
      });
      pop.append(item);
    }
  }
  details.append(summary, pop);

  let untrack: (() => void) | null = null;
  const track = () => {
    if (untrack) return;
    const onPointer = (event: Event) => {
      if (!details.contains(event.target as Node)) details.open = false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && details.open) {
        event.stopPropagation();
        details.open = false;
        summary.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    untrack = () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      openMenus.delete(details);
      untrack = null;
    };
    openMenus.set(details, untrack);
  };
  details.addEventListener("toggle", () => {
    summary.setAttribute("aria-expanded", String(details.open));
    if (details.open && details.isConnected) {
      for (const other of document.querySelectorAll<HTMLDetailsElement>(
        "details.rc-menu[open]",
      ))
        if (other !== details) other.open = false;
      track();
      const first = pop.querySelector<HTMLElement>(
        "button:not([disabled]), [role=menuitem]",
      );
      first?.focus({ preventScroll: true });
    } else untrack?.();
  });
  summary.setAttribute("aria-expanded", "false");
  return details;
}

export function dropdownButton(
  label: string,
  entries: readonly MenuEntry[],
  options: { icon?: IconName; ariaLabel?: string; className?: string } = {},
): HTMLDetailsElement {
  return createMenu(
    menuSummary({
      label,
      icon: options.icon,
      trailingIcon: "chevron-down",
      ariaLabel: options.ariaLabel,
      className: options.className,
    }),
    entries,
  );
}

export function menuItemButton(
  label: string,
  action: () => void,
  options: { icon?: IconName; danger?: boolean } = {},
): HTMLButtonElement {
  const item = button(label, "rc-menu-item");
  item.setAttribute("role", "menuitem");
  if (options.icon) item.prepend(octicon(options.icon, 16));
  if (options.danger) item.classList.add("rc-menu-item-danger");
  item.addEventListener("click", action);
  return item;
}
