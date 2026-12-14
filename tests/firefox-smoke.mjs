// Actual temporary MV3 installation through GeckoDriver, with a local HTTPS
// GitHub fixture proxy. No external accounts or credentials are involved.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as httpServer } from "node:http";
import { createServer as httpsServer } from "node:https";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const live = process.env.LIVE_GITHUB === "1";
const liveProxy =
  live && process.env.HTTPS_PROXY ? new URL(process.env.HTTPS_PROXY) : null;
const temp = await mkdtemp(tmpdir() + "/repocanopy-firefox-");
const key = temp + "/key.pem",
  cert = temp + "/cert.pem";
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    key,
    "-out",
    cert,
    "-days",
    "1",
    "-subj",
    "/CN=github.com",
    "-addext",
    "subjectAltName=DNS:github.com,DNS:api.github.com",
  ],
  { stdio: "ignore" },
);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const listening = (server) =>
  new Promise((r) =>
    server.listen(0, "127.0.0.1", () => r(server.address().port)),
  );
const fixture = (owner, page, org) =>
  `<!doctype html><html><head><meta name="user-login" content="viewer"></head><body><main><div id="${org ? "org-repositories" : "user-repositories-list"}"><ul>${(page === 1 ? ["Alpha", "Private"] : ["Beta"]).map((name) => `<li><h3><a itemprop="name codeRepository" href="/${owner}/${name}">${name}</a></h3><span class="Label">${name === "Private" ? "Private" : "Public"}</span><p>Repository description</p></li>`).join("")}</ul>${page === 1 ? '<div class="pagination"><a rel="next" href="?' + (org ? "" : "tab=repositories&") + 'page=2">Next</a></div>' : ""}</div></main></body></html>`;
const https = httpsServer(
  { key: await readFile(key), cert: await readFile(cert) },
  (req, res) => {
    if (req.headers.host === "api.github.com") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({
          version: 1,
          folders: [
            { id: "apps", name: "Apps", repositories: ["Alpha", "Beta"] },
          ],
        }),
      );
    }
    if (req.headers.host !== "github.com") {
      res.writeHead(404);
      return res.end();
    }
    const u = new URL(req.url, "https://github.com"),
      p = u.pathname.split("/").filter(Boolean),
      org = p[0] === "orgs";
    res.writeHead(200, { "Content-Type": "text/html; charset=UTF-8" });
    res.end(
      fixture(org ? p[1] : p[0], Number(u.searchParams.get("page") || 1), org),
    );
  },
);
const httpsPort = await listening(https);
const proxy = httpServer((req, res) => {
  res.writeHead(403);
  res.end();
});
proxy.on("connect", (req, socket, head) => {
  if (!["github.com:443", "api.github.com:443"].includes(req.url)) {
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    return;
  }
  const upstream = connect(httpsPort, "127.0.0.1", () => {
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});
const proxyPort = await listening(proxy);
const driverPort = 4444;
const driver = spawn(
  process.env.GECKODRIVER_PATH || "geckodriver",
  ["--host", "127.0.0.1", "--port", String(driverPort)],
  { stdio: ["ignore", "ignore", "inherit"] },
);
let session;
const rpc = async (method, path, body) => {
  const res = await fetch("http://127.0.0.1:" + driverPort + path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await res.json();
  if (!res.ok || data.value?.error) throw new Error(JSON.stringify(data.value));
  return data.value;
};
const until = async (fn, timeout = 30000) => {
  const expires = Date.now() + timeout;
  let last;
  do {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await wait(200);
  } while (Date.now() < expires);
  throw new Error("Timed out: " + String(last));
};
const exec = (script) =>
  rpc("POST", "/session/" + session + "/execute/sync", { script, args: [] });
try {
  await until(async () => (await rpc("GET", "/status")).ready, 10000);
  let trustedProfile;
  if (live && process.env.FIREFOX_CA_CERT) {
    // Trust only the explicitly supplied environment CA in this disposable
    // profile; live acceptance never disables TLS certificate verification.
    const profileDir = temp + "/trusted-profile";
    await mkdir(profileDir);
    execFileSync("certutil", [
      "-N",
      "-d",
      "sql:" + profileDir,
      "--empty-password",
    ]);
    execFileSync("certutil", [
      "-A",
      "-d",
      "sql:" + profileDir,
      "-n",
      "Acceptance environment CA",
      "-t",
      "C,,",
      "-i",
      process.env.FIREFOX_CA_CERT,
    ]);
    const profileZip = temp + "/profile.zip";
    execFileSync("zip", ["-q", "-r", profileZip, "."], { cwd: profileDir });
    trustedProfile = (await readFile(profileZip)).toString("base64");
  }
  const caps = await rpc("POST", "/session", {
    capabilities: {
      alwaysMatch: {
        browserName: "firefox",
        acceptInsecureCerts: !live,
        "moz:firefoxOptions": {
          ...(process.env.FIREFOX_PATH
            ? { binary: process.env.FIREFOX_PATH }
            : {}),
          ...(trustedProfile ? { profile: trustedProfile } : {}),
          args: ["-headless"],
          prefs: {
            "network.proxy.type": live ? (liveProxy ? 1 : 0) : 1,
            "network.proxy.ssl": liveProxy ? liveProxy.hostname : "127.0.0.1",
            "network.proxy.ssl_port": liveProxy
              ? Number(liveProxy.port || 80)
              : proxyPort,
            ...(liveProxy
              ? {
                  "network.proxy.http": liveProxy.hostname,
                  "network.proxy.http_port": Number(liveProxy.port || 80),
                }
              : {}),
            "security.enterprise_roots.enabled": live,
            "network.proxy.no_proxies_on": "localhost,127.0.0.1",
            "intl.accept_languages": "en-US,en",
            "network.trr.mode": 5,
            "network.captive-portal-service.enabled": false,
          },
        },
      },
    },
  });
  session = caps.sessionId;
  await rpc("POST", "/session/" + session + "/moz/addon/install", {
    path: resolve("artifacts/RepoCanopy-firefox.zip"),
    temporary: true,
  });
  if (live) {
    await mkdir("test-results/live-firefox", { recursive: true });
    const personal = "https://github.com/100pangci?tab=repositories";
    const org = "https://github.com/orgs/github/repositories";
    const open = async (url) => {
      await rpc("POST", "/session/" + session + "/url", { url });
      await until(
        () =>
          exec(
            "return document.querySelectorAll('[data-repocanopy]').length === 1",
          ),
        60000,
      );
      assert.equal(
        await exec(
          "return !!document.querySelector('meta[name=\"user-login\"]')?.content",
        ),
        false,
      );
    };
    const completePersonal = () =>
      exec(
        "return document.querySelector('.rc-root')?.dataset.grouped==='true' && document.querySelectorAll('.rc-repo-item').length>30 && !document.querySelector('.rc-status')?.textContent.includes('Loading') && !document.querySelector('.rc-status')?.textContent.includes('incomplete')",
      );
    // Live GitHub and its unauthenticated API can be temporarily unavailable.
    // Retry once from a fresh navigation, retaining evidence of either failure.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await open(personal);
        await until(completePersonal, 60000);
        break;
      } catch (error) {
        console.error(
          "Live personal attempt",
          attempt,
          await exec(
            "return {url:location.href, title:document.title, status:document.querySelector('.rc-status')?.textContent, grouped:document.querySelector('.rc-root')?.dataset.grouped, items:document.querySelectorAll('.rc-repo-item').length, nativeItems:document.querySelectorAll('#user-repositories-list li').length, language:navigator.language}",
          ).catch(() => null),
        );
        await writeFile(
          "test-results/live-firefox/personal-failure-" + attempt + ".png",
          Buffer.from(
            await rpc("GET", "/session/" + session + "/screenshot"),
            "base64",
          ),
        ).catch(() => {});
        if (attempt === 2) throw error;
        await wait(3000);
      }
    }
    await writeFile(
      "test-results/live-firefox/personal.png",
      Buffer.from(
        await rpc("GET", "/session/" + session + "/screenshot"),
        "base64",
      ),
    );
    await exec(
      "document.querySelector('[data-rc-action=layout-original]').click();return true;",
    );
    assert.equal(
      await exec("return document.querySelector('.rc-root').dataset.grouped"),
      "false",
    );
    assert.ok(
      await exec(
        "return document.querySelectorAll('#user-repositories-list li').length>0",
      ),
    );
    await open(org);
    await writeFile(
      "test-results/live-firefox/organization.png",
      Buffer.from(
        await rpc("GET", "/session/" + session + "/screenshot"),
        "base64",
      ),
    );
    await rpc("POST", "/session/" + session + "/back", {});
    await until(
      () =>
        exec(
          "return document.querySelectorAll('[data-repocanopy]').length===1",
        ),
      30000,
    );
    console.log(
      "Firefox MV3 actual anonymous GitHub: public grouping, multi-page collection, original list, organization, back navigation passed",
    );
  } else
    for (const url of [
      "https://github.com/alice?tab=repositories",
      "https://github.com/orgs/acme/repositories",
    ]) {
      await rpc("POST", "/session/" + session + "/url", { url });
      await until(() =>
        exec("return !!document.querySelector('.rc-root .rc-header summary')"),
      );
      // If the extension background cannot use the WebDriver certificate
      // exemption, still exercise private local grouping via same-origin pages.
      await exec(
        "document.querySelector('[data-rc-action=edit-folders]').click();return true;",
      );
      await until(() =>
        exec(
          "return document.querySelector('.rc-tree')?.textContent.includes('Beta')",
        ),
      );
      assert.equal(
        await exec("return document.querySelectorAll('.rc-repo-item').length"),
        3,
      );
      assert.equal(
        await exec("return document.querySelector('.rc-root').dataset.grouped"),
        "true",
      );
      await exec(
        "document.querySelector('[data-rc-action=layout-original]').click();return true;",
      );
      assert.equal(
        await exec("return document.querySelector('.rc-root').dataset.grouped"),
        "false",
      );
    }
  if (!live)
    console.log(
      "Firefox MV3 temporary extension smoke passed (personal/organization fixtures, pagination, original list)",
    );
} finally {
  if (session) await rpc("DELETE", "/session/" + session).catch(() => {});
  driver.kill();
  proxy.close();
  https.close();
  await rm(temp, { recursive: true, force: true });
}
