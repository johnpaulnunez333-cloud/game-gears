(function () {
  "use strict";

  var React = window.React;
  var ReactDOM = window.ReactDOM;
  var h = React.createElement;
  var useState = React.useState;
  var useEffect = React.useEffect;
  var useRef = React.useRef;

  var API_URL = String(window.GAME_GEARS_CONFIG.API_URL).replace(/\/+$/, "");
  var KEY_STORE = "gg_api_key";

  function getKey() {
    try {
      return sessionStorage.getItem(KEY_STORE) || "";
    } catch (e) {
      return "";
    }
  }

  function setKey(value) {
    try {
      if (value) sessionStorage.setItem(KEY_STORE, value);
      else sessionStorage.removeItem(KEY_STORE);
    } catch (e) {
      return;
    }
  }

  function ApiError(code, status) {
    this.code = code;
    this.status = status;
  }

  var ERROR_TEXT = {
    invalid_api_key: "That API key is not valid.",
    too_many_attempts: "Too many failed attempts. Wait a minute and try again.",
    rate_limited: "Slow down a little. Try again in a moment.",
    network: "Cannot reach the Game Gears server. The free server may be waking up, try again in about 30 seconds.",
    timeout: "The server took too long to respond. Try again.",
    server_error: "Something went wrong on the server."
  };

  function messageFor(err) {
    if (err && err.code && ERROR_TEXT[err.code]) return ERROR_TEXT[err.code];
    return "Something went wrong. Please try again.";
  }

  function request(path, options, keyOverride, timeoutMs) {
    var opts = options || {};
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, timeoutMs || 45000);
    var headers = { "X-API-Key": keyOverride !== undefined ? keyOverride : getKey() };
    if (opts.body) headers["Content-Type"] = "application/json";
    return fetch(API_URL + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    })
      .then(function (res) {
        return res
          .json()
          .catch(function () {
            return {};
          })
          .then(function (data) {
            if (!res.ok) throw new ApiError(data.error || "server_error", res.status);
            return data;
          });
      })
      .catch(function (err) {
        if (err instanceof ApiError) throw err;
        if (err && err.name === "AbortError") throw new ApiError("timeout", 0);
        throw new ApiError("network", 0);
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  function colorFor(score) {
    if (score >= 75) return "#3ddc97";
    if (score >= 50) return "#ffb020";
    return "#ff5d5d";
  }

  function latencyColor(ms) {
    if (ms === null || ms === undefined) return "#5d6678";
    if (ms <= 80) return "#3ddc97";
    if (ms <= 180) return "#ffb020";
    return "#ff5d5d";
  }

  function GearIcon(props) {
    return h(
      "svg",
      { viewBox: "0 0 64 64", className: props.spin ? "gear-spin" : "", width: props.size || 30, height: props.size || 30, "aria-hidden": "true" },
      h(
        "g",
        { fill: "none", stroke: "#ffb020", strokeWidth: 5, strokeLinecap: "round", strokeLinejoin: "round" },
        h("circle", { cx: 32, cy: 32, r: 10 }),
        h("path", { d: "M32 8v8M32 48v8M8 32h8M48 32h8M15 15l6 6M43 43l6 6M49 15l-6 6M21 43l-6 6" })
      )
    );
  }

  function Brand() {
    return h("div", { className: "gg-brand" }, h(GearIcon, {}), h("span", null, "Game ", h("em", null, "Gears")));
  }

  function Login(props) {
    var _k = useState("");
    var _b = useState(false);
    var _e = useState("");
    var key = _k[0];
    var busy = _b[0];
    var error = _e[0];

    function submit(ev) {
      ev.preventDefault();
      var value = key.trim();
      if (!value || busy) return;
      _b[1](true);
      _e[1]("");
      request("/api/verify", {}, value, 60000)
        .then(function () {
          setKey(value);
          props.onLogin();
        })
        .catch(function (err) {
          _e[1](messageFor(err));
        })
        .finally(function () {
          _b[1](false);
        });
    }

    return h(
      "div",
      { className: "login-wrap" },
      h(
        "form",
        { className: "gg-card login-card", onSubmit: submit, autoComplete: "off" },
        h("div", { className: "mb-4" }, h(Brand)),
        h("h2", null, "Enter your API key"),
        h("label", { className: "form-label", htmlFor: "apikey" }, "API key"),
        h("input", {
          id: "apikey",
          className: "form-control mono mb-3",
          type: "password",
          value: key,
          maxLength: 128,
          placeholder: "Paste your key",
          autoComplete: "off",
          spellCheck: false,
          onChange: function (ev) {
            _k[1](ev.target.value);
          }
        }),
        error ? h("div", { className: "alert-gg mb-3", role: "alert" }, error) : null,
        h("button", { className: "btn btn-gg w-100", type: "submit", disabled: busy || !key.trim() }, busy ? "Checking..." : "Unlock"),
        h("p", { className: "text-muted-gg small mt-3 mb-0" }, "Your key stays in this browser tab only and is cleared when you close it.")
      )
    );
  }

  function Gauge(props) {
    var radius = 90;
    var circumference = 2 * Math.PI * radius;
    var value = props.score === null ? 0 : props.score;
    var offset = circumference * (1 - value / 100);
    var color = props.score === null ? "#272d38" : colorFor(props.score);
    return h(
      "div",
      { className: "gauge" },
      h(
        "svg",
        { viewBox: "0 0 220 220", "aria-hidden": "true" },
        h("circle", { className: "gauge-track", cx: 110, cy: 110, r: radius }),
        h("circle", {
          className: "gauge-bar",
          cx: 110,
          cy: 110,
          r: radius,
          stroke: color,
          strokeDasharray: circumference,
          strokeDashoffset: offset
        })
      ),
      h(
        "div",
        { className: "gauge-center" },
        props.busy
          ? h(GearIcon, { spin: true, size: 64 })
          : h("div", { className: "gauge-score mono" }, props.score === null ? "--" : props.score),
        h("div", { className: "gauge-label" }, props.busy ? "Scanning" : props.label || "Connection score")
      )
    );
  }

  function Metric(props) {
    return h(
      "div",
      { className: "metric" },
      h("div", { className: "v mono" }, props.value, h("small", { className: "text-muted-gg fs-6 ms-1" }, props.unit)),
      h("div", { className: "k" }, props.label)
    );
  }

  function runPings(count) {
    var samples = [];
    var failed = 0;
    var chain = Promise.resolve();
    for (var i = 0; i < count; i++) {
      chain = chain.then(function () {
        var start = performance.now();
        return request("/api/ping", {}, undefined, 8000)
          .then(function () {
            samples.push(performance.now() - start);
          })
          .catch(function (err) {
            if (err && err.status === 401) throw err;
            failed++;
          });
      });
    }
    return chain.then(function () {
      if (!samples.length) throw new ApiError("network", 0);
      var sorted = samples.slice().sort(function (a, b) {
        return a - b;
      });
      var trimmed = sorted.length > 4 ? sorted.slice(0, sorted.length - 1) : sorted;
      var avg =
        trimmed.reduce(function (s, n) {
          return s + n;
        }, 0) / trimmed.length;
      var diffs = 0;
      for (var j = 1; j < samples.length; j++) diffs += Math.abs(samples[j] - samples[j - 1]);
      var jitter = samples.length > 1 ? diffs / (samples.length - 1) : 0;
      return {
        ping_ms: Math.round(avg * 10) / 10,
        jitter_ms: Math.round(jitter * 10) / 10,
        loss_pct: Math.round((failed / count) * 1000) / 10
      };
    });
  }

  function BoostPage(props) {
    var _g = useState(props.games);
    var _game = useState(props.selected || (props.games[0] && props.games[0].id) || "");
    var _conn = useState("wifi");
    var _busy = useState(false);
    var _res = useState(null);
    var _m = useState(null);
    var _err = useState("");
    var game = _game[0];
    var conn = _conn[0];
    var busy = _busy[0];
    var result = _res[0];
    var metrics = _m[0];
    var error = _err[0];

    useEffect(
      function () {
        if (props.selected) _game[1](props.selected);
      },
      [props.selected]
    );

    function scan() {
      if (busy || !game) return;
      _busy[1](true);
      _err[1]("");
      _res[1](null);
      _m[1](null);
      runPings(10)
        .then(function (m) {
          _m[1](m);
          return request("/api/analyze", {
            method: "POST",
            body: { game: game, connection: conn, ping_ms: m.ping_ms, jitter_ms: m.jitter_ms, loss_pct: m.loss_pct }
          });
        })
        .then(function (data) {
          _res[1](data);
        })
        .catch(function (err) {
          if (err && err.status === 401) {
            props.onLogout();
            return;
          }
          _err[1](messageFor(err));
        })
        .finally(function () {
          _busy[1](false);
        });
    }

    return h(
      "div",
      { className: "row g-4" },
      h(
        "div",
        { className: "col-lg-5" },
        h(
          "div",
          { className: "gg-card h-100" },
          h("h2", null, "Boost scan"),
          h("label", { className: "form-label", htmlFor: "game" }, "Game"),
          h(
            "select",
            {
              id: "game",
              className: "form-select mb-3",
              value: game,
              onChange: function (ev) {
                _game[1](ev.target.value);
              }
            },
            _g[0].map(function (g) {
              return h("option", { key: g.id, value: g.id }, g.name);
            })
          ),
          h("label", { className: "form-label", htmlFor: "conn" }, "Connection"),
          h(
            "select",
            {
              id: "conn",
              className: "form-select mb-4",
              value: conn,
              onChange: function (ev) {
                _conn[1](ev.target.value);
              }
            },
            h("option", { value: "wifi" }, "Wi-Fi"),
            h("option", { value: "mobile" }, "Mobile data"),
            h("option", { value: "ethernet" }, "Wired / Ethernet")
          ),
          h("button", { className: "btn btn-gg w-100", onClick: scan, disabled: busy || !game }, busy ? "Scanning..." : "Run boost scan"),
          error ? h("div", { className: "alert-gg mt-3", role: "alert" }, error) : null,
          h("p", { className: "text-muted-gg small mt-3 mb-0" }, "Sends 10 timed requests to the Game Gears server and grades your connection for the selected game.")
        )
      ),
      h(
        "div",
        { className: "col-lg-7" },
        h(
          "div",
          { className: "gg-card h-100" },
          h("h2", null, "Results"),
          h(Gauge, { score: result ? result.score : null, busy: busy, label: result ? result.label : null }),
          metrics
            ? h(
                "div",
                { className: "row g-2 mt-3" },
                h("div", { className: "col-4" }, h(Metric, { label: "Latency", value: metrics.ping_ms, unit: "ms" })),
                h("div", { className: "col-4" }, h(Metric, { label: "Jitter", value: metrics.jitter_ms, unit: "ms" })),
                h("div", { className: "col-4" }, h(Metric, { label: "Loss", value: metrics.loss_pct, unit: "%" }))
              )
            : null,
          result
            ? h(
                "div",
                { className: "mt-4" },
                h(
                  "div",
                  { className: "d-flex align-items-center gap-3 mb-3" },
                  h("span", { className: "grade" }, result.grade),
                  h(
                    "div",
                    null,
                    h("div", { className: "fw-bold" }, result.game),
                    h(
                      "div",
                      { className: "text-muted-gg small" },
                      "Ideal latency under ",
                      result.ideal_ping,
                      " ms",
                      result.recommended_region ? " · Best region: " + result.recommended_region.name : ""
                    )
                  )
                ),
                result.tips.map(function (t, i) {
                  return h("div", { className: "tip", key: i }, h("i"), h("div", null, t));
                })
              )
            : !busy
              ? h("p", { className: "text-muted-gg text-center mt-4 mb-0" }, "Run a scan to see your score and tips.")
              : null
        )
      )
    );
  }

  function sensitivityChip(s) {
    var cls = s === "high" ? "hot" : s === "medium" ? "mid" : "low";
    var text = s === "high" ? "Lag sensitive" : s === "medium" ? "Moderate" : "Forgiving";
    return h("span", { className: "chip " + cls }, text);
  }

  function GamesPage(props) {
    var _q = useState("");
    var q = _q[0].trim().toLowerCase();
    var list = props.games.filter(function (g) {
      return !q || g.name.toLowerCase().indexOf(q) !== -1 || g.genre.toLowerCase().indexOf(q) !== -1;
    });
    return h(
      "div",
      { className: "gg-card" },
      h("h2", null, "Game library"),
      h("input", {
        className: "form-control mb-3",
        type: "search",
        placeholder: "Search games",
        maxLength: 40,
        value: _q[0],
        "aria-label": "Search games",
        onChange: function (ev) {
          _q[1](ev.target.value);
        }
      }),
      h(
        "div",
        { className: "d-grid gap-2" },
        list.length
          ? list.map(function (g) {
              return h(
                "div",
                { className: "game-row", key: g.id },
                h("div", { className: "game-badge" }, g.name.charAt(0)),
                h(
                  "div",
                  { className: "flex-grow-1" },
                  h("div", { className: "fw-bold" }, g.name),
                  h(
                    "div",
                    { className: "d-flex flex-wrap gap-2 mt-1" },
                    h("span", { className: "chip" }, g.genre),
                    h("span", { className: "chip mono" }, g.protocol),
                    h("span", { className: "chip mono" }, "≤ " + g.ideal_ping + " ms"),
                    sensitivityChip(g.sensitivity)
                  )
                ),
                h(
                  "button",
                  {
                    className: "btn-ghost",
                    onClick: function () {
                      props.onPick(g.id);
                    }
                  },
                  "Scan"
                )
              );
            })
          : h("p", { className: "text-muted-gg mb-0" }, "No games match your search.")
      )
    );
  }

  function ServersPage(props) {
    var _r = useState(null);
    var _b = useState(true);
    var _e = useState("");
    var alive = useRef(true);

    function load() {
      _b[1](true);
      _e[1]("");
      request("/api/regions")
        .then(function (data) {
          if (alive.current) _r[1](data.regions);
        })
        .catch(function (err) {
          if (err && err.status === 401) {
            props.onLogout();
            return;
          }
          if (alive.current) _e[1](messageFor(err));
        })
        .finally(function () {
          if (alive.current) _b[1](false);
        });
    }

    useEffect(function () {
      alive.current = true;
      load();
      return function () {
        alive.current = false;
      };
    }, []);

    var regions = _r[0];
    var max = 300;

    return h(
      "div",
      { className: "gg-card" },
      h(
        "div",
        { className: "d-flex justify-content-between align-items-center mb-2" },
        h("h2", { className: "mb-0" }, "Server regions"),
        h("button", { className: "btn-ghost", onClick: load, disabled: _b[0] }, _b[0] ? "Testing..." : "Retest")
      ),
      h("p", { className: "text-muted-gg small" }, "Live connection tests from the Game Gears server to major game hosting regions. Lower is better."),
      _e[0] ? h("div", { className: "alert-gg", role: "alert" }, _e[0]) : null,
      _b[0] && !regions ? h("div", { className: "text-center py-4" }, h(GearIcon, { spin: true, size: 48 })) : null,
      regions
        ? regions.map(function (r) {
            var width = r.latency_ms === null ? 0 : Math.max(4, Math.min(100, (r.latency_ms / max) * 100));
            return h(
              "div",
              { className: "region-row", key: r.id },
              h("div", { className: "fw-semibold" }, r.name),
              h("div", { className: "region-bar" }, h("div", { style: { width: width + "%", background: latencyColor(r.latency_ms) } })),
              h("div", { className: "mono text-end" }, r.latency_ms === null ? "n/a" : r.latency_ms + " ms")
            );
          })
        : null
    );
  }

  function App() {
    var _auth = useState(!!getKey());
    var _tab = useState("boost");
    var _games = useState(null);
    var _pick = useState("");
    var _err = useState("");

    function logout() {
      setKey("");
      _games[1](null);
      _auth[1](false);
    }

    useEffect(
      function () {
        if (!_auth[0] || _games[0]) return;
        var live = true;
        request("/api/games")
          .then(function (data) {
            if (live) _games[1](data.games);
          })
          .catch(function (err) {
            if (!live) return;
            if (err && err.status === 401) {
              logout();
              return;
            }
            _err[1](messageFor(err));
          });
        return function () {
          live = false;
        };
      },
      [_auth[0]]
    );

    if (!_auth[0]) {
      return h(Login, {
        onLogin: function () {
          _err[1]("");
          _auth[1](true);
        }
      });
    }

    var tabs = [
      ["boost", "Boost"],
      ["games", "Games"],
      ["servers", "Servers"]
    ];

    var body;
    if (_err[0]) {
      body = h("div", { className: "alert-gg", role: "alert" }, _err[0]);
    } else if (!_games[0]) {
      body = h("div", { className: "text-center py-5" }, h(GearIcon, { spin: true, size: 56 }));
    } else if (_tab[0] === "boost") {
      body = h(BoostPage, { games: _games[0], selected: _pick[0], onLogout: logout });
    } else if (_tab[0] === "games") {
      body = h(GamesPage, {
        games: _games[0],
        onPick: function (id) {
          _pick[1](id);
          _tab[1]("boost");
        }
      });
    } else {
      body = h(ServersPage, { onLogout: logout });
    }

    return h(
      "div",
      null,
      h(
        "header",
        { className: "gg-nav" },
        h(
          "div",
          { className: "container d-flex align-items-center justify-content-between py-2 flex-wrap gap-2" },
          h(Brand),
          h(
            "nav",
            { className: "gg-tabs", "aria-label": "Main" },
            tabs.map(function (t) {
              return h(
                "button",
                {
                  key: t[0],
                  className: "gg-tab" + (_tab[0] === t[0] ? " active" : ""),
                  onClick: function () {
                    _tab[1](t[0]);
                  }
                },
                t[1]
              );
            })
          ),
          h("button", { className: "btn-ghost", onClick: logout }, "Lock")
        )
      ),
      h("main", { className: "container py-4" }, body)
    );
  }

  ReactDOM.createRoot(document.getElementById("root")).render(h(App));
})();
