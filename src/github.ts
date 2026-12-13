import {
  account,
  repoName,
  targetFromURL,
  targetKey,
  boundedText,
  type Target,
} from "./protocol.ts";
export type Repo = { name: string; public: boolean; card: HTMLElement };
export type Page = {
  container: HTMLElement;
  items: Repo[];
  next: string | null;
};
const origin = "https://github.com";
const pathName = (href: string, t: Target): string | null => {
  try {
    const u = new URL(href, origin),
      p = u.pathname.split("/").filter(Boolean);
    return u.origin === origin &&
      p.length === 2 &&
      p[0].toLowerCase() === t.owner &&
      repoName(p[1])
      ? p[1]
      : null;
  } catch {
    return null;
  }
};
export function nextURL(href: string, base: string, t: Target): string | null {
  try {
    const u = new URL(href, base),
      b = new URL(base),
      target = targetFromURL(u.href);
    if (
      !target ||
      targetKey(target) !== targetKey(t) ||
      u.username ||
      u.password ||
      u.hash
    )
      return null;
    for (const [k, v] of u.searchParams) {
      if (
        ![
          "page",
          "after",
          "before",
          "cursor",
          "tab",
          "q",
          "type",
          "language",
          "sort",
          "direction",
          "query",
          "visibility",
        ].includes(k) ||
        v.length > 512
      )
        return null;
    }
    for (const k of [
      "tab",
      "q",
      "type",
      "language",
      "sort",
      "direction",
      "query",
      "visibility",
    ]) {
      const norm = (v: string | null) =>
        v ?? (k === "type" || k === "visibility" ? "all" : "");
      if (norm(u.searchParams.get(k)) !== norm(b.searchParams.get(k)))
        return null;
    }
    return u.href;
  } catch {
    return null;
  }
}
export function viewer(doc: Document): string | null {
  const value = doc
    .querySelector('meta[name="user-login"]')
    ?.getAttribute("content");
  if (value !== undefined && value !== null) {
    if (account(value)) return value.toLowerCase();
    if (value === "") return "anonymous";
  }
  return doc.querySelector('a[href="/login"]') ? "anonymous" : null;
}
export function readPage(doc: Document, t: Target, url: string): Page | null {
  const roots = t.organization
    ? [
        "#org-repositories",
        '[data-testid="repositories-list"]',
        '[data-testid="repository-list"]',
        '[data-testid="repos-list"]',
        "#repos-list",
        "main",
      ]
    : ["#user-repositories-list"];
  for (const selector of roots) {
    const root = doc.querySelector<HTMLElement>(selector);
    if (!root) continue;
    const items: Repo[] = [],
      seen = new Set<string>();
    const links = root.querySelectorAll<HTMLAnchorElement>(
      'a[itemprop="name codeRepository"], a[itemprop="name"], h3 a, h2 a, a[data-testid="repository-name"], a[data-testid="repo-name"], a[data-testid="repository-list-item-name"]',
    );
    let container: HTMLElement | null = null;
    for (const link of links) {
      const name = pathName(link.getAttribute("href") ?? "", t);
      if (!name || seen.has(name.toLowerCase())) continue;
      const row = link.closest<HTMLElement>(
        'li, [data-testid="repository-row"], [data-testid="repo-row"], [data-testid="repository-list-item"], [role="listitem"], .Box-row',
      );
      if (!row || !root.contains(row) || !row.parentElement) continue;
      if (container && container !== row.parentElement) continue;
      container = row.parentElement;
      seen.add(name.toLowerCase());
      const label = [
        ...row.querySelectorAll(
          '[itemprop="visibility"], .Label, [data-testid="repository-visibility"], [data-testid="repo-visibility"], [data-testid="repository-list-item-visibility"]',
        ),
      ].find((e) =>
        /^(public|private|internal)$/i.test(e.textContent?.trim() ?? ""),
      );
      const isPublic = label?.textContent?.trim().toLowerCase() === "public";
      items.push({ name, public: isPublic, card: row });
    }
    if (!container) continue;
    const candidates = root.querySelectorAll<HTMLAnchorElement>(
      'a[rel="next"], .pagination a.next_page, a[aria-label="Next page"], a[aria-label="Next"], a[data-testid="pagination-next"], a[title="Next page"]',
    );
    let next: string | null = null;
    for (const a of candidates) {
      next = nextURL(a.getAttribute("href") ?? "", url, t);
      if (next) break;
    }
    return { container, items, next };
  }
  return null;
}
// Copy native card structure without scripts, custom elements, active attributes,
// IDs, forms, or resource loads. Only same-origin HTTPS GitHub links survive.
const allowed = new Set(
  "LI DIV SPAN P H2 H3 H4 A UL OL SMALL STRONG EM B I TIME CODE SVG PATH G".split(
    " ",
  ),
);
export function safeCard(node: HTMLElement): HTMLElement {
  function copy(n: Node): Node {
    if (n.nodeType === Node.TEXT_NODE)
      return document.createTextNode(n.textContent ?? "");
    if (!(n instanceof Element) || !allowed.has(n.tagName.toUpperCase()))
      return document.createTextNode(n.textContent ?? "");
    const tag = n.tagName.toLowerCase();
    const el =
      tag === "svg" || tag === "path" || tag === "g"
        ? document.createElementNS("http://www.w3.org/2000/svg", tag)
        : document.createElement(tag === "li" ? "div" : tag);
    for (const a of [
      "class",
      "title",
      "aria-label",
      "role",
      "datetime",
      "viewBox",
      "width",
      "height",
      "d",
      "fill",
      "aria-hidden",
    ]) {
      const v = n.getAttribute(a);
      if (
        v !== null &&
        v.length <= 4096 &&
        (a !== "fill" || /^(currentColor|none|#[0-9a-f]{3,8})$/i.test(v))
      )
        el.setAttribute(a, v);
    }
    if (tag === "a") {
      try {
        const u = new URL(n.getAttribute("href") ?? "", origin);
        if (u.origin === origin && !u.username && !u.password)
          el.setAttribute("href", u.href);
      } catch {}
    }
    for (const c of n.childNodes) el.appendChild(copy(c));
    return el;
  }
  return copy(node) as HTMLElement;
}
export function firstURL(base: string, t: Target): string | null {
  const u = new URL(base);
  const paged = ["page", "after", "before", "cursor"].some((k) =>
    u.searchParams.has(k),
  );
  if (!paged) return null;
  for (const k of ["page", "after", "before", "cursor"])
    u.searchParams.delete(k);
  return nextURL(u.href, base, t);
}
export async function collectPages(
  first: Page,
  t: Target,
  signal: AbortSignal,
  progress: (repos: Repo[], pages: number, partial: boolean) => void,
  base = location.href,
) {
  let items = new Map(first.items.map((r) => [r.name.toLowerCase(), r]));
  const visited = new Set<string>();
  let next = first.next,
    pages = 1;
  const initial = firstURL(base, t);
  const read = async (url: string) => {
    await new Promise<void>((resolve) => setTimeout(resolve, 350));
    if (signal.aborted) throw Error("Cancelled");
    const response = await fetch(url, {
      credentials: "same-origin",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) throw Error("Page unavailable");
    const html = await boundedText(response, 8 * 1024 * 1024);
    if (signal.aborted) throw Error("Cancelled");
    const page = readPage(
      new DOMParser().parseFromString(html, "text/html"),
      t,
      url,
    );
    if (!page) throw Error("Unrecognized page");
    return page;
  };
  const visible = () => {
    const result = new Map(items);
    for (const r of first.items)
      if (!result.has(r.name.toLowerCase()))
        result.set(r.name.toLowerCase(), r);
    return [...result.values()];
  };
  progress(visible(), pages, !!next || !!initial);
  if (initial) {
    try {
      const page = await read(initial);
      visited.add(initial);
      items = new Map(page.items.map((r) => [r.name.toLowerCase(), r]));
      next = page.next;
      pages = 2;
      progress(visible(), pages, !!next);
    } catch {
      if (!signal.aborted) progress(visible(), pages, true);
      return;
    }
  } else visited.add(base);
  while (next && pages < 100 && items.size < 10000 && !visited.has(next)) {
    if (signal.aborted) return;
    const url = next;
    visited.add(url);
    try {
      const page = url === base ? first : await read(url);
      for (const r of page.items)
        if (items.size < 10000 && !items.has(r.name.toLowerCase()))
          items.set(r.name.toLowerCase(), r);
      if (url !== base) pages++;
      next = page.next;
      progress(visible(), pages, !!next);
    } catch {
      if (!signal.aborted) progress(visible(), pages, true);
      return;
    }
  }
  if (!signal.aborted) progress(visible(), pages, !!next);
}
