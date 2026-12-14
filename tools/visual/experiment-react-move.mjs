// Experiment: can native React list rows be moved out and restored safely?
import { launch, goto } from "./_browser.mjs";

const url = "https://github.com/orgs/github/repositories";
const context = await launch({ headless: true });
const page = context.pages()[0] || (await context.newPage());
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push("console: " + m.text());
});
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
try {
  await goto(page, url, 4500);
  const before = await page.evaluate(() => {
    const list = document.querySelector(
      '[data-listview-component="items-list"]',
    );
    return {
      listFound: !!list,
      rows: list?.querySelectorAll(":scope > li").length,
      sortLabels: [
        ...document.querySelectorAll("button[aria-label^='Sort by']"),
      ].map((b) => b.getAttribute("aria-label")),
    };
  });
  console.log("BEFORE", before);

  const moved = await page.evaluate(() => {
    const list = document.querySelector(
      '[data-listview-component="items-list"]',
    );
    if (!list) return { ok: false, reason: "no list" };
    const rows = [...list.querySelectorAll(":scope > li")];
    if (rows.length < 3) return { ok: false, reason: "too few rows" };
    const host = document.createElement("div");
    host.id = "rc-experiment-host";
    list.parentElement.append(host);
    const saved = rows.slice(0, 2).map((r) => ({
      node: r,
      parent: list,
      next: r.nextElementSibling,
      name: r.getAttribute("aria-label"),
    }));
    for (const s of saved) host.append(s.node);
    window.__rcSaved = saved;
    window.__rcHost = host;
    return {
      ok: true,
      names: saved.map((s) => s.name),
      hostRows: host.children.length,
    };
  });
  console.log("MOVE", moved);

  const sortButton = page.locator("button[aria-label^='Sort by']").first();
  if (await sortButton.count()) {
    await sortButton.click();
    await page.waitForTimeout(700);
    const menu = await page.evaluate(() => {
      const items = [
        ...document.querySelectorAll(
          "[role=menuitem], [role=menuitemradio], [role=option]",
        ),
      ];
      return {
        items: items.map((i) => ({
          text: (i.textContent || "").trim(),
          role: i.getAttribute("role"),
        })),
        popovers: [
          ...document.querySelectorAll(
            "[data-radix-popper-content-wrapper], .Overlay, [popover]",
          ),
        ].length,
      };
    });
    console.log("MENU", menu);
    const nameOption = page
      .getByRole("menuitemradio", { name: /name/i })
      .first();
    const option = (await nameOption.count())
      ? nameOption
      : page.getByRole("menuitem", { name: /name/i }).first();
    if (await option.count()) {
      await option.click();
      await page.waitForTimeout(2500);
      console.log("URL after sort", page.url());
    } else {
      console.log(
        "no name option; body text",
        (await page.locator("body").innerText()).slice(0, 300),
      );
    }
  }

  const after = await page.evaluate(() => {
    const list = document.querySelector(
      '[data-listview-component="items-list"]',
    );
    const host = document.querySelector("#rc-experiment-host");
    return {
      listRows: list?.querySelectorAll(":scope > li").length,
      hostRows: host?.children.length,
      movedStillThere: !!host && host.children.length > 0,
      firstVisible: list
        ?.querySelector(":scope > li")
        ?.getAttribute("aria-label"),
      errors: window.__rcErrors || null,
    };
  });
  console.log("AFTER SORT", after);

  const restored = await page.evaluate(() => {
    const list = document.querySelector(
      '[data-listview-component="items-list"]',
    );
    const host = document.querySelector("#rc-experiment-host");
    if (!list || !window.__rcSaved) return { ok: false };
    for (const s of window.__rcSaved) {
      try {
        list.insertBefore(s.node, s.next && s.next.isConnected ? s.next : null);
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    }
    host?.remove();
    return {
      ok: true,
      listRows: list.querySelectorAll(":scope > li").length,
      first: list.querySelector(":scope > li")?.getAttribute("aria-label"),
    };
  });
  console.log("RESTORE", restored);
  await page.waitForTimeout(1000);
  console.log("ERRORS", errors.slice(0, 20));
  console.log("FINAL URL", page.url());
} finally {
  await context.close();
}
