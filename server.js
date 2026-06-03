/* 50deeds Spoken-English Assessment — minimal static + storage server.
   Zero dependencies (Node core only). Serves index.html and provides a
   key/value storage API compatible with the page's window.storage shim.
   Each key is persisted as one file under DATA_DIR so audio submissions
   survive restarts (mount a Railway volume at DATA_DIR). */

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const MAX_BODY = 25 * 1024 * 1024; // 25 MB — generous for base64 audio

fs.mkdirSync(DATA_DIR, { recursive: true });

const INDEX_HTML = fs.readFileSync(path.join(__dirname, "index.html"));

// Map an arbitrary storage key to a safe, collision-free filename.
const keyToFile = key =>
  path.join(DATA_DIR, crypto.createHash("sha256").update(String(key)).digest("hex") + ".val");

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req, cb) {
  let size = 0;
  const chunks = [];
  req.on("data", c => {
    size += c.length;
    if (size > MAX_BODY) { req.destroy(); return cb(new Error("body too large")); }
    chunks.push(c);
  });
  req.on("end", () => cb(null, Buffer.concat(chunks).toString("utf8")));
  req.on("error", cb);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  // --- storage GET ---
  if (req.method === "GET" && pathname === "/api/storage/get") {
    const key = url.searchParams.get("key");
    if (!key) return sendJson(res, 400, { error: "missing key" });
    try {
      const val = fs.readFileSync(keyToFile(key), "utf8");
      return sendJson(res, 200, { value: val });
    } catch (e) {
      return sendJson(res, 200, { value: null }); // not found
    }
  }

  // --- storage SET ---
  if (req.method === "POST" && pathname === "/api/storage/set") {
    return readBody(req, (err, raw) => {
      if (err) return sendJson(res, 413, { error: "payload too large" });
      let parsed;
      try { parsed = JSON.parse(raw); } catch (e) { return sendJson(res, 400, { error: "bad json" }); }
      if (!parsed || typeof parsed.key !== "string") return sendJson(res, 400, { error: "missing key" });
      try {
        fs.writeFileSync(keyToFile(parsed.key), String(parsed.value == null ? "" : parsed.value));
        return sendJson(res, 200, { ok: true });
      } catch (e) {
        return sendJson(res, 500, { error: "write failed" });
      }
    });
  }

  // --- storage DELETE ---
  if (req.method === "POST" && pathname === "/api/storage/delete") {
    return readBody(req, (err, raw) => {
      if (err) return sendJson(res, 413, { error: "payload too large" });
      let parsed;
      try { parsed = JSON.parse(raw); } catch (e) { return sendJson(res, 400, { error: "bad json" }); }
      if (!parsed || typeof parsed.key !== "string") return sendJson(res, 400, { error: "missing key" });
      try {
        fs.rmSync(keyToFile(parsed.key), { force: true }); // no error if absent
        return sendJson(res, 200, { ok: true });
      } catch (e) {
        return sendJson(res, 500, { error: "delete failed" });
      }
    });
  }

  // --- health check ---
  if (req.method === "GET" && pathname === "/healthz") {
    return sendJson(res, 200, { ok: true });
  }

  // --- everything else serves the app (single-page) ---
  if (req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(INDEX_HTML);
  }

  sendJson(res, 405, { error: "method not allowed" });
});

server.listen(PORT, () => {
  console.log(`50deeds assessment server listening on :${PORT} (data dir: ${DATA_DIR})`);
});
