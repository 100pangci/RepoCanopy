import {
  account,
  boundedText,
  repoName,
  targetFromURL,
  targetKey,
  type Target,
} from "../protocol.ts";

export type RepoRow = {
  name: string;
  public: boolean;
  node: HTMLElement;
  live: boolean;
};

export type SourcePage = {
  target: Target;
  container: HTMLElement;
  list: HTMLElement;
  mount: HTMLElement;
  rows: RepoRow[];
  next: string | null;
  pagination: HTMLElement | null;
  filter: HTMLInputElement | null;
  organization: boolean;
};

const origin = "https://github.com";
const nameLinkSelector =
  'a[itemprop="name codeRepository"], a[itemprop="name"], h3 a, h2 a, h4 a, [data-listview-item-title-container] a, a[data-testid="repository-name"], a[data-testid="repo-name"], a[data-testid="repository-list-item-name"]';

function pathName(href: string, target: Target): string | null {
  try {
    const url = new URL(href, origin);
    const parts = url.pathname.split("/").filter(Boolean);
    return url.origin === origin &&
      parts.length === 2 &&
      parts[0].toLowerCase() === target.owner &&
      repoName(parts[1])
      ? parts[1]
      : null;
  } catch {
    return null;
  }
}

function rowFor(link: Element): HTMLElement | null {
  return link.closest<HTMLElement>(
    'li, [role="listitem"], [data-testid="repository-row"], [data-testid="repo-row"]',
  );
}

function visibilityOf(row: HTMLElement): boolean {
  const candidates = row.querySelectorAll<HTMLElement>(
    '[data-listview-item-visibility-label], [itemprop="visibility"], .Label, [data-testid="repository-visibility"], [data-testid="repo-visibility"], [data-testid="repository-list-item-visibility"]',
  );
  for (const element of candidates) {
    const value = element.textContent?.trim().toLowerCase();
    if (value === "public") return true;
    if (value === "private" || value === "internal") return false;
  }
  return false;
}

function rowsIn(list: HTMLElement, target: Target, live: boolean): RepoRow[] {
  const rows: RepoRow[] = [];
  const seen = new Set<string>();
  for (const link of list.querySelectorAll<HTMLAnchorElement>(
    nameLinkSelector,
  )) {
    const name = pathName(link.getAttribute("href") ?? "", target);
    if (!name || seen.has(name.toLowerCase())) continue;
    const row = rowFor(link);
    if (!row || !list.contains(row)) continue;
    seen.add(name.toLowerCase());
    rows.push({ name, public: visibilityOf(row), node: row, live });
  }
  return rows;
}

function nextLink(doc: Document): HTMLAnchorElement | null {
  for (const link of doc.querySelectorAll<HTMLAnchorElement>(
    'a[rel="next"], .pagination a.next_page, a[aria-label="Next page"], a[aria-label="Next"], a[data-testid="pagination-next"], a[title="Next page"], a[data-component="Pagination.NextPage"]',
  ))
    if (link.getAttribute("href")) return link;
  return null;
}

function paginationOf(
  link: HTMLAnchorElement | null,
  container: HTMLElement,
): HTMLElement | null {
  if (!link) return container.querySelector(".paginate-container");
  return (
    link.closest<HTMLElement>(
      'nav, .paginate-container, [data-component="Pagination"], [class*="Pagination"]',
    ) ?? link.parentElement
  );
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

export function readPage(
  doc: Document,
  target: Target,
  url: string,
  live = doc === document,
): SourcePage | null {
  const source: SourcePage = {
    target,
    container: doc.documentElement,
    list: doc.documentElement,
    mount: doc.documentElement,
    rows: [],
    next: null,
    pagination: null,
    filter: null,
    organization: target.organization,
  };

  if (target.organization) {
    const list = doc.querySelector<HTMLElement>(
      '[data-listview-component="items-list"]',
    );
    if (list) {
      const container =
        list.closest<HTMLElement>('[data-listview-repos-list="true"]') ?? list;
      const next = nextLink(doc);
      return {
        ...source,
        container,
        list,
        mount: container,
        rows: rowsIn(list, target, live),
        next: next
          ? nextURL(next.getAttribute("href") ?? "", url, target)
          : null,
        pagination: paginationOf(next, container),
        filter: doc.querySelector<HTMLInputElement>(
          'input[role="combobox"], #repos-list-filter-input',
        ),
      };
    }
  } else {
    const container = doc.querySelector<HTMLElement>("#user-repositories-list");
    if (container) {
      const list =
        container.querySelector<HTMLElement>(":scope > ul") ??
        container.querySelector<HTMLElement>("ul") ??
        container;
      if (list) {
        const next = nextLink(doc);
        return {
          ...source,
          container,
          list,
          mount: container,
          rows: rowsIn(list, target, live),
          next: next
            ? nextURL(next.getAttribute("href") ?? "", url, target)
            : null,
          pagination: paginationOf(next, container),
          filter: doc.querySelector<HTMLInputElement>(
            "#your-repos-filter, input[data-filterable-for], input[name=query]",
          ),
        };
      }
    }
  }

  // Older organization markup and conservative fallback.
  for (const selector of [
    "#org-repositories",
    '[data-testid="repositories-list"]',
    '[data-testid="repository-list"]',
    '[data-testid="repos-list"]',
    "#repos-list",
    "main",
  ]) {
    const root = doc.querySelector<HTMLElement>(selector);
    if (!root) continue;
    for (const list of root.querySelectorAll<HTMLElement>("ul")) {
      const rows = rowsIn(list, target, live);
      if (!rows.length) continue;
      const next = nextLink(doc);
      return {
        ...source,
        container: root,
        list,
        mount: root,
        rows,
        next: next
          ? nextURL(next.getAttribute("href") ?? "", url, target)
          : null,
        pagination: paginationOf(next, root),
        filter: doc.querySelector<HTMLInputElement>(
          "#your-repos-filter, input[data-filterable-for], input[role=combobox]",
        ),
      };
    }
  }
  return null;
}

const allowedParams = new Set([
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
]);

const filterParams = [
  "tab",
  "q",
  "type",
  "language",
  "sort",
  "direction",
  "query",
  "visibility",
] as const;

function validatePageURL(url: URL, base: URL, target: Target): string | null {
  const found = targetFromURL(url.href);
  if (!found || targetKey(found) !== targetKey(target)) return null;
  if (url.username || url.password) return null;
  for (const [key, value] of url.searchParams) {
    if (!allowedParams.has(key) || value.length > 512) return null;
  }
  for (const key of filterParams) {
    // GitHub emits filter forms with empty `type`/`language` values, while
    // other pages omit them or spell the default as `all`. They are the same
    // filter state; any other difference still rejects the page.
    const norm = (value: string | null) => {
      const trimmed = (value ?? "").trim();
      if (!trimmed) return "";
      return (key === "type" || key === "visibility") && trimmed === "all"
        ? ""
        : trimmed;
    };
    if (norm(url.searchParams.get(key)) !== norm(base.searchParams.get(key)))
      return null;
  }
  if (url.hash && !/^#\d+$/.test(url.hash)) return null;
  return url.href;
}

export function nextURL(
  href: string,
  base: string,
  target: Target,
): string | null {
  try {
    const raw = new URL(href, base);
    const hashPage = raw.hash.match(/^#(\d+)$/);
    let url = raw;
    if (hashPage) {
      url = new URL(base);
      url.hash = "";
      url.searchParams.set("page", hashPage[1]);
    } else if (raw.hash) return null;
    url.hash = "";
    return validatePageURL(url, new URL(base), target);
  } catch {
    return null;
  }
}

export function firstURL(base: string, target: Target): string | null {
  const url = new URL(base);
  const paged = ["page", "after", "before", "cursor"].some((key) =>
    url.searchParams.has(key),
  );
  if (!paged) return null;
  for (const key of ["page", "after", "before", "cursor"])
    url.searchParams.delete(key);
  return nextURL(url.href, base, target);
}

export function sanitizeClone(row: HTMLElement): HTMLElement {
  // Reconstruct rather than importing a foreign subtree. Unknown/custom
  // elements, SVG animations, namespaced URL attributes and event handlers
  // never enter the live document, even at the traversal limit.
  const htmlTags = new Set([
    "li",
    "div",
    "span",
    "a",
    "p",
    "h2",
    "h3",
    "h4",
    "strong",
    "b",
    "em",
    "i",
    "small",
    "time",
    "relative-time",
    "ul",
    "ol",
    "br",
    "code",
  ]);
  const svgTags = new Set([
    "svg",
    "path",
    "g",
    "circle",
    "rect",
    "line",
    "polyline",
    "polygon",
    "ellipse",
  ]);
  const svgAttrs = new Set([
    "viewBox",
    "width",
    "height",
    "d",
    "fill",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "fill-rule",
    "clip-rule",
    "cx",
    "cy",
    "r",
    "x",
    "y",
    "x1",
    "x2",
    "y1",
    "y2",
    "rx",
    "ry",
    "points",
    "transform",
  ]);
  const drop = new Set([
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "template",
    "form",
    "input",
    "button",
    "textarea",
    "select",
    "link",
    "meta",
    "base",
  ]);
  const svgNS = "http://www.w3.org/2000/svg";
  let count = 0;
  const walk = (source: Node, depth: number): Node | null => {
    if (++count > 20000 || depth > 64) return null;
    if (source.nodeType === Node.TEXT_NODE)
      return document.createTextNode(source.textContent ?? "");
    if (source.nodeType !== Node.ELEMENT_NODE) return null;
    const element = source as Element;
    const tag = element.localName;
    if (drop.has(tag)) return null;
    const svg = element.namespaceURI === svgNS;
    const out = svg
      ? svgTags.has(tag)
        ? document.createElementNS(svgNS, tag)
        : null
      : htmlTags.has(tag)
        ? document.createElement(tag === "relative-time" ? "time" : tag)
        : document.createElement("span");
    if (!out) return null;
    for (const { name, value } of [...element.attributes]) {
      if (
        [
          "class",
          "title",
          "aria-label",
          "aria-hidden",
          "datetime",
          "itemprop",
          "lang",
          "dir",
        ].includes(name)
      )
        out.setAttribute(name, value);
      else if (svg && svgAttrs.has(name) && !/url\s*\(/i.test(value))
        out.setAttribute(name, value);
      else if (!svg && tag === "a" && name === "href") {
        try {
          const u = new URL(value, origin);
          if (u.origin === origin && !u.username && !u.password)
            out.setAttribute("href", u.href);
        } catch {}
      } else if (
        name === "style" &&
        /^\s*background-color:\s*#[0-9a-f]{3,8};?\s*$/i.test(value)
      )
        out.setAttribute("style", value);
    }
    for (const child of element.childNodes) {
      const safe = walk(child, depth + 1);
      if (safe) out.appendChild(safe);
      if (count > 20000) break;
    }
    return out;
  };
  return walk(row, 0) as HTMLElement;
}

export async function collectPages(
  first: SourcePage,
  signal: AbortSignal,
  progress: (rows: RepoRow[], pages: number, partial: boolean) => void,
  base = location.href,
): Promise<void> {
  const target = first.target;
  const identity = viewer(document);
  let rows = new Map(first.rows.map((row) => [row.name.toLowerCase(), row]));
  const visited = new Set<string>();
  const initial = firstURL(base, target);
  let next = first.next;
  let pages = 1;
  const read = async (url: string) => {
    await new Promise<void>((resolve) => setTimeout(resolve, 350));
    if (signal.aborted) throw Error("Cancelled");
    const response = await fetch(url, {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok || (response.url && response.url !== url))
      throw Error("Page unavailable");
    const html = await boundedText(response, 8 * 1024 * 1024);
    if (signal.aborted) throw Error("Cancelled");
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (!identity || viewer(doc) !== identity || viewer(document) !== identity)
      throw Error("Page identity changed");
    const page = readPage(doc, target, url, false);
    if (!page || !page.rows.length) throw Error("Unrecognized page");
    return page;
  };
  const visible = () => [...rows.values()];
  progress(visible(), pages, false);
  if (initial) {
    try {
      const page = await read(initial);
      visited.add(initial);
      rows = new Map(page.rows.map((row) => [row.name.toLowerCase(), row]));
      next = page.next;
      pages = 2;
      progress(visible(), pages, false);
    } catch {
      if (!signal.aborted) progress(visible(), pages, true);
      return;
    }
  } else visited.add(base);
  while (next && pages < 100 && rows.size < 10000 && !visited.has(next)) {
    if (signal.aborted) return;
    const url = next;
    visited.add(url);
    try {
      const page = await read(url);
      for (const row of page.rows)
        if (rows.size < 10000 && !rows.has(row.name.toLowerCase()))
          rows.set(row.name.toLowerCase(), row);
      pages++;
      next = page.next;
      progress(visible(), pages, false);
    } catch {
      if (!signal.aborted) progress(visible(), pages, true);
      return;
    }
  }
  if (!signal.aborted) progress(visible(), pages, !!next);
}

type SavedRow = {
  node: HTMLElement;
  parent: HTMLElement;
  next: Node | null;
};

export class PageAdapter {
  readonly page: SourcePage;
  readonly view: HTMLElement;
  private readonly saved: SavedRow[] = [];
  private filterHandler: ((event: Event) => void) | null = null;
  private filterTarget: HTMLInputElement | null = null;

  constructor(
    page: SourcePage,
    view: HTMLElement,
    onFilter: (value: string) => void,
  ) {
    this.page = page;
    this.view = view;
    this.view.dataset.rcRepocanopy = "true";
    page.mount.before(view);
    this.bindFilter(onFilter);
  }

  rows() {
    return this.page.rows;
  }

  hideNative() {
    for (const element of [this.page.container, this.page.pagination]) {
      if (!element) continue;
      element.dataset.rcManaged = "true";
      element.classList.add("rc-native-hidden");
    }
  }

  showNative() {
    for (const element of [this.page.container, this.page.pagination]) {
      if (!element) continue;
      element.classList.remove("rc-native-hidden");
      delete element.dataset.rcManaged;
    }
  }

  private bindFilter(onFilter: (value: string) => void) {
    const filter = this.page.filter;
    if (!filter) return;
    this.filterTarget = filter;
    this.filterHandler = () => onFilter(filter.value);
    filter.addEventListener("input", this.filterHandler);
  }

  private unbindFilter() {
    if (this.filterTarget && this.filterHandler)
      this.filterTarget.removeEventListener("input", this.filterHandler);
    this.filterHandler = null;
    this.filterTarget = null;
  }

  /** Remember the original position before the tree moves a live row. */
  remember(row: RepoRow) {
    if (!row.live) return;
    if (this.saved.some((entry) => entry.node === row.node)) return;
    this.saved.push({
      node: row.node,
      parent: row.node.parentElement ?? this.page.list,
      next: row.node.nextSibling,
    });
  }

  restoreRows() {
    // Restore backwards so each previously moved next sibling is already back.
    for (let index = this.saved.length - 1; index >= 0; index--) {
      const entry = this.saved[index];
      this.cleanupRow(entry.node);
      if (!entry.parent.isConnected) continue;
      const next =
        entry.next && entry.next.parentNode === entry.parent
          ? entry.next
          : null;
      try {
        entry.parent.insertBefore(entry.node, next);
      } catch {
        entry.parent.append(entry.node);
      }
    }
  }

  private cleanupRow(node: HTMLElement) {
    const abort = (node as HTMLElement & { rcAbort?: AbortController }).rcAbort;
    abort?.abort();
    (node as HTMLElement & { rcAbort?: AbortController }).rcAbort = undefined;
    node.querySelector(":scope > .rc-repo-gutter")?.remove();
    node.classList.remove(
      "rc-repo-item",
      "rc-dragging",
      "rc-drop-before",
      "rc-drop-after",
      "rc-drop-inside",
    );
    delete node.dataset.rcRepo;
    node.removeAttribute("draggable");
  }

  dispose(restore = true) {
    this.unbindFilter();
    if (restore) this.restoreRows();
    this.showNative();
    this.view.remove();
  }
}
