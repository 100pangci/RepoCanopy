// Vendors the Octicon paths RepoCanopy uses into src/ui/icons.ts.
// Source: @primer/octicons (MIT). Run manually when icons change; the
// generated module is committed so the build never fetches from a CDN.
import { writeFile } from "node:fs/promises";

const VERSION = "19.43.0";
const NAMES = [
  "alert",
  "archive",
  "arrow-down",
  "arrow-left",
  "arrow-right",
  "arrow-switch",
  "arrow-up",
  "check",
  "check-circle",
  "checkbox",
  "chevron-down",
  "chevron-left",
  "chevron-right",
  "chevron-up",
  "circle-slash",
  "copy",
  "download",
  "ellipsis",
  "eye",
  "eye-closed",
  "file-directory",
  "file-directory-fill",
  "file-directory-open-fill",
  "gear",
  "grabber",
  "history",
  "info",
  "issue-opened",
  "kebab-horizontal",
  "law",
  "link",
  "list-unordered",
  "lock",
  "maximize",
  "move-to-bottom",
  "move-to-top",
  "paintbrush",
  "pencil",
  "pin",
  "plus",
  "redo",
  "repo",
  "repo-forked",
  "rows",
  "search",
  "shield-lock",
  "sort-desc",
  "star",
  "sync",
  "trash",
  "triangle-down",
  "undo",
  "unlock",
  "upload",
  "x",
  "x-circle",
];

const icons = {};
for (const name of NAMES) {
  const url = `https://unpkg.com/@primer/octicons@${VERSION}/build/svg/${name}-16.svg`;
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) {
    console.warn("skip", name, response.status);
    continue;
  }
  const svg = await response.text();
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1];
  const paths = [];
  for (const m of svg.matchAll(/<path\s([^>]*?)\/?>/g)) {
    const attrs = m[1];
    const d = attrs.match(/(?:^|\s)d="([^"]+)"/)?.[1];
    if (!d) continue;
    const fillRule = attrs.match(/fill-rule="([^"]+)"/)?.[1];
    const clipRule = attrs.match(/clip-rule="([^"]+)"/)?.[1];
    paths.push({
      d,
      ...(fillRule ? { fillRule } : {}),
      ...(clipRule ? { clipRule } : {}),
    });
  }
  if (!paths.length) {
    console.warn("no paths", name);
    continue;
  }
  icons[name] = { viewBox: viewBox || "0 0 16 16", paths };
}

const lines = [
  "// Generated from @primer/octicons " + VERSION + " (MIT).",
  "// Only the icons RepoCanopy uses are vendored; nothing loads from a CDN.",
  "export type IconName = keyof typeof iconPaths;",
  "type PathData = { d: string; fillRule?: string; clipRule?: string };",
  "export const iconPaths = {",
  ...Object.entries(icons).map(
    ([name, def]) =>
      "  " +
      JSON.stringify(name) +
      ": { viewBox: " +
      JSON.stringify(def.viewBox) +
      ", paths: " +
      JSON.stringify(def.paths) +
      " },",
  ),
  "} as const;",
  "",
  'const NS = "http://www.w3.org/2000/svg";',
  "export function octicon(",
  "  name: IconName,",
  "  size = 16,",
  '  className = "octicon",',
  "): SVGSVGElement {",
  '  const svg = document.createElementNS(NS, "svg");',
  "  const def = iconPaths[name] as { viewBox: string; paths: readonly PathData[] };",
  '  svg.setAttribute("viewBox", def.viewBox);',
  '  svg.setAttribute("width", String(size));',
  '  svg.setAttribute("height", String(size));',
  '  svg.setAttribute("aria-hidden", "true");',
  '  svg.setAttribute("focusable", "false");',
  '  svg.setAttribute("class", className);',
  '  svg.setAttribute("fill", "currentColor");',
  '  svg.setAttribute("display", "inline-block");',
  '  svg.setAttribute("overflow", "visible");',
  "  for (const p of def.paths) {",
  '    const path = document.createElementNS(NS, "path");',
  '    path.setAttribute("d", p.d);',
  '    if (p.fillRule) path.setAttribute("fill-rule", p.fillRule);',
  '    if (p.clipRule) path.setAttribute("clip-rule", p.clipRule);',
  "    svg.append(path);",
  "  }",
  "  return svg;",
  "}",
  "",
];
await writeFile("src/ui/icons.ts", lines.join("\n"));
console.log("wrote src/ui/icons.ts with", Object.keys(icons).length, "icons");
