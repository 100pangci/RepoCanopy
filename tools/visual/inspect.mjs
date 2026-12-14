// Inspect real GitHub pages: roots, row structure, computed style and CSS vars.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, goto, OUT, slug } from "./_browser.mjs";

const urls = process.argv.slice(2);
if (!urls.length) {
  console.error("usage: node tools/visual/inspect.mjs <url> [...]");
  process.exit(1);
}

const roots = [
  "#user-repositories-list",
  "#org-repositories",
  '[data-testid="repositories-list"]',
  '[data-testid="repository-list"]',
  '[data-testid="repos-list"]',
  "[data-testid='repository-list-container']",
  "#repos-list",
];

const collect = (roots) => {
  const vars = {};
  const cs = getComputedStyle(document.documentElement);
  for (let i = 0; i < cs.length; i++) {
    const n = cs[i];
    if (n.startsWith("--")) vars[n] = cs.getPropertyValue(n).trim();
  }
  const rootInfo = roots.map((s) => {
    const el = document.querySelector(s);
    if (!el) return { selector: s, found: false };
    const style = getComputedStyle(el);
    return {
      selector: s,
      found: true,
      tag: el.tagName,
      cls: el.className,
      display: style.display,
      children: el.childElementCount,
      rect: el.getBoundingClientRect().toJSON(),
      html: el.outerHTML.slice(0, 20000),
    };
  });
  const bodyStyle = getComputedStyle(document.body);
  const main = document.querySelector("main");
  const heading = document.querySelector("main h1, main h2");
  const list =
    document.querySelector("#user-repositories-list ul") ||
    document.querySelector("#org-repositories ul") ||
    document.querySelector('[data-testid="repositories-list"] ul');
  const listStyle = list ? getComputedStyle(list) : null;
  const rows = [...document.querySelectorAll("li")]
    .filter((li) =>
      li.querySelector(
        'a[itemprop="name codeRepository"], a[itemprop="name"], [data-testid$="repository-name"], [data-testid$="repo-name"]',
      ),
    )
    .slice(0, 3);
  const rowInfo = rows.map((row) => {
    const out = {
      html: row.outerHTML.slice(0, 12000),
      tag: row.tagName,
      cls: row.className,
    };
    const style = getComputedStyle(row);
    out.box = [
      "display",
      "padding",
      "borderTop",
      "borderBottom",
      "margin",
      "backgroundColor",
    ].reduce((a, k) => ((a[k] = style[k]), a), {});
    const nameLink = row.querySelector(
      'a[itemprop="name codeRepository"], a[itemprop="name"], h3 a, h2 a',
    );
    if (nameLink) {
      const s = getComputedStyle(nameLink);
      out.name = {
        text: nameLink.textContent,
        cls: nameLink.className,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        lineHeight: s.lineHeight,
        color: s.color,
        fontFamily: s.fontFamily,
      };
    }
    return out;
  });
  const primaryButtons = [
    ...document.querySelectorAll("button, a.btn, .Button"),
  ]
    .slice(0, 15)
    .map((b) => {
      const s = getComputedStyle(b);
      return {
        text: (b.textContent || "").trim().slice(0, 40),
        cls: b.className,
        tag: b.tagName,
        padding: s.padding,
        height: s.height,
        borderRadius: s.borderRadius,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        color: s.color,
        bg: s.backgroundColor,
        border: s.borderColor,
      };
    });
  const stylesheets = [...document.styleSheets]
    .map((s) => s.href)
    .filter(Boolean);
  const meta = Object.fromEntries(
    [...document.querySelectorAll("meta[name]")]
      .map((m) => [m.getAttribute("name"), m.getAttribute("content")])
      .filter(
        ([n]) =>
          n.startsWith("octolytics") ||
          n === "user-login" ||
          n === "color-scheme",
      ),
  );
  return {
    url: location.href,
    title: document.title,
    body: {
      fontFamily: bodyStyle.fontFamily,
      fontSize: bodyStyle.fontSize,
      lineHeight: bodyStyle.lineHeight,
      color: bodyStyle.color,
      background: bodyStyle.backgroundColor,
    },
    main: main
      ? { cls: main.className, html: main.outerHTML.slice(0, 40000) }
      : null,
    heading: heading
      ? {
          text: heading.textContent.trim(),
          tag: heading.tagName,
          cls: heading.className,
          style: (() => {
            const s = getComputedStyle(heading);
            return {
              fontSize: s.fontSize,
              fontWeight: s.fontWeight,
              lineHeight: s.lineHeight,
              margin: s.margin,
            };
          })(),
        }
      : null,
    listStyle: listStyle
      ? {
          display: listStyle.display,
          padding: listStyle.padding,
          margin: listStyle.margin,
          border: listStyle.border,
        }
      : null,
    roots: rootInfo,
    rows: rowInfo,
    primaryButtons,
    stylesheets: stylesheets.slice(0, 20),
    vars,
    meta,
  };
};

const context = await launch({ headless: true });
const page = context.pages()[0] || (await context.newPage());
try {
  for (const url of urls) {
    await goto(page, url);
    const data = await page.evaluate(collect, roots);
    const dir = join(OUT, "inspect");
    await mkdir(dir, { recursive: true });
    const base = join(dir, slug(url));
    await writeFile(base + ".json", JSON.stringify(data, null, 2));
    await page.screenshot({ path: base + ".png", fullPage: false });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-color-mode", "dark");
      document.documentElement.setAttribute("data-dark-theme", "dark");
    });
    await page.waitForTimeout(400);
    await page.screenshot({ path: base + "-dark.png", fullPage: false });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-color-mode", "light");
      document.documentElement.setAttribute("data-light-theme", "light");
    });
    console.log(url, "->", base);
  }
} finally {
  await context.close();
}
