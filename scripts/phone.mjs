// Short-lived, invitation-only mobile trial. Never point it at the clinic database.
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
if (!existsSync(".mada-next/BUILD_ID"))
  throw Error("Build Mada first with pnpm build.");
const demoDB = resolve(".data", "phone-trial.sqlite");
process.env.NODE_ENV = "production";
process.env.NEXT_TELEMETRY_DISABLED = "1";
process.env.DATABASE_URL = "";
process.env.ROM_SQLITE_PATH = demoDB;
const { default: next } = await import("next");
const app = next({ dev: false, hostname: "127.0.0.1" });
await app.prepare();
if (process.env.DATABASE_URL || process.env.ROM_SQLITE_PATH !== demoDB)
  throw Error("Phone trial requires isolated storage");
const handle = app.getRequestHandler();
const hours = 6;
const expires = new Date(Date.now() + hours * 3600000);
const invite = "/" + randomBytes(24).toString("base64url");
const access = "__Host-mada-access=" + randomBytes(24).toString("base64url");
let host = "";
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const deny = () => res.writeHead(404, { "Cache-Control": "no-store" }).end();
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  if (
    !host ||
    req.headers.host !== host ||
    req.headers["x-forwarded-proto"] !== "https" ||
    Date.now() >= expires.getTime()
  )
    return deny();
  if (path === invite && ["HEAD", "GET"].includes(req.method)) {
    res
      .writeHead(302, {
        Location: "/",
        "Cache-Control": "no-store",
        "Set-Cookie":
          access +
          "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
          hours * 3600,
      })
      .end();
    return;
  }
  if (!req.headers.cookie?.split(/;\s*/).includes(access)) return deny();
  if (path === "/api/clinic") {
    if (!["GET", "POST"].includes(req.method)) return deny();
    if (req.method === "POST" && req.headers.origin !== "https://" + host)
      return deny();
  } else if (
    !["GET", "HEAD"].includes(req.method) ||
    !/^\/(?:_next\/static\/[\w./-]+|vision\/[\w.-]+|guidance\/(?:ar|en)\/[\w.-]+|arm\.png|icon\.svg|marker-colours\.bin|calibration-square\.pdf)?$/.test(
      path,
    ) ||
    path.includes("..")
  )
    return deny();
  req.headers["x-forwarded-host"] = host;
  req.headers["x-forwarded-port"] = "443";
  // Pass only the trial's own login cookie to the application.
  req.headers.cookie = req.headers.cookie
    .split(/;\s*/)
    .filter((c) => c.startsWith("__Host-mada="))
    .join("; ");
  res.setHeader("Cache-Control", "private, no-store");
  handle(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const tunnel = spawn(
  process.env.CLOUDFLARED_EXE || "cloudflared",
  [
    "tunnel",
    "--no-autoupdate",
    "--protocol",
    "http2",
    "--url",
    "http://127.0.0.1:" + server.address().port,
  ],
  { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
let closed = false;
function stop(code = 0) {
  if (closed) return;
  closed = true;
  tunnel.kill();
  server.close();
  process.exit(code);
}
function read(buf) {
  const text = String(buf);
  const address = text.match(
    /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i,
  )?.[0];
  if (address && !host) {
    host = new URL(address).host;
    const url = address + invite;
    console.log("Phone trial with separate storage. Use test data only.");
    console.log(url);
    console.log(
      "Expires",
      expires.toLocaleString(),
      "or when this process stops. Keep the link private.",
    );
    if (process.env.MADA_PREVIEW_FILE === "1") {
      mkdirSync(".tools", { recursive: true });
      writeFileSync(
        ".tools/phone-full.json",
        JSON.stringify({ url, expires, pid: process.pid, tunnel: tunnel.pid }),
        { mode: 0o600 },
      );
    }
  }
  if (/ ERR /.test(text)) console.error(text.trim().slice(0, 220));
}
tunnel.stderr.on("data", read);
tunnel.stdout.on("data", read);
tunnel.on("error", (e) => {
  console.error(e.message);
  stop(1);
});
tunnel.on("exit", (code) => stop(code ?? 1));
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
process.on("exit", () => tunnel.kill());
setTimeout(() => stop(), hours * 3600000);
