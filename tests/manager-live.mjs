import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
// Actual manager install and native Userscript confirmation in a disposable
// anonymous Firefox profile. Supply an official manager XPI; no GitHub writes.
const manager = process.env.MANAGER_NAME;
const xpi = process.env.MANAGER_XPI;
if (!["violentmonkey", "tampermonkey"].includes(manager) || !xpi)
  throw Error("Set MANAGER_NAME and MANAGER_XPI");
const version = JSON.parse(await readFile("package.json", "utf8")).version;
const temp = await mkdtemp(tmpdir() + "/repocanopy-manager-");
const profile = temp + "/profile";
await mkdir(profile);
const ca = process.env.FIREFOX_CA_CERT;
if (ca) {
  execFileSync("certutil", ["-N", "-d", "sql:" + profile, "--empty-password"]);
  execFileSync("certutil", [
    "-A",
    "-d",
    "sql:" + profile,
    "-n",
    "Acceptance environment CA",
    "-t",
    "C,,",
    "-i",
    ca,
  ]);
}
if (ca)
  execFileSync("zip", ["-q", "-r", temp + "/profile.zip", "."], {
    cwd: profile,
  });
const script = await readFile(resolve("artifacts/RepoCanopy.user.js"));
const server = createServer((req, res) => {
  if (req.url === "/RepoCanopy.user.js") {
    res.writeHead(200, {
      "content-type": "application/javascript; charset=utf-8",
    });
    res.end(script);
  } else {
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<a href="/RepoCanopy.user.js">Install RepoCanopy</a>');
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const driverPort = Number(process.env.GECKODRIVER_PORT || 4445);
const driver = spawn(
  process.env.GECKODRIVER_PATH || "geckodriver",
  ["--host", "127.0.0.1", "--port", String(driverPort)],
  { stdio: ["ignore", "ignore", "inherit"] },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let sid;
async function rpc(method, path, body) {
  const res = await fetch(
    "http://127.0.0.1:" +
      driverPort +
      (sid && path !== "/session" && path !== "/status"
        ? "/session/" + sid
        : "") +
      path,
    {
      method,
      signal: AbortSignal.timeout(90000),
      headers: { "Content-Type": "application/json" },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
  );
  const data = await res.json();
  if (!res.ok || data.value?.error) throw Error(JSON.stringify(data.value));
  return data.value;
}
async function exec(script) {
  return rpc("POST", "/execute/sync", { script, args: [] });
}
async function tabs() {
  const handles = await rpc("GET", "/window/handles");
  const results = [];
  for (const handle of handles) {
    await rpc("POST", "/window", { handle });
    const info = await exec(
      "return {url:location.href,title:document.title, text:document.body?.innerText?.slice(0,800), buttons:[...document.querySelectorAll('button,input[type=button],input[type=submit]')].map(e=>({text:e.innerText||e.value||e.getAttribute('aria-label'),id:e.id,disabled:e.disabled})).slice(0,30)}",
    );
    results.push({ handle, ...info });
  }
  return results;
}
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await rpc("GET", "/status")).ready) break;
    } catch {}
    await sleep(200);
  }
  const proxy = process.env.HTTPS_PROXY
    ? new URL(process.env.HTTPS_PROXY)
    : null;
  const caps = await rpc("POST", "/session", {
    capabilities: {
      alwaysMatch: {
        browserName: "firefox",
        pageLoadStrategy: "eager",
        timeouts: { pageLoad: 60000, script: 15000 },
        acceptInsecureCerts: false,
        "moz:firefoxOptions": {
          ...(process.env.FIREFOX_PATH
            ? { binary: process.env.FIREFOX_PATH }
            : {}),
          args: ["-headless"],
          ...(ca
            ? {
                profile: (await readFile(temp + "/profile.zip")).toString(
                  "base64",
                ),
              }
            : {}),
          prefs: {
            "network.proxy.type": proxy ? 1 : 0,
            ...(proxy
              ? {
                  "network.proxy.ssl": proxy.hostname,
                  "network.proxy.ssl_port": Number(proxy.port || 80),
                  "network.proxy.http": proxy.hostname,
                  "network.proxy.http_port": Number(proxy.port || 80),
                }
              : {}),
            "network.proxy.no_proxies_on": "127.0.0.1,localhost",
            "intl.accept_languages": "en-US,en",
            "network.trr.mode": 5,
            "network.captive-portal-service.enabled": false,
          },
        },
      },
    },
  });
  sid = caps.sessionId;
  const id = await rpc("POST", "/moz/addon/install", {
    path: resolve(xpi),
    temporary: true,
  });
  console.log(manager, "addon installed", id);
  await sleep(2500);
  const tab = await rpc("POST", "/window/new", { type: "tab" });
  await rpc("POST", "/window", { handle: tab.handle });
  await rpc("POST", "/url", { url: "http://127.0.0.1:" + port + "/" });
  await exec("document.querySelector('a').click();return true;");
  await sleep(3500);
  const result = await tabs();

  const confirm = result.find(
    (t) =>
      t.url.startsWith("moz-extension:") &&
      t.buttons.some((b) => /^install( script)?$/i.test(b.text || "")) &&
      t.text.includes("RepoCanopy") &&
      t.text.includes(version),
  );
  if (!confirm) throw Error("No recognized manager install confirmation");
  await rpc("POST", "/window", { handle: confirm.handle });
  const installed = await exec(
    "const b=[...document.querySelectorAll('button,input[type=button],input[type=submit]')].find(e=>/^install( script)?$/i.test((e.innerText||e.value||e.getAttribute('aria-label')||'').trim())&&!e.disabled);if(!b)return false;b.click();return true;",
  );
  if (!installed) throw Error("Confirmation button disabled");
  await sleep(2000);
  const handles = await rpc("GET", "/window/handles");
  await rpc("POST", "/window", {
    handle: handles.find((h) => h === tab.handle) || handles[0],
  });
  const live = await rpc("POST", "/window/new", { type: "tab" });
  await rpc("POST", "/window", { handle: live.handle });
  await rpc("POST", "/url", {
    url: "https://github.com/100pangci?tab=repositories",
  });
  let passed = false;
  for (let i = 0; i < 120; i++) {
    try {
      passed = await exec(
        "return document.querySelectorAll('[data-repocanopy]').length===1 && document.querySelector('.rc-root')?.dataset.grouped==='true' && document.querySelectorAll('.rc-repo-item').length>30 && !document.querySelector('.rc-status')?.textContent.includes('Loading') && !document.querySelector('meta[name=user-login]')?.content",
      );
      if (passed) break;
    } catch {}
    await sleep(500);
  }
  await mkdir("test-results", { recursive: true });
  if (!passed) {
    console.error(
      "Live state:",
      await exec(
        "return {url:location.href,title:document.title,grouped:document.querySelector('.rc-root')?.dataset.grouped,status:document.querySelector('.rc-status')?.textContent,items:document.querySelectorAll('.rc-repo-item').length}",
      ),
    );
    await writeFile(
      "test-results/" + manager + "-failure.png",
      Buffer.from(await rpc("GET", "/screenshot"), "base64"),
    );
    throw Error("Userscript did not group the live personal profile");
  }
  await writeFile(
    "test-results/" + manager + "-live.png",
    Buffer.from(await rpc("GET", "/screenshot"), "base64"),
  );
  console.log(
    manager,
    "actual installed manager, live anonymous public grouping, multi-page collection PASSED",
  );
} finally {
  if (sid)
    await fetch("http://127.0.0.1:" + driverPort + "/session/" + sid, {
      method: "DELETE",
    }).catch(() => {});
  driver.kill();
  server.close();
  await rm(temp, { recursive: true, force: true });
}
