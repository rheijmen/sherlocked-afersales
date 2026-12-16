// Records the host instruction video from the DEMO build of the host app.
//
//   APP_URL=http://localhost:3111 APP_DIR=/path/to/stream-app OUT=/path/to/out node record.js
//
// The app server runs with DATA_MODE=demo and no credentials: fake hosts, fake guests, no Quinbook,
// no SumUp. To make the picture match the live app (Rik, 2026-12-16), this script answers a few API
// calls in the browser so the client follows its live code path:
//   /api/config          ordersEnabled true, dataMode "live", no Test Account  (no DEMO tag, no simulate buttons)
//   /api/catalogue       the live catalogue, read once (LIVE_CATALOGUE=file.json):  real items and product photos
//   /api/checkout/quote  accepts the cart as it is (the demo server does not know the live items)
//   /api/guests, /api/bookings  the demo's made-up guests, answered a few seconds late, as Quinbook does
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
const PARTS = (process.env.PARTS || "A,B,C,D,E,F").split(","); // which parts to record (for test runs)
const LIVE_CATALOGUE = process.env.LIVE_CATALOGUE && fs.existsSync(process.env.LIVE_CATALOGUE) ? JSON.parse(fs.readFileSync(process.env.LIVE_CATALOGUE, "utf8")) : null;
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
  await ctx.route(/\/api\/catalogue(\?.*)?$/, LIVE_CATALOGUE
    ? (route) => route.fulfill({ json: { ...LIVE_CATALOGUE, generatedAt: new Date().toISOString(), warnings: [], products: LIVE_CATALOGUE.products.filter((p) => p.category !== "test") } })
    : patchJson((c) => ({ ...c, source: "live" })));
  await ctx.route("**/api/checkout/quote", (route) => {
    const lines = JSON.parse(route.request().postData() || "{}").lines || [];
    const totalCents = lines.reduce((n, l) => n + (l.amountCents ?? l.priceCents * (l.qty ?? 1)), 0);
    route.fulfill({ json: { ok: true, lines: [], totalCents, hasVoucher: false, problems: [], errors: [], noPayment: false } });
  });
  // Guests and bookings come from Quinbook in the live app and take a few seconds (Rik, 2026-12-16).
  // "fail" drops the prefetch at login, so the picker really has to fetch; "slow" answers late.
  const quinbook = { guests: "fail", delay: 3200 };
  await ctx.route("**/api/guests", async (route) => { if (quinbook.guests === "fail") return route.abort(); if (quinbook.guests === "slow") await wait(quinbook.delay); route.continue(); });
  await ctx.route(/\/api\/bookings$/, async (route) => {
    const res = await route.fetch(); const json = await res.json();
    // one group that is in its room right now, so "Playing now" is not empty whatever the time of day
    const b = (json.bookings || []).find((x) => x.room === "The Architect");
    if (b) { b.when = "now"; b.playersWhen = "now"; b.start = new Date(Date.now() - 35 * 60000).toISOString(); }
    await wait(quinbook.delay);
    route.fulfill({ status: res.status(), json });
  });
  const live = { online: true, batteryLevel: 84 };
  await ctx.route(/\/api\/readers(\?.*)?$/, (route) =>
    route.request().method() !== "GET" ? route.continue() : route.fulfill({ json: { readers: [
      { id: "rdr_VIDEO_BEURS", name: "Vault-Architect", status: "paired", model: "solo", live, usedBy: null },
      { id: "rdr_VIDEO_ALCH", name: "Alchemist", status: "paired", model: "solo", live, usedBy: null },
    ] } }));
  await ctx.route("**/api/readers/rdr_*", (route) => route.fulfill({ json: { ok: true, reader: { id: "rdr_VIDEO_BEURS", name: "Vault-Architect", status: "paired", model: "solo", live }, live } }));
  // Choosing a Solo binds it to this iPad on the server; the demo server does not know these Solos.
  await ctx.route("**/api/device/reader", (route) => route.fulfill({ json: { ok: true } }));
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
  const centre = async (loc, dy = 0.5) => { await loc.waitFor({ state: "visible", timeout: 8000 }); await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height * dy, b }; };
  /** Move the finger to the target, press, click. `quiet` clicks without the finger (off-screen housekeeping). */
  async function tap(loc, { after = 420, move = 480, quiet = false, onPress } = {}) {
    if (typeof loc === "string") loc = btn(loc);
    if (quiet) { await loc.dispatchEvent("click"); return wait(after); }
    const c = await centre(loc);
    await V("finger", c.x, c.y, move); await wait(move + 40);
    await V("press"); if (onPress) await onPress(); await wait(110);
    await loc.click();
    await wait(after);
  }
  async function hl(loc) { if (!loc) return V("hl", null); const { b } = await centre(loc).catch(() => ({})); if (!b) return console.log("hl: target not found"); await V("hl", { x: b.x - SCREEN.x, y: b.y - SCREEN.y, w: b.width, h: b.height }); }
  const size = async (want) => { const all = app.locator("button:not([disabled])").filter({ hasText: /left/ }); await all.first().waitFor(); const exact = all.filter({ hasText: new RegExp("^\\s*" + want + "\\s*\\d") }); return (await exact.count()) ? exact.first() : all.first(); };
  const item = (...parts) => parts.reduce((l, t) => l.filter({ hasText: t }), app.locator("button")).first();
  async function login({ quiet = false } = {}) {
    await tap(HOST.letter, { quiet, after: quiet ? 150 : 500 });
    // a tap that lands before the page is interactive is lost: try the letter once more
    if (!(await has(HOST.name).waitFor({ timeout: 4000 }).then(() => true, () => false))) await tap(HOST.letter, { quiet: true, after: 300 });
    await tap(has(HOST.name), { quiet, after: quiet ? 150 : 700 });
    await btn("Vouchers").waitFor();
  }
  /** Live pay screen: "Let the guest pay by card" -> "Paid. Processing…" -> Paid. */
  async function payOnSolo({ cardAfter = 2400, onPaid } = {}) {
    await app.getByText("Let the guest pay by card").waitFor();
    await V("fingerAway");
    await V("note", "Solo · SumUp card reader", "Your guest taps their card.");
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
  const part = (p) => PARTS.includes(p);
  await wait(1500); // let the app settle before the first tap
  if (part("A")) { await login({ quiet: true }); await wait(600); }
  let saleEmail = "sa***********en@example.com";

  t0 = Date.now(); capturing = true;
  try {
    if (part("A")) {
      // ===== 0. title, then one merch sale in real time =====
      await wait(700);
      await say("c0-title", async () => { await wait(2600); });
      await V("card", "titlecard", false); await wait(700);
      await V("timer", "show"); await wait(300);
      await say("c0-open", async () => {
        await wait(400);
        await tap("Clothing", { onPress: () => V("timer", "start"), after: 380 });
        await tap(item("Sweater Red", "Print Gold"), { after: 380 });
        await tap(await size("L"), { after: 420 });
        await tap(has("Cart"), { after: 380 });
        await tap("Checkout", { after: 200 });
        await payOnSolo({ cardAfter: 1700, onPaid: async () => { const s = await V("timer", "stop"); console.log("cold open timer", s.toFixed(1), "s"); fs.writeFileSync(path.join(OUT, "timer.txt"), s.toFixed(1)); } });
        await wait(900);
      });
      await wait(500);
      // the iPad "goes to sleep": fade to black, log out behind it, wake up on the lock screen
      await V("timer", "hide"); await V("chapter", ""); await V("layer", "blackout", true); await wait(600);
      await tap("Done, log out", { quiet: true }); await btn(HOST.letter).waitFor();
    } else { await V("card", "titlecard", false); await V("layer", "blackout", true); await wait(300); }

    if (part("B")) {
      // ===== 1. lock screen -> home screen -> app =====
      await V("layer", "lock", true); await wait(300); await V("layer", "blackout", false); await wait(500);
      await say("c1-why");
      await say("c1-home", async () => {
        await V("finger", 1409, 462, 700); await wait(760);
        await V("press"); await V("cls", "#homebtn", "down", true); await wait(190);
        await V("cls", "#homebtn", "down", false);
        await V("layer", "home", true); await V("layer", "lock", false);
        await wait(500);
      });
      await say("c1-keys", async () => {
        await V("finger", SCREEN.x + 512, SCREEN.y + 707, 650); await wait(700);
        await V("press"); await V("cls", "#dockicon", "down", true); await wait(180);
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
        await wait(2600); await hl(app.locator("button").filter({ hasText: "Credit" }).first().locator("xpath=..")); await wait(1800); await V("hl", null);
        await wait(700); await hl(has("Most chosen")); await wait(3600); await V("hl", null);
        await wait(600); await hl(app.getByText("Pay €170.00").first()); await wait(2400); await V("hl", null);
      });
      await say("c4-line", async () => {
        await wait(400); await hl(app.getByText("The Architect, any group", { exact: false }).first()); await wait(3600); await V("hl", null);
        // the exact price per room and group size is one tap away
        await hl(btn("View room prices")); await V("note", "View room prices", "The exact price per room and group size."); await wait(1700); await V("hl", null);
        await tap("View room prices", { after: 3600 });
        await tap(app.getByRole("button", { name: "Close", exact: true }).last(), { after: 500 });
        await V("note", null); await V("fingerAway");
      });
      await say("c4-terms", async () => {
        await tap(has("Most chosen"), { after: 1900 });
        await tap("Got it", { after: 1500 }); await tap("Got it", { after: 1500 }); await tap("Got it", { after: 900 });
      });
      await say("c4-agree", async () => { await tap(has("Agreed"), { after: 900 }); await V("fingerAway"); });
      quinbook.guests = "slow";
      await say("c4-guest", async () => {
        await tap(has("Cart"), { after: 700 });
        await tap("Choose guest", { after: 200 });
        await V("fingerAway"); await V("note", "From Quinbook", "Fetching today's guests takes a few seconds.");
        const loading = app.getByText("Fetching guests");
        await loading.waitFor({ timeout: 4000 }).catch(() => {});
        await loading.waitFor({ state: "hidden", timeout: 15000 });
        await wait(400); await V("note", null);
      });
      await say("c4-room", async () => {
        await tap(has("Just finished"), { after: 650 });
        const room = app.locator("button").filter({ hasText: "Started" });
        await room.first().waitFor();
        const vault = room.filter({ hasText: "The Vault" });
        await tap((await vault.count()) ? vault.first() : room.first(), { after: 800 });
        await tap(app.locator("button").filter({ hasText: "pl." }).first(), { after: 600 });
        saleEmail = (await app.getByText(/\*+.*@/).first().innerText().catch(() => saleEmail)).trim();
      });
      quinbook.guests = "pass";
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
    } else await V("layer", "blackout", false);
    sale.vouchers = []; sale.recipient = null; quinbook.guests = "pass";

    if (part("C")) {
      // ===== 5. quick sales =====
      await V("chapter", "5 · Quick sales");
      await login();
      await say("c5-clothing", async () => {
        await wait(1200);
        await tap("Clothing", { after: 1100 });
        await tap(item("Sweater Black", "Embroidery Gold"), { after: 1400 });
        await tap(await size("M"), { after: 700 });
      });
      await say("c5-shop", async () => { await tap("Shop", { after: 1000 }); await tap(item("The Emerald Flame"), { after: 800 }); });
      await say("c5-tip", async () => {
        await tap("Tip", { after: 900 });
        const input = app.locator("input").first();
        await tap(input, { after: 300 }); await input.pressSequentially("5", { delay: 120 }); await wait(500);
        await tap("Add", { after: 700 });
      });
      await say("c5-pay", async () => {
        await tap(has("Cart"), { after: 1700 });
        await tap("Checkout", { after: 200 });
        await payOnSolo({ cardAfter: 2000 });
        await wait(700);
      });
      await tap("Done, log out", { after: 500 }); await btn(HOST.letter).waitFor();
    }

    if (part("D")) {
      // ===== 6. extra players =====
      await V("chapter", "6 · Extra players");
      await login();
      await say("c6-find", async () => {
        await wait(1500);
        await tap("Players", { after: 900 });
        await tap(has("Playing now"), { after: 200 });
        await V("fingerAway"); await V("note", "From Quinbook", "Fetching today's bookings takes a few seconds.");
        const room = app.locator("button").filter({ hasText: "The Architect" }).filter({ hasText: /Started|\d\d:\d\d/ }).first();
        await room.waitFor({ timeout: 15000 }); await wait(500); await V("note", null);
        await tap(room, { after: 800 });
        await tap(app.locator("button").filter({ hasText: "players" }).filter({ hasText: /·/ }).first(), { after: 600 });
      });
      await say("c6-add", async () => {
        await app.getByText("To pay extra").waitFor();
        await V("fingerAway"); await wait(1500);
        await hl(app.getByText("To pay extra").first().locator("xpath=.."));
        await wait(3200); await V("hl", null);
        await tap("Add to cart", { after: 900 });
      });
      await say("c6-pay", async () => {
        await tap(has("Cart"), { after: 1500 });
        await tap("Checkout", { after: 200 });
        await payOnSolo({ cardAfter: 2000 });
        await wait(900);
      });
      await tap("Done, log out", { after: 500 }); await btn(HOST.letter).waitFor();
    }

    if (part("E")) {
      // ===== 7. the Solo, 8. settings =====
      await V("chapter", "7 · The Solo");
      await login();
      await say("c7-solo", async () => {
        await wait(1300);
        await tap("Settings", { after: 900 });
        await hl(app.getByText(/^Solo:/).first().locator("xpath=../.."));
        await V("fingerAway"); await wait(3900); await V("hl", null);
        // "If it lights up red, first reconnect the Solo": Change opens the list of Solos, tap the right one
        await tap(app.getByText("Change", { exact: true }).first(), { after: 1100 });
        await tap(has("Change | Wijzigen"), { after: 1300 });
        await tap(app.getByText("Vault-Architect", { exact: true }).last(), { after: 1200 });
        await V("fingerAway");
      });
      if (!(await btn("Log out").isVisible().catch(() => false))) await tap("Settings", { after: 800 });
      await say("c8-settings", async () => {
        await wait(1700);
        await tap(app.getByRole("button", { name: "NL", exact: true }).last(), { after: 900 });
        await tap(app.getByRole("button", { name: "EN", exact: true }).last(), { after: 700 });
        await tap("Light", { after: 1500 });
        await tap("Dark", { after: 500 });
      });
      await say("c8-help", async () => {
        await tap(app.getByText("Help", { exact: true }).last(), { after: 1300 });
        await tap(has("Payment hangs"), { after: 2200 });
        await V("fingerAway");
      });
      await say("c8-logout", async () => {
        const close = app.getByRole("button", { name: /^(Close|Sluiten)$/ }).last();
        await tap(close, { after: 700 });
        if (!(await btn("Log out").isVisible().catch(() => false))) await tap("Settings", { after: 700 });
        await wait(600);
        await tap("Log out", { after: 800 }); await V("fingerAway");
      });
    }

    if (part("F")) {
      // ===== 9. end card =====
      await V("chapter", "");
      await V("card", "endcard", true); await wait(500);
      await say("c9-end");
      await wait(1200);
    }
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
  // voice-over: lay each cue's audio at the moment its subtitles start
  const voiced = timeline.filter((c) => fs.existsSync(path.join(VIDEO, "audio", c.id + ".mp3")));
  if (voiced.length && process.exitCode !== 1) {
    const args = ["-y", "-loglevel", "error", "-i", path.join(OUT, "raw.mp4")];
    voiced.forEach((c) => args.push("-i", path.join(VIDEO, "audio", c.id + ".mp3")));
    const delays = voiced.map((c, i) => `[${i + 1}:a]adelay=${Math.round(c.start + 150)}:all=1[a${i}]`).join(";");
    const mix = voiced.map((_, i) => `[a${i}]`).join("") + `amix=inputs=${voiced.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad[a]`;
    args.push("-filter_complex", delays + ";" + mix, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", path.join(OUT, "final.mp4"));
    execFileSync("ffmpeg", args, { stdio: "inherit" });
    console.log("voice-over cues", voiced.length, "->", path.join(OUT, "final.mp4"));
  }
  console.log("frames", written, "seconds", (written / 30).toFixed(1));
  await browser.close();
})();
