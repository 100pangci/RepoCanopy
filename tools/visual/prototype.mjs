// Inject the planned RepoCanopy DOM/CSS into a real GitHub repository list.
// This is a design harness only; it does not load the extension.
// usage: node tools/visual/prototype.mjs [browse|edit|dialog|org] [dark|narrow]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, goto, OUT } from "./_browser.mjs";

const mode = process.argv[2] || "browse";
const variant = process.argv[3] || "light";
const url =
  mode === "org" || variant === "org"
    ? "https://github.com/orgs/github/repositories"
    : "https://github.com/octocat?tab=repositories";
const editing = mode === "edit" || mode === "dialog";

const iconsSource = await readFile("src/ui/icons.ts", "utf8");
function icon(name, size = 16, cls = "octicon") {
  const re = new RegExp(
    `"${name}": \\{ viewBox: "([^"]+)", paths: (\\[[^\\]]*\\]) \\}`,
  );
  const m = iconsSource.match(re);
  if (!m) throw new Error("missing icon " + name);
  const paths = JSON.parse(m[2]);
  return `<svg viewBox="${m[1]}" width="${size}" height="${size}" aria-hidden="true" focusable="false" class="${cls}" fill="currentColor" display="inline-block" overflow="visible">${paths
    .map(
      (p) =>
        `<path d="${p.d}"${p.fillRule ? ` fill-rule="${p.fillRule}"` : ""}${p.clipRule ? ` clip-rule="${p.clipRule}"` : ""}></path>`,
    )
    .join("")}</svg>`;
}

const css = await readFile("src/ui/styles.css", "utf8");

const context = await launch({ headless: true });
const page = context.pages()[0] || (await context.newPage());
if (variant === "dark") {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.setAttribute("data-color-mode", "dark");
      document.documentElement.setAttribute("data-dark-theme", "dark");
    });
  });
}
if (variant === "narrow") {
  await page.setViewportSize({ width: 520, height: 1000 });
}

try {
  await goto(page, url, 3500);
  if (variant === "dark") {
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-color-mode", "dark");
      document.documentElement.setAttribute("data-dark-theme", "dark");
    });
    await page.waitForTimeout(500);
  }

  const result = await page.evaluate(
    ({ mode, editing, css, iconSource }) => {
      const iconsSource = iconSource;
      const icon = (name, size = 16, cls = "octicon") => {
        const re = new RegExp(
          `"${name}": \\{ viewBox: "([^"]+)", paths: (\\[[^\\]]*\\]) \\}`,
        );
        const m = iconsSource.match(re);
        if (!m) throw new Error("missing icon " + name);
        const paths = JSON.parse(m[2]);
        return `<svg viewBox="${m[1]}" width="${size}" height="${size}" aria-hidden="true" focusable="false" class="${cls}" fill="currentColor" display="inline-block" overflow="visible">${paths
          .map(
            (p) =>
              `<path d="${p.d}"${p.fillRule ? ` fill-rule="${p.fillRule}"` : ""}${p.clipRule ? ` clip-rule="${p.clipRule}"` : ""}></path>`,
          )
          .join("")}</svg>`;
      };
      const el = (tag, cls, html) => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html !== undefined) e.innerHTML = html;
        return e;
      };

      const org = !!document.querySelector(
        '[data-listview-component="items-list"]',
      );
      const container = org
        ? document.querySelector('[data-listview-repos-list="true"]')
        : document.querySelector("#user-repositories-list");
      const list = org
        ? document.querySelector('[data-listview-component="items-list"]')
        : container?.querySelector("ul");
      if (!container || !list) return { ok: false, reason: "no list" };
      const rows = [...list.querySelectorAll(":scope > li")];
      if (!rows.length) return { ok: false, reason: "no rows" };

      const names = rows.map(
        (r) =>
          r
            .querySelector(
              "a[itemprop='name codeRepository'], [data-listview-item-title-container] a, h3 a, h4 a",
            )
            ?.textContent?.trim() || "repo",
      );

      const style = document.createElement("style");
      style.id = "rc-prototype-style";
      style.textContent = css;
      document.head.append(style);

      const root = el("section", "rc-root");
      root.dataset.repocanopy = "true";
      root.dataset.editing = String(editing);
      root.setAttribute("aria-label", "RepoCanopy");

      const header = el("div", "rc-header");
      header.innerHTML = `<span class="rc-status">${rows.length} repositories</span>
        <details class="rc-menu">
          <summary class="btn btn-sm" aria-label="RepoCanopy menu">${icon("file-directory", 16)}<span>Folders</span>${icon("chevron-down", 16)}</summary>
          <div class="rc-menu-pop">
            <button class="rc-menu-item" type="button">${icon("pencil")}Edit folders</button>
            <div class="rc-menu-separator"></div>
            <div class="rc-menu-label">Layout</div>
            <button class="rc-menu-item" type="button" aria-checked="true">${icon("check")}Published layout</button>
            <button class="rc-menu-item" type="button">${icon("repo")}My local layout</button>
            <button class="rc-menu-item" type="button">${icon("list-unordered")}Original list</button>
            <div class="rc-menu-separator"></div>
            <button class="rc-menu-item" type="button">${icon("maximize")}Expand all</button>
            <button class="rc-menu-item" type="button">${icon("x")}Collapse all</button>
            <button class="rc-menu-item" type="button">${icon("sync")}Refresh layout</button>
            <div class="rc-menu-separator"></div>
            <button class="rc-menu-item" type="button">${icon("upload")}Publish…</button>
            <button class="rc-menu-item" type="button">${icon("gear")}Advanced settings</button>
          </div>
        </details>`;
      root.append(header);

      if (editing) {
        const bar = el("div", "rc-editbar");
        bar.innerHTML = `<span class="rc-editbar-note">Editing folders</span>
          <button class="btn btn-sm" type="button">${icon("plus")}New folder</button>
          <button class="btn-o rc-icon-btn" type="button" aria-label="Undo">${icon("undo")}</button>
          <button class="btn-o rc-icon-btn" type="button" aria-label="Redo">${icon("redo")}</button>
          <span class="rc-batch">2 selected
            <button class="btn btn-sm" type="button">Move selected</button>
            <button class="btn btn-sm" type="button">Clear</button>
          </span>
          <button class="btn btn-sm" type="button">Done</button>
          <button class="btn btn-primary btn-sm" type="button">Publish…</button>`;
        root.append(bar);
      }

      const tree = el("div", "rc-tree");

      function folder(name, depth, children, open = true, desc = null) {
        const d = el("details", "rc-folder");
        d.open = open;
        const summary = el("summary", "rc-folder-head");
        summary.innerHTML = `${icon("chevron-right", 16, "octicon rc-chevron")}
          <span class="rc-folder-grip">${icon("grabber", 16)}</span>
          ${icon("file-directory-fill", 16, "octicon rc-folder-icon")}
          <span class="rc-folder-name"></span>
          <span class="rc-count"></span>
          <span class="rc-folder-actions">
            <details class="rc-menu"><summary class="btn-o rc-icon-btn" aria-label="Folder actions">${icon("kebab-horizontal", 16)}</summary>
              <div class="rc-menu-pop">
                <button class="rc-menu-item" type="button">${icon("pencil")}Rename</button>
                <button class="rc-menu-item" type="button">${icon("paintbrush")}Edit description</button>
                <button class="rc-menu-item" type="button">${icon("plus")}New subfolder</button>
                <button class="rc-menu-item" type="button">${icon("arrow-switch")}Move to…</button>
                <button class="rc-menu-item" type="button">${icon("arrow-up")}Move up</button>
                <button class="rc-menu-item" type="button">${icon("arrow-down")}Move down</button>
                <div class="rc-menu-separator"></div>
                <button class="rc-menu-item rc-menu-item-danger" type="button">${icon("trash")}Delete</button>
              </div>
            </details>
          </span>`;
        summary.querySelector(".rc-folder-name").textContent = name;
        const body = el("ul", "rc-folder-body");
        let count = 0;
        for (const child of children) {
          if (child.kind === "folder") {
            const li = el("li", "rc-folder-item");
            li.append(child.node);
            body.append(li);
            count += child.count;
          }
        }
        for (const child of children) {
          if (child.kind !== "row") continue;
          const row = child.node;
          row.classList.add("rc-repo-item");
          if (editing) {
            const gutter = el("div", "rc-repo-gutter");
            gutter.innerHTML = `<input type="checkbox" aria-label="Select ${child.name}"${child.selected ? " checked" : ""}>
              <button class="btn-o rc-icon-btn" type="button" aria-label="Drag ${child.name}">${icon("grabber", 16)}</button>
              <button class="btn-o rc-icon-btn" type="button" aria-label="Actions for ${child.name}">${icon("kebab-horizontal", 16)}</button>`;
            row.prepend(gutter);
          }
          body.append(row);
          count++;
        }
        summary.querySelector(".rc-count").textContent = String(count);
        d.append(summary);
        if (desc) {
          const p = el("p", "rc-folder-desc");
          p.textContent = desc;
          d.append(p);
        }
        d.append(body);
        return { node: d, count };
      }

      const shown = rows.slice(0, Math.min(6, rows.length));
      const rest = rows.slice(shown.length);
      const asRow = (r, i) => ({
        kind: "row",
        node: r,
        name: names[i],
        selected: i < 2,
      });
      const inner = folder(
        "Tools",
        1,
        shown.slice(2, 4).map((r, i) => asRow(r, i + 2)),
        true,
      );
      const archive = folder(
        "Archive",
        1,
        shown.slice(4, 6).map((r, i) => asRow(r, i + 4)),
        false,
        "Older references kept for context.",
      );
      const main = folder(
        "Projects",
        0,
        [
          asRow(shown[0], 0),
          asRow(shown[1], 1),
          { kind: "folder", node: inner.node, count: inner.count },
          { kind: "folder", node: archive.node, count: archive.count },
        ],
        true,
        "Repositories grouped by how I use them.",
      );
      tree.append(main.node);

      const unc = el("details", "rc-folder rc-uncategorized");
      unc.open = true;
      const uhead = el("summary", "rc-folder-head");
      uhead.innerHTML = `${icon("chevron-right", 16, "octicon rc-chevron")}
        ${icon("file-directory-fill", 16, "octicon rc-folder-icon")}
        <span class="rc-folder-name">Uncategorized</span>
        <span class="rc-count"></span>`;
      uhead.querySelector(".rc-count").textContent = String(rest.length);
      const ubody = el("ul", "rc-folder-body");
      for (const row of rest) {
        row.classList.add("rc-repo-item");
        ubody.append(row);
      }
      unc.append(uhead, ubody);
      tree.append(unc);

      root.append(tree);
      const mount = org ? container : container;
      mount.before(root);
      container.dataset.rcManaged = "true";
      container.classList.add("rc-native-hidden");
      if (org) {
        const next = document.querySelector("a[rel=next]");
        const nav = next?.closest("nav");
        if (nav) {
          nav.dataset.rcManaged = "true";
          nav.classList.add("rc-native-hidden");
        }
      }

      if (mode === "edit") {
        const target = tree.querySelector(".rc-repo-item > .rc-repo-gutter");
        const drop = tree.querySelectorAll(".rc-repo-item")[2];
        if (drop) drop.classList.add("rc-drop-before");
        if (target) target.parentElement.classList.add("rc-dragging");
      }
      if (mode === "dialog") {
        const dialog = el("dialog", "rc-dialog");
        dialog.innerHTML = `<div class="rc-dialog-box">
          <div class="rc-dialog-header">Create folder</div>
          <div class="rc-dialog-body"><p>Folders group repositories in your published layout. You can change this later.</p>
            <label class="rc-field"><span>Folder name</span><input class="form-control" value="Projects" aria-label="Folder name"></label>
            <div class="rc-dialog-error">Names are limited to 128 characters.</div>
          </div>
          <div class="rc-dialog-footer"><button class="btn" type="button">Cancel</button><button class="btn btn-primary" type="button">Create folder</button></div>
        </div>`;
        root.append(dialog);
        dialog.showModal();
      }
      return {
        ok: true,
        org,
        rows: rows.length,
        moved: shown.length + rest.length,
      };
    },
    { mode, editing, css, iconSource: iconsSource },
  );
  console.log("prototype", result);

  const dir = join(OUT, "prototype");
  await mkdir(dir, { recursive: true });
  const base = join(dir, `${mode}-${variant}`);
  await page.screenshot({ path: base + ".png", fullPage: false });
  await writeFile(base + ".json", JSON.stringify(result, null, 2));
  console.log("saved", base);
} finally {
  await context.close();
}
