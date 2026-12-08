const ROUTES = new Set([
  "GET /api/health",
  "GET /api/ping",
  "GET /api/games",
  "GET /api/regions",
  "POST /api/analyze"
]);

const MAX_BODY_BYTES = 4096;
const TIMEOUT_MS = 28000;

function clientIp(req) {
  const raw = req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "";
  return String(raw).split(",")[0].trim();
}

function send(res, status, payload) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.status(status).send(JSON.stringify(payload));
}

module.exports = async function handler(req, res) {
  const base = String(process.env.BACKEND_URL || "").replace(/\/+$/, "");
  const key = process.env.GAMEGEARS_API_KEY || "";
  if (!base || !key) {
    return send(res, 500, { error: "server_not_configured" });
  }

  const path = new URL(req.url, "http://localhost").pathname.replace(/\/+$/, "");
  const route = req.method + " " + path;
  if (!ROUTES.has(route)) {
    const known = [...ROUTES].some((r) => r.endsWith(" " + path));
    return send(res, known ? 405 : 404, { error: known ? "method_not_allowed" : "not_found" });
  }

  const headers = { "X-API-Key": key };
  const ip = clientIp(req);
  if (ip) headers["X-Client-IP"] = ip;

  let body;
  if (req.method === "POST") {
    if (!req.body || typeof req.body !== "object") {
      return send(res, 400, { error: "invalid_body" });
    }
    body = JSON.stringify(req.body);
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      return send(res, 413, { error: "payload_too_large" });
    }
    headers["Content-Type"] = "application/json";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(base + path, {
      method: req.method,
      headers,
      body,
      signal: controller.signal,
      redirect: "error"
    });
    const text = await upstream.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch (e) {
      return send(res, 502, { error: "bad_gateway" });
    }
    if (upstream.status === 401) {
      return send(res, 502, { error: "server_misconfigured" });
    }
    return send(res, upstream.status, payload);
  } catch (e) {
    return send(res, 504, { error: "upstream_unreachable" });
  } finally {
    clearTimeout(timer);
  }
};
