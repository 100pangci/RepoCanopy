import { octicon, type IconName } from "./icons.ts";

export { octicon, type IconName };

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function button(
  label: string,
  className = "btn btn-sm",
): HTMLButtonElement {
  const element = node("button", className, label);
  element.type = "button";
  return element;
}

export function iconButton(
  name: IconName,
  label: string,
  className = "btn-o rc-icon-btn",
): HTMLButtonElement {
  const element = node("button", className);
  element.type = "button";
  element.setAttribute("aria-label", label);
  element.append(octicon(name, 16));
  return element;
}

export function iconLabel(name: IconName, label: string): HTMLElement {
  const wrapper = node("span", "rc-icon-label");
  wrapper.append(octicon(name, 16), node("span", "", label));
  return wrapper;
}

export function clear(element: Element): void {
  element.replaceChildren();
}

export function focusableWithin(root: ParentNode): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((element) => element.getClientRects().length > 0);
}
