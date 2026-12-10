// Copies the ZXing reader .wasm (used by barcode-detector for QR scanning) into public/zxing/,
// so the app serves it itself: works offline via the service worker and needs no CDN.
// Runs before `dev` and `build`; the version always matches the installed zxing-wasm.
import fs from "node:fs";
import path from "node:path";

// zxing-wasm is a dependency of barcode-detector: hoisted, or nested under it.
const candidates = ["node_modules/zxing-wasm", "node_modules/barcode-detector/node_modules/zxing-wasm"].map((d) => path.join(process.cwd(), d));
const pkgDir = candidates.find((d) => fs.existsSync(path.join(d, "package.json")));
if (!pkgDir) throw new Error("zxing-wasm not found; run npm install");
const src = path.join(pkgDir, "dist", "reader", "zxing_reader.wasm");
const outDir = path.join(process.cwd(), "public", "zxing");
fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(src, path.join(outDir, "zxing_reader.wasm"));
console.log(`copied zxing_reader.wasm (zxing-wasm ${JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")).version}) to public/zxing/`);
