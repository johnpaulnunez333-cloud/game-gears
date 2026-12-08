import hmac
import ipaddress
import os
import re
import socket
import threading
import time
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from functools import wraps

from flask import Flask, jsonify, request
from werkzeug.middleware.proxy_fix import ProxyFix

app = Flask(__name__)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.config["MAX_CONTENT_LENGTH"] = 4096
app.config["JSON_SORT_KEYS"] = False

API_KEYS = [k.strip() for k in os.environ.get("GAMEGEARS_API_KEYS", "").split(",") if k.strip()]
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]
RATE_LIMIT = int(os.environ.get("RATE_LIMIT_PER_MINUTE", "60"))
AUTH_FAIL_LIMIT = int(os.environ.get("AUTH_FAIL_LIMIT_PER_MINUTE", "8"))

GAMES = [
    {"id": "codm", "name": "Call of Duty: Mobile", "genre": "Battle Royale / FPS", "ideal_ping": 50, "protocol": "UDP", "sensitivity": "high"},
    {"id": "ml", "name": "Mobile Legends: Bang Bang", "genre": "MOBA", "ideal_ping": 60, "protocol": "UDP", "sensitivity": "high"},
    {"id": "ff", "name": "Free Fire", "genre": "Battle Royale", "ideal_ping": 70, "protocol": "UDP", "sensitivity": "medium"},
    {"id": "pubgm", "name": "PUBG Mobile", "genre": "Battle Royale", "ideal_ping": 60, "protocol": "UDP", "sensitivity": "high"},
    {"id": "genshin", "name": "Genshin Impact", "genre": "Action RPG", "ideal_ping": 120, "protocol": "TCP", "sensitivity": "low"},
    {"id": "roblox", "name": "Roblox", "genre": "Sandbox", "ideal_ping": 100, "protocol": "UDP", "sensitivity": "medium"},
    {"id": "wildrift", "name": "League of Legends: Wild Rift", "genre": "MOBA", "ideal_ping": 50, "protocol": "UDP", "sensitivity": "high"},
    {"id": "valorant", "name": "Valorant", "genre": "Tactical FPS", "ideal_ping": 40, "protocol": "UDP", "sensitivity": "high"},
    {"id": "dota2", "name": "Dota 2", "genre": "MOBA", "ideal_ping": 60, "protocol": "UDP", "sensitivity": "medium"},
    {"id": "cs2", "name": "Counter-Strike 2", "genre": "Tactical FPS", "ideal_ping": 40, "protocol": "UDP", "sensitivity": "high"},
]

REGIONS = [
    {"id": "sg", "name": "Singapore", "country": "SG", "host": "ec2.ap-southeast-1.amazonaws.com"},
    {"id": "hk", "name": "Hong Kong", "country": "HK", "host": "ec2.ap-east-1.amazonaws.com"},
    {"id": "jp", "name": "Tokyo", "country": "JP", "host": "ec2.ap-northeast-1.amazonaws.com"},
    {"id": "au", "name": "Sydney", "country": "AU", "host": "ec2.ap-southeast-2.amazonaws.com"},
    {"id": "in", "name": "Mumbai", "country": "IN", "host": "ec2.ap-south-1.amazonaws.com"},
    {"id": "us", "name": "US West", "country": "US", "host": "ec2.us-west-2.amazonaws.com"},
    {"id": "eu", "name": "Frankfurt", "country": "DE", "host": "ec2.eu-central-1.amazonaws.com"},
]

CONNECTIONS = {"wifi", "mobile", "ethernet"}
GAME_IDS = {g["id"] for g in GAMES}
REGION_IDS = {r["id"] for r in REGIONS}
GAME_INDEX = {g["id"]: g for g in GAMES}

hits = defaultdict(deque)
fails = defaultdict(deque)
state_lock = threading.Lock()
region_cache = {"at": 0.0, "data": None}
cache_lock = threading.Lock()
executor = ThreadPoolExecutor(max_workers=8)


def client_ip():
    forwarded = request.headers.get("X-Client-IP", "")
    if forwarded and valid_key(request.headers.get("X-API-Key", "")):
        try:
            return str(ipaddress.ip_address(forwarded.strip()))
        except ValueError:
            pass
    return request.remote_addr or "unknown"


def over_limit(bucket, ip, limit, window=60.0):
    now = time.monotonic()
    with state_lock:
        q = bucket[ip]
        while q and now - q[0] > window:
            q.popleft()
        if len(q) >= limit:
            return True
        q.append(now)
        if len(bucket) > 5000:
            for key in [k for k, v in bucket.items() if not v or now - v[-1] > window]:
                bucket.pop(key, None)
    return False


def blocked_by_failures(ip):
    now = time.monotonic()
    with state_lock:
        q = fails[ip]
        while q and now - q[0] > 60.0:
            q.popleft()
        return len(q) >= AUTH_FAIL_LIMIT


def record_failure(ip):
    with state_lock:
        fails[ip].append(time.monotonic())


def valid_key(candidate):
    if not candidate or not API_KEYS:
        return False
    ok = False
    for key in API_KEYS:
        if hmac.compare_digest(candidate.encode("utf-8"), key.encode("utf-8")):
            ok = True
    return ok


def require_key(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        ip = client_ip()
        if blocked_by_failures(ip):
            return jsonify(error="too_many_attempts"), 429
        candidate = request.headers.get("X-API-Key", "")
        if len(candidate) > 128 or not valid_key(candidate):
            record_failure(ip)
            return jsonify(error="invalid_api_key"), 401
        return view(*args, **kwargs)

    return wrapper


@app.before_request
def guard():
    if request.method == "OPTIONS":
        return None
    if over_limit(hits, client_ip(), RATE_LIMIT):
        return jsonify(error="rate_limited"), 429
    if request.method == "POST" and not request.is_json:
        return jsonify(error="json_required"), 415
    return None


@app.after_request
def secure(response):
    origin = request.headers.get("Origin", "").rstrip("/")
    if origin and origin in ALLOWED_ORIGINS:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, X-API-Key, X-Client-IP"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Max-Age"] = "600"
        response.headers["Vary"] = "Origin"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cross-Origin-Resource-Policy"] = "same-site"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    response.headers.pop("Server", None)
    return response


def tcp_latency(host, port=443, timeout=2.5):
    start = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=timeout):
            pass
    except OSError:
        return None
    return round((time.perf_counter() - start) * 1000, 1)


def measure_region(region):
    samples = [tcp_latency(region["host"]) for _ in range(3)]
    good = [s for s in samples if s is not None]
    if not good:
        return {"id": region["id"], "name": region["name"], "country": region["country"], "latency_ms": None, "status": "unreachable"}
    return {
        "id": region["id"],
        "name": region["name"],
        "country": region["country"],
        "latency_ms": round(min(good), 1),
        "status": "ok",
    }


def measure_all_regions():
    with cache_lock:
        if region_cache["data"] and time.monotonic() - region_cache["at"] < 30:
            return region_cache["data"]
    results = list(executor.map(measure_region, REGIONS))
    results.sort(key=lambda r: (r["latency_ms"] is None, r["latency_ms"] or 0))
    with cache_lock:
        region_cache["data"] = results
        region_cache["at"] = time.monotonic()
    return results


def grade(ping, jitter, loss):
    penalty = ping + jitter * 2 + loss * 8
    if penalty <= 60:
        return "S", "Excellent"
    if penalty <= 100:
        return "A", "Great"
    if penalty <= 160:
        return "B", "Good"
    if penalty <= 250:
        return "C", "Playable"
    return "D", "Poor"


def build_tips(game, connection, ping, jitter, loss):
    tips = []
    if connection == "wifi":
        tips.append("Move closer to your router or use the 5 GHz band to cut jitter.")
    if connection == "mobile":
        tips.append("Switch to Wi-Fi or a stronger 4G/5G signal; mobile data adds variable delay.")
    if connection == "ethernet":
        tips.append("Wired connection detected. Keep other devices from saturating your bandwidth.")
    if loss > 0:
        tips.append("Packet loss detected. Restart your router and pause background downloads or streaming.")
    if jitter > 25:
        tips.append("High jitter. Close background apps and disable auto-updates while gaming.")
    if ping > game["ideal_ping"]:
        tips.append("Your latency is above the ideal for " + game["name"] + ". Pick the lowest-latency server region in game settings.")
    if game["sensitivity"] == "high":
        tips.append("This game is latency-sensitive. Aim for under " + str(game["ideal_ping"]) + " ms for the best experience.")
    if not tips:
        tips.append("Your connection is in great shape for this game. No changes needed.")
    return tips


@app.get("/api/health")
def health():
    return jsonify(status="ok", time=int(time.time() * 1000))


@app.get("/api/ping")
@require_key
def ping():
    return jsonify(t=int(time.time() * 1000))


@app.get("/api/verify")
@require_key
def verify():
    return jsonify(valid=True)


@app.get("/api/games")
@require_key
def games():
    return jsonify(games=GAMES)


@app.get("/api/regions")
@require_key
def regions():
    return jsonify(regions=measure_all_regions(), measured_from="api-server")


@app.post("/api/analyze")
@require_key
def analyze():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="invalid_body"), 400
    game_id = body.get("game")
    connection = body.get("connection")
    if game_id not in GAME_IDS:
        return jsonify(error="invalid_game"), 400
    if connection not in CONNECTIONS:
        return jsonify(error="invalid_connection"), 400
    try:
        ping_ms = float(body.get("ping_ms"))
        jitter_ms = float(body.get("jitter_ms"))
        loss_pct = float(body.get("loss_pct"))
    except (TypeError, ValueError):
        return jsonify(error="invalid_metrics"), 400
    if not (0 <= ping_ms <= 10000 and 0 <= jitter_ms <= 10000 and 0 <= loss_pct <= 100):
        return jsonify(error="metrics_out_of_range"), 400
    game = GAME_INDEX[game_id]
    letter, label = grade(ping_ms, jitter_ms, loss_pct)
    reachable = [r for r in measure_all_regions() if r["latency_ms"] is not None]
    best = reachable[0] if reachable else None
    score = max(0, min(100, round(100 - (ping_ms + jitter_ms * 2 + loss_pct * 8) / 3.5)))
    return jsonify(
        game=game["name"],
        grade=letter,
        label=label,
        score=score,
        ideal_ping=game["ideal_ping"],
        meets_ideal=ping_ms <= game["ideal_ping"],
        recommended_region=best,
        tips=build_tips(game, connection, ping_ms, jitter_ms, loss_pct),
    )


@app.errorhandler(404)
def not_found(_):
    return jsonify(error="not_found"), 404


@app.errorhandler(405)
def not_allowed(_):
    return jsonify(error="method_not_allowed"), 405


@app.errorhandler(413)
def too_large(_):
    return jsonify(error="payload_too_large"), 413


@app.errorhandler(500)
def server_error(_):
    return jsonify(error="server_error"), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", "5000")), debug=False)
