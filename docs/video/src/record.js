// Records the host instruction video from the DEMO build of the host app.
//
//   APP_URL=http://localhost:3111 APP_DIR=/path/to/stream-app OUT=/path/to/out node record.js
//
// The app server runs with DATA_MODE=demo and no credentials: fake hosts, fake guests, no Quinbook,
// no SumUp. To make the picture match the live app (Rik, 2026-12-16), this script answers a few API
// calls in the browser so the client follows its live code path:
//   /api/config          ordersEnabled true, dataMode "live", no Test Account  (no DEMO tag, no simulate buttons)
//   /api/catalogue       source "live"                                           (no DEMO tag)
//   /api/readers         two paired Solos, online                                (green Solo light)
//   /api/sales (+ /id)   a fake sale that goes pending -> paid -> booked          (the live pay screens)
// Nothing leaves this machine: no payment, no booking, no mail.
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const cues = require("./script.js");

const APP_URL = process.env.APP_URL || "http://localhost:3111";
const APP_DIR = process.env.APP_DIR;
const OUT = process.env.OUT || path.join(__dirname, "out");
const UNTIL = process.env.UNTIL || ""; // stop after this cue id (for test runs)
const VIDEO = path.join(__dirname, "..");
const SCREEN = { x: 251 + 90, y: 50 + 28 }; // top-left of the iPad screen in shell coordinates
const HOST = { id: "h-sara-hendriks", name: "Sara Hendriks", letter: "H" };
const VOUCHER_CODE = "ABC123YM"; // the dummy code on Rik's gift card photo
fs.mkdirSync(OUT, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cueById = Object.fromEntries(cues.map((c) => [c.id, c]));

function audioSeconds(id) {
  const f = path.join(VIDEO, "audio", id + ".mp3");
  if (!fs.existsSync(f)) return null;
  return parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());
}
const speechSeconds = (c) => audioSeconds(c.id) ?? Math.max(1.3, c.text.length / 15.5 + 0.35);

/** Split a cue into subtitle chunks of at most ~84 characters, on sentence and clause borders. */
function chunksOf(text, seconds) {
  const parts = text.match(/[^.?!]+[.?!]+/g)?.map((s) => s.trim()) ?? [text];
  const out = [];
  for (const p of parts) {
    if (p.length <= 84) { out.push(p); continue; }
    const words = p.split(" "); let line = "";
    for (const w of words) {
      const cut = line.length > 48 && /[,:;]$/.test(line);
      if ((line + " " + w).trim().length > 84 || cut) { out.push(line.trim()); line = w; } else line += " " + w;
    }
    if (line.trim()) out.push(line.trim());
  }
  const merged = [];
  for (const p of out) {
    const last = merged[merged.length - 1];
    if (last && (last + " " + p).length <= 84) merged[merged.length - 1] = last + " " + p; else merged.push(p);
  }
  const total = merged.reduce((n, s) => n + s.length, 0);
  let at = 0;
  return merged.map((s) => { const c = { text: s, at: Math.round(at) }; at += (s.length / total) * seconds * 1000; return c; });
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1707, height: 960 }, deviceScaleFactor: 1.125, hasTouch: false,
    locale: "en-GB", timezoneId: "Europe/Amsterdam", serviceWorkers: "block",
  });

  // ---- seeds: host language, Solo and location already chosen on this "iPad" ----
  await ctx.addInitScript(([host]) => {
    try {
      if (!localStorage.getItem("__seeded")) {
        localStorage.setItem("__seeded", "1");
        localStorage.setItem("aftersales.hostPrefs.v1", JSON.stringify({ [host.id]: { lang: "en", theme: "dark" } }));
        localStorage.setItem("aftersales:reader:v1", JSON.stringify({ id: "rdr_VIDEO_BEURS", name: "Vault-Architect" }));
        localStorage.setItem("aftersales:location", "beurs");
      }
    } catch {}
    if (location.pathname === "/") {
      const css = ".demotag{display:none!important} ::-webkit-scrollbar{display:none}";
      const add = () => { const s = document.createElement("style"); s.textContent = css; document.documentElement.appendChild(s); };
      if (document.documentElement) add(); else document.addEventListener("DOMContentLoaded", add);
    }
  }, [HOST]);

  // ---- routes ----
  const file = (p, type) => (route) => route.fulfill({ body: fs.readFileSync(p), contentType: type });
  await ctx.route(APP_URL + "/__shell", file(path.join(__dirname, "shell.html"), "text/html"));
  await ctx.route(APP_URL + "/__v/**", (route) => {
    const rel = new URL(route.request().url()).pathname.replace("/__v/", "");
    const p = rel.startsWith("app/") ? path.join(APP_DIR, "src/app", rel.slice(4)) : rel.startsWith("gen/") ? path.join(OUT, rel.slice(4)) : path.join(VIDEO, rel);
    if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: "" });
    route.fulfill({ body: fs.readFileSync(p), contentType: p.endsWith(".png") ? "image/png" : "image/jpeg" });
  });
  // The app refuses to be framed (X-Frame-Options: DENY). The shell frames it, so drop that header here only.
  await ctx.route(APP_URL + "/", async (route) => {
    const res = await route.fetch();
    const headers = { ...res.headers() }; delete headers["x-frame-options"];
    route.fulfill({ response: res, headers });
  });
  const patchJson = (fn) => async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch(); const json = await res.json();
    route.fulfill({ status: res.status(), json: fn(json) });
  };
  await ctx.route(/\/api\/config(\?.*)?$/, patchJson((c) => ({ ...c, dataMode: "live", ordersEnabled: true, testPayment: false, hosts: c.hosts.filter((h) => !h.test) })));
  await ctx.route(/\/api\/catalogue(\?.*)?$/, patchJson((c) => (c.catalogue ? { ...c, catalogue: { ...c.catalogue, source: "live" } } : { ...c, source: "live" })));
  const live = { online: true, batteryLevel: 84 };
  await ctx.route(/\/api\/readers(\?.*)?$/, (route) =>
    route.request().method() !== "GET" ? route.continue() : route.fulfill({ json: { readers: [
      { id: "rdr_VIDEO_BEURS", name: "Vault-Architect", status: "paired", model: "solo", live, usedBy: null },
      { id: "rdr_VIDEO_ALCH", name: "Alchemist", status: "paired", model: "solo", live, usedBy: null },
    ] } }));
  await ctx.route("**/api/readers/rdr_*", (route) => route.fulfill({ json: { ok: true, reader: { id: "rdr_VIDEO_BEURS", name: "Vault-Architect", status: "paired", model: "solo", live }, live } }));
  // The fake sale. `sale.phase` is moved on by the script: pending -> paid -> booked.
  const sale = { n: 0, phase: "pending", vouchers: [], recipient: null };
  const saleJson = () => ({ id: "video-" + sale.n, attempt: 1, lastError: null, recipient: sale.recipient,
    status: sale.phase === "booked" ? "booked" : sale.phase === "paid" ? "paid" : "pending",
    provider: sale.phase === "pending" ? "pending" : "successful",
    vouchers: sale.phase === "booked" ? sale.vouchers : [] });
  await ctx.route("**/api/sales", (route) => { if (route.request().method() !== "POST") return route.continue(); sale.n++; sale.phase = "pending"; route.fulfill({ json: { ok: true, sale: saleJson() } }); });
  await ctx.route("**/api/sales/*", (route) => route.fulfill({ json: { sale: saleJson() } }));

  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 200)));
  await page.goto(APP_URL + "/__shell");
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate((u) => (document.querySelector("#app").src = u), APP_URL + "/");
  const app = page.frameLocator("#app");
  const V = (fn, ...args) => page.evaluate(([fn, args]) => window.V[fn](...args), [fn, args]);
  await app.getByRole("button", { name: HOST.letter, exact: true }).waitFor();

  // ---- helpers ----
  const btn = (name) => app.getByRole("button", { name, exact: true }).first();
  const has = (text) => app.locator("button").filter({ hasText: text }).first();
  const centre = async (loc, dy = 0.58) => { await loc.waitFor({ state: "visible", timeout: 8000 }); await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height * dy, b }; };
  /** Move the finger to the target, press, click. `quiet` clicks without the finger (off-screen housekeeping). */
  async function tap(loc, { after = 420, move = 480, quiet = false, onPress } = {}) {
    if (typeof loc === "string") loc = btn(loc);
    if (quiet) { await loc.click(); return wait(after); }
    const c = await centre(loc);
    await V("finger", c.x, c.y, move); await wait(move + 40);
    await V("press"); if (onPress) await onPress(); await wait(110);
    await loc.click();
    await wait(after);
  }
  async function hl(loc) { if (!loc) return V("hl", null); const { b } = await centre(loc).catch(() => ({})); if (!b) return console.log("hl: target not found"); await V("hl", { x: b.x - SCREEN.x, y: b.y - SCREEN.y, w: b.width, h: b.height }); }
  async function login({ quiet = false } = {}) { await tap(HOST.letter, { quiet, after: quiet ? 150 : 500 }); await tap(has(HOST.name), { quiet, after: quiet ? 150 : 700 }); await btn("Vouchers").waitFor(); }
  /** Live pay screen: "Let the guest pay by card" -> "Paid. Processing…" -> Paid. */
  async function payOnSolo({ cardAfter = 2400, onPaid } = {}) {
    await app.getByText("Let the guest pay by card").waitFor();
    await V("fingerAway");
    await V("note", "On the Solo", "Your guest taps their card.");
    await wait(cardAfter); sale.phase = "paid";
    await app.getByText("Paid. Processing").waitFor({ timeout: 8000 });
    sale.phase = "booked";
    await btn("Done, log out").waitFor({ timeout: 8000 });
    if (onPaid) await onPaid();
    await V("note", null);
  }

  // ---- capture: CDP screencast -> ffmpeg at a constant 30 fps ----
  const cdp = await ctx.newCDPSession(page);
  let last = null, t0 = 0, written = 0, capturing = false;
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", "30", "-i", "-",
    "-vf", "scale=1920:1080:flags=lanczos", "-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-pix_fmt", "yuv420p", path.join(OUT, "raw.mp4")], { stdio: ["pipe", "inherit", "inherit"] });
  cdp.on("Page.screencastFrame", (f) => { last = Buffer.from(f.data, "base64"); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 93, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const pump = setInterval(() => { if (!capturing || !last) return; const want = Math.floor(((Date.now() - t0) * 30) / 1000); while (written < want) { ff.stdin.write(last); written++; } }, 15);
  const now = () => Date.now() - t0;
  const timeline = [];
  let stopped = false;
  class Stop extends Error {}
  async function say(id, fn) {
    if (stopped) throw new Stop();
    const cue = cueById[id]; if (!cue) throw new Error("no cue " + id);
    const seconds = speechSeconds(cue), chunks = chunksOf(cue.text, seconds), start = now();
    await V("chapter", cue.chapter);
    await V("subs", chunks);
    if (fn) await fn();
    const left = seconds * 1000 + 250 - (now() - start);
    if (left > 0) await wait(left);
    await V("subsOff");
    timeline.push({ id, start, speech: seconds, end: now(), chunks });
    console.log(id.padEnd(12), (start / 1000).toFixed(1).padStart(6), "->", (now() / 1000).toFixed(1));
    await wait(280);
    if (UNTIL === id) { stopped = true; throw new Stop(); }
  }

  // ---- pre-roll (not recorded): log in, so the cold open starts on the shop ----
  await login({ quiet: true });
  await wait(600);
  // Rooms with a group that "just finished" depend on the time of day in the demo data: find one now.
  let saleEmail = "sa***********en@example.com";

  t0 = Date.now(); capturing = true;
  try {
    // ===== 0. cold open: one merch sale in real time =====
    await V("timer", "show");
    await wait(500);
    await say("c0-open", async () => {
      await wait(500);
      await tap("Clothing", { onPress: () => V("timer", "start"), after: 380 });
      await tap(has("Premium Sweater"), { after: 380 });
      await tap(has("22 left"), { after: 420 });
      await tap(has("Cart"), { after: 380 });
      await tap("Checkout", { after: 200 });
      await payOnSolo({ cardAfter: 1700, onPaid: async () => { const s = await V("timer", "stop"); console.log("cold open timer", s.toFixed(1), "s"); fs.writeFileSync(path.join(OUT, "timer.txt"), s.toFixed(1)); } });
      await wait(900);
    });
    await V("card", "titlecard", true); await wait(550);
    await V("timer", "hide"); await V("chapter", "");
    await say("c0-title", async () => {
      await tap("Done, log out", { quiet: true });
      await V("layer", "lock", true);
      await btn(HOST.letter).waitFor();
    });
    await V("card", "titlecard", false); await wait(600);

    // ===== 1. lock screen -> home screen -> app =====
    await say("c1-why");
    await say("c1-home", async () => {
      await V("finger", 1409, 462, 700); await wait(760);
      await V("press"); await V("cls", "#homebtn", "down", true); await wait(170);
      await V("cls", "#homebtn", "down", false);
      await V("layer", "home", true); await V("layer", "lock", false);
      await wait(500);
    });
    await say("c1-keys", async () => {
      await V("finger", SCREEN.x + 512, SCREEN.y + 709, 650); await wait(700);
      await V("press"); await V("cls", "#dockicon", "down", true); await wait(160);
      await V("cls", "#dockicon", "down", false); await V("launch"); await wait(460);
      await V("layer", "home", false); await V("fingerAway");
      await wait(500);
    });

    // ===== 2. log in =====
    await say("c2-letter", async () => { await wait(1500); await tap(HOST.letter, { after: 600 }); });
    await say("c2-name", async () => { await wait(900); await tap(has(HOST.name), { after: 500 }); await btn("Vouchers").waitFor(); await V("fingerAway"); });

    // ===== 3. the shared screen =====
    await say("c3-share", async () => {
      await wait(900); await V("note", "Made to share", "Turn the iPad towards your guest.");
      await V("tilt", -34); await wait(2600); await V("tilt", 24); await wait(2400); await V("tilt", 0); await wait(900); await V("note", null);
    });
    await say("c3-lang", async () => { await tap("NL", { after: 1100 }); await tap("EN", { after: 500 }); await V("fingerAway"); });

    // ===== 4. the voucher =====
    await say("c4-cards", async () => {
      await wait(1900); await hl(has("Most chosen")); await wait(3300); await V("hl", null);
      await wait(1200); await hl(app.getByText("The Architect, any group", { exact: false }).first()); await wait(2600); await V("hl", null);
    });
    await say("c4-terms", async () => {
      await tap(has("Most chosen"), { after: 1900 });
      await tap("Got it", { after: 1500 }); await tap("Got it", { after: 1500 }); await tap("Got it", { after: 900 });
    });
    await say("c4-agree", async () => { await tap(has("Agreed"), { after: 900 }); await V("fingerAway"); });
    await say("c4-guest", async () => {
      await tap(has("Cart"), { after: 700 });
      await tap("Choose guest", { after: 650 });
      await tap(has("Just finished"), { after: 650 });
      const room = app.locator("button").filter({ hasText: "Started" });
      await room.first().waitFor();
      const vault = room.filter({ hasText: "The Vault" });
      await tap((await vault.count()) ? vault.first() : room.first(), { after: 800 });
      const guest = app.locator("button").filter({ hasText: "pl." }).first();
      await tap(guest, { after: 600 });
      saleEmail = (await app.getByText(/\*+.*@/).first().innerText().catch(() => saleEmail)).trim();
    });
    await say("c4-pay", async () => {
      sale.vouchers = [{ code: VOUCHER_CODE, creditCents: 20000, validUntil: null }]; sale.recipient = saleEmail;
      await wait(1300);
      await tap("Checkout", { after: 200 });
      await payOnSolo({ cardAfter: 3000 });
    });
    await say("c4-done", async () => { await wait(2800); await V("note", "Commission", "€10 for every voucher you sell."); await wait(2200); });
    await V("note", null);
    await say("c4-card", async () => {
      await wait(1200); await hl(app.getByText(VOUCHER_CODE).first());
      await V("aside", true);
      await V("gift", ["/__v/gen/card-0.jpg", "/__v/gen/card-1.jpg", "/__v/gen/card-2.jpg", "/__v/gen/card-3.jpg"]);
      await wait(900); await V("giftShow", 0); await wait(2000);
      await V("giftShow", 1); await wait(1100); await V("giftShow", 2); await wait(1100); await V("giftShow", 3); await wait(1500);
    });
    await V("giftShow", -1); await V("hl", null); await V("aside", false); await wait(700);
    await say("c4-logout", async () => { await wait(500); await tap("Done, log out", { after: 600 }); await btn(HOST.letter).waitFor(); await V("fingerAway"); });

    // ===== 5. quick sales =====
    await V("chapter", "5 · Quick sales");
    sale.vouchers = []; sale.recipient = null;
    await login();
    await say("c5-clothing", async () => {
      await wait(1200);
      await tap("Clothing", { after: 900 });
      await tap(has("Premium Sweater"), { after: 1300 });
      await tap(has("20 left"), { after: 700 });
    });
    await say("c5-code", async () => {
      await tap("Enter code", { after: 600 });
      for (const d of "950044") await tap(app.locator(".modal button, [role=dialog] button, button").filter({ hasText: new RegExp("^" + d + "$") }).first(), { after: 90, move: 230 });
      await tap("OK", { after: 1100 });
      await tap("Add to cart", { after: 700 });
    });
    await say("c5-shop", async () => { await tap("Shop", { after: 800 }); await tap(has("The Medusa Report"), { after: 800 }); });
    await say("c5-tip", async () => {
      await tap("Tip", { after: 900 });
      const input = app.locator("input").first();
      await tap(input, { after: 300 }); await input.pressSequentially("5", { delay: 120 }); await wait(500);
      await tap("Add", { after: 700 });
    });
    await say("c5-players", async () => { await tap("Players", { after: 1400 }); await V("fingerAway"); });
    await say("c5-pay", async () => {
      await tap(has("Cart"), { after: 1500 });
      await tap("Checkout", { after: 200 });
      await payOnSolo({ cardAfter: 2000 });
      await wait(700);
    });
    await tap("Done, log out", { after: 500 }); await btn(HOST.letter).waitFor();

    // ===== 6. the Solo, 7. settings =====
    await V("chapter", "6 · The Solo");
    await login();
    await say("c6-solo", async () => {
      await wait(1500);
      await tap("Settings", { after: 900 });
      await hl(app.getByText(/^Solo:/).first().locator("xpath=../.."));
      await V("fingerAway"); await wait(2500); await V("hl", null);
    });
    await say("c7-settings", async () => {
      await wait(1700);
      await tap(app.getByRole("button", { name: "NL", exact: true }).last(), { after: 900 });
      await tap(app.getByRole("button", { name: "EN", exact: true }).last(), { after: 700 });
      await tap("Light", { after: 1500 });
      await tap("Dark", { after: 500 });
    });
    await say("c7-help", async () => {
      await tap(app.getByText("Help", { exact: true }).last(), { after: 1300 });
      await tap(has("Payment hangs"), { after: 2200 });
      await V("fingerAway");
    });
    await say("c7-logout", async () => {
      const close = app.getByRole("button", { name: /^(Close|Sluiten)$/ }).last();
      await tap(close, { after: 700 });
      if (!(await btn("Log out").isVisible().catch(() => false))) await tap("Settings", { after: 700 });
      await wait(600);
      await tap("Log out", { after: 800 }); await V("fingerAway");
    });

    // ===== 8. end card =====
    await V("chapter", "");
    await V("card", "endcard", true); await wait(500);
    await say("c8-end");
    await wait(1200);
  } catch (e) {
    if (!(e instanceof Stop)) { console.log("FAILED at", (now() / 1000).toFixed(1), "s:", String(e).split("\n").slice(0, 4).join(" | ")); await page.screenshot({ path: path.join(OUT, "fail.png") }); process.exitCode = 1; }
  }
  await wait(400);
  capturing = false; clearInterval(pump);
  await cdp.send("Page.stopScreencast").catch(() => {});
  ff.stdin.end(); await new Promise((r) => ff.on("close", r));
  fs.writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify(timeline, null, 1));
  // subtitles from the timeline
  const ts = (ms) => { const d = new Date(Math.max(0, Math.round(ms))); return d.toISOString().slice(11, 23).replace(".", ","); };
  let n = 1, srt = "";
  for (const c of timeline) c.chunks.forEach((k, i) => { const a = c.start + k.at, b = i + 1 < c.chunks.length ? c.start + c.chunks[i + 1].at : c.start + c.speech * 1000; srt += `${n++}\n${ts(a)} --> ${ts(b)}\n${k.text}\n\n`; });
  fs.writeFileSync(path.join(OUT, "subtitles.srt"), srt);
  console.log("frames", written, "seconds", (written / 30).toFixed(1));
  await browser.close();
})();
