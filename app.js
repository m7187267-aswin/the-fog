/**
 * app.js — PathShift RealWorld (Automated + Accessible for Everyone)
 *
 * Key Upgrades:
 *  - Multi-stage AUTO location (High-accuracy GPS -> IP fallback -> Draggable Blue Pin)
 *  - Exact accuracy indicator (±m) so wrong Wi-Fi laptop location is transparent & 1-drag fixable
 *  - Nominatim search biased toward user's current region
 *  - 1-Tap REAL nearest Hospital / Bus / Petrol / Police (Overpass + Nominatim fallback)
 *  - Voice Search (Mic) + Voice Guidance (EN / தமிழ்)
 *  - Traffic-Light Safety Status Bar (Safe / Caution / Danger)
 *  - Auto weather/visibility polling every 2 minutes
 *  - Seamless Offline Dijkstra fallback if internet stops
 */

(function () {
  const HAZARDS_KEY = "pathshift_realworld_hazards_v3";
  const LOGS_KEY = "pathshift_realworld_logs_v3";
  const FAMILY_KEY = "pathshift_family_contact_v1";
  const HOME_SPOT_KEY = "pathshift_saved_start_v1";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const LANG_LOCALES = { en: "en-IN", ta: "ta-IN", hi: "hi-IN", te: "te-IN", ml: "ml-IN" };
  const liveChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pathshift_hazards_live") : null;

  const PRESETS = {
    chennai:    { from: { name: "Chennai Central", lat: 13.0827, lon: 80.2755 }, to: { name: "Velachery, Chennai", lat: 12.9756, lon: 80.2207 } },
    coimbatore: { from: { name: "Gandhipuram, Coimbatore", lat: 11.0168, lon: 76.9558 }, to: { name: "Coimbatore Airport", lat: 11.0300, lon: 77.0434 } },
    madurai:    { from: { name: "Madurai Junction", lat: 9.9195, lon: 78.1100 }, to: { name: "Mattuthavani, Madurai", lat: 9.9467, lon: 78.1566 } },
    bengaluru:  { from: { name: "Majestic, Bengaluru", lat: 12.9767, lon: 77.5713 }, to: { name: "Electronic City", lat: 12.8456, lon: 77.6603 } }
  };

  const HAZARD_META = {
    fog:      { label: "Fog",        emoji: "🌫️", color: "#cbd5e1", radius: 750, penalty: 38 },
    flood:    { label: "Flood",      emoji: "🌊", color: "#38bdf8", radius: 650, penalty: 65 },
    block:    { label: "Road Block", emoji: "🚧", color: "#ef4444", radius: 500, penalty: 95 },
    accident: { label: "Accident",   emoji: "⚠️", color: "#f59e0b", radius: 450, penalty: 55 }
  };

  const NEARBY_META = {
    hospital:     { label: "Hospital",     query: "hospital",       amenity: "hospital" },
    bus_station:  { label: "Bus / Rail",   query: "bus station",    amenity: "bus_station" },
    fuel:         { label: "Petrol",       query: "petrol pump",    amenity: "fuel" },
    police:       { label: "Police",       query: "police station", amenity: "police" },
    pharmacy:     { label: "Pharmacy",     query: "pharmacy",       amenity: "pharmacy" },
    fire_station: { label: "Fire Station", query: "fire station",   amenity: "fire_station" },
    shelter:      { label: "Shelter",      query: "school",         amenity: "shelter" }
  };

  const WEATHER_CODES = {
    0: ["☀️", "Clear sky"], 1: ["🌤️", "Mostly clear"], 2: ["⛅", "Partly cloudy"],
    3: ["☁️", "Overcast"], 45: ["🌫️", "Dense fog"], 48: ["🌫️", "Rime fog"],
    51: ["🌦️", "Light drizzle"], 53: ["🌦️", "Drizzle"], 55: ["🌧️", "Heavy drizzle"],
    61: ["🌧️", "Light rain"], 63: ["🌧️", "Rain"], 65: ["⛈️", "Heavy rain"],
    80: ["🌦️", "Showers"], 81: ["🌧️", "Heavy showers"], 95: ["⛈️", "Thunderstorm"]
  };

  const state = {
    lang: "en",
    voiceEnabled: true,
    travelMode: "driving",
    priority: "balanced",
    from: { ...PRESETS.chennai.from },
    to: null,
    routes: [],
    activeRouteIdx: 0,
    lastRouteId: "",
    pivotsCount: 0,
    hazards: loadJson(HAZARDS_KEY, []),
    logs: loadJson(LOGS_KEY, []),
    pendingHazardType: null,
    pinStartMode: false,
    simFogActive: false,
    weather: null,
    isOfflineMode: false,
    offlineFog: false,
    map: null,
    tileLayer: null,
    darkMap: false,
    installPrompt: null,
    routeLayerGroup: null,
    markerLayerGroup: null,
    hazardLayerGroup: null,
    tripLayerGroup: null,
    routeWeatherLayerGroup: null,
    autoTimer: null,
    trip: { running: false, paused: false, progress: 0, rafId: null, lastTs: null, lastStepIdx: -1, marker: null },
    camStream: null,
    batteryPct: null,
    family: loadJson(FAMILY_KEY, { name: "", phone: "" })
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    netDot: $("netDot"), netText: $("netText"),
    langSelect: $("langSelect"), btnEasyBig: $("btnEasyBig"), btnMapTheme: $("btnMapTheme"), btnInstallApp: $("btnInstallApp"), btnVoice: $("btnVoice"), btnVoiceLabel: $("btnVoiceLabel"),
    btnShare: $("btnShare"), btnSimFog: $("btnSimFog"), btnSimFogLabel: $("btnSimFogLabel"),
    safetyBanner: $("safetyBanner"), safetyBannerText: $("safetyBannerText"),
    btnReadGuide: $("btnReadGuide"), btnReadGuide2: $("btnReadGuide2"),
    globalAlert: $("globalAlert"), globalAlertText: $("globalAlertText"), btnDismissAlert: $("btnDismissAlert"),
    gpsStatusBadge: $("gpsStatusBadge"), gpsAccuracyNote: $("gpsAccuracyNote"),
    fromInput: $("fromInput"), toInput: $("toInput"),
    fromSuggestions: $("fromSuggestions"), toSuggestions: $("toSuggestions"),
    btnGps: $("btnGps"), btnPinExact: $("btnPinExact"), btnSwap: $("btnSwap"), btnMicTo: $("btnMicTo"),
    btnFindRoute: $("btnFindRoute"), travelModeGroup: $("travelModeGroup"), priorityGroup: $("priorityGroup"),
    btnRefreshWeather: $("btnRefreshWeather"),
    weatherIcon: $("weatherIcon"), weatherTemp: $("weatherTemp"), weatherCond: $("weatherCond"),
    weatherVis: $("weatherVis"), weatherWind: $("weatherWind"), weatherRain: $("weatherRain"),
    predictStatus: $("predictStatus"), predictGrid: $("predictGrid"),
    hazardPalette: $("hazardPalette"), btnCancelHazard: $("btnCancelHazard"),
    mapModeTag: $("mapModeTag"), activeRouteSummary: $("activeRouteSummary"),
    realMap: $("realMap"), fogVisualOverlay: $("fogVisualOverlay"),
    offlineFallbackPanel: $("offlineFallbackPanel"), offlineSvg: $("offlineSvg"),
    btnRetryOnline: $("btnRetryOnline"), mapSpinner: $("mapSpinner"), spinnerText: $("spinnerText"),
    kpiDistance: $("kpiDistance"), kpiDistanceSub: $("kpiDistanceSub"),
    kpiEta: $("kpiEta"), kpiEtaSub: $("kpiEtaSub"),
    kpiVisibility: $("kpiVisibility"), kpiVisibilitySub: $("kpiVisibilitySub"),
    kpiSafety: $("kpiSafety"), kpiSafetySub: $("kpiSafetySub"),
    kpiHazards: $("kpiHazards"), kpiPivotsSub: $("kpiPivotsSub"),
    routeCards: $("routeCards"), stepsCount: $("stepsCount"), stepsList: $("stepsList"),
    activeHazardsList: $("activeHazardsList"), logList: $("logList"),
    btnClearHazards: $("btnClearHazards"), btnExportLog: $("btnExportLog"),
    problemInput: $("problemInput"), btnMicProblem: $("btnMicProblem"),
    btnSolveProblem: $("btnSolveProblem"), solverResult: $("solverResult"),
    solverChips: $("solverChips"),
    btnStartTrip: $("btnStartTrip"), btnPauseTrip: $("btnPauseTrip"), btnStopTrip: $("btnStopTrip"),
    tripProgressTrack: $("tripProgressTrack"), tripProgressFill: $("tripProgressFill"), tripLiveTag: $("tripLiveTag"),
    routeWeatherStrip: $("routeWeatherStrip"), rwSummary: $("rwSummary"), rwGrid: $("rwGrid"),
    batteryBadge: $("batteryBadge"), familyName: $("familyName"), familyPhone: $("familyPhone"),
    btnSaveFamily: $("btnSaveFamily"), btnSendSos: $("btnSendSos"), btnSendSafe: $("btnSendSafe"),
    btnStartCam: $("btnStartCam"), photoUpload: $("photoUpload"), camWrap: $("camWrap"), camCheckMode: $("camCheckMode"),
    camVideo: $("camVideo"), btnAnalyzeFrame: $("btnAnalyzeFrame"), hazeCanvas: $("hazeCanvas"), hazeResult: $("hazeResult"),
    toast: $("toast")
  };

  let toastTimer = null;
  let searchTimers = { from: null, to: null };

  // ---------- Helpers ----------
  function t(key, vars = {}) {
    const dict = window.PATHSHIFT_I18N[state.lang] || window.PATHSHIFT_I18N.en;
    let str = dict[key] || window.PATHSHIFT_I18N.en[key] || key;
    Object.entries(vars).forEach(([k, v]) => { str = str.replace(`{${k}}`, v); });
    return str;
  }

  function loadJson(k, fb) { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch (_) { return fb; } }
  function saveJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  }

  function showToast(msg, ms = 3400) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
  }

  function showGlobalAlert(msg, warn = false) {
    els.globalAlertText.textContent = msg;
    els.globalAlert.className = warn ? "alert-strip alert-warn" : "alert-strip";
    els.globalAlert.hidden = false;
  }

  function speak(text) {
    if (!state.voiceEnabled || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LANG_LOCALES[state.lang] || "en-IN";
      u.rate = 0.96;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  function addLog(tag, message, kind = "info") {
    state.logs.unshift({
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      tag, message, kind
    });
    if (state.logs.length > 30) state.logs.pop();
    saveJson(LOGS_KEY, state.logs);
    renderLogs();
  }

  function showSpinner(show, text = "Finding safest route...") {
    els.mapSpinner.hidden = !show;
    els.spinnerText.textContent = text;
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const rad = (d) => (d * Math.PI) / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
              Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function evaluateRouteHazards(coords) {
    const step = Math.max(1, Math.floor(coords.length / 220));
    const hits = [];
    state.hazards.forEach((h) => {
      for (let i = 0; i < coords.length; i += step) {
        const [lon, lat] = coords[i];
        if (haversineMeters(lat, lon, h.lat, h.lon) <= h.radius) {
          hits.push(h);
          break;
        }
      }
    });
    return hits;
  }

  const HAZARD_TTL_MS = 2 * 60 * 60 * 1000; // Auto-expire old hazards after 2 hours

  function pruneExpiredHazards() {
    const now = Date.now();
    const before = state.hazards.length;
    state.hazards = state.hazards.filter((h) => !h.expiresAt || h.expiresAt > now);
    if (state.hazards.length !== before) {
      saveJson(HAZARDS_KEY, state.hazards);
      if (liveChannel) liveChannel.postMessage({ type: "hazards_sync", hazards: state.hazards });
    }
  }

  function fetchWithTimeout(url, options = {}, ms = 6000) {
    const attempt = () => {
      const ctrl = new AbortController();
      const id = setTimeout(() => ctrl.abort(), ms);
      return fetch(url, { ...options, signal: ctrl.signal }).finally(() => clearTimeout(id));
    };
    return attempt().catch(() => attempt());
  }

  function applyI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    els.btnVoiceLabel.textContent = state.voiceEnabled ? t("voiceOn") : t("voiceOff");
    els.btnSimFogLabel.textContent = state.simFogActive ? t("clearFog") : t("simulateFog");
    updateNetworkPill();
    updateSafetyBanner();
  }

  function updateNetworkPill() {
    if (state.isOfflineMode || !navigator.onLine) {
      els.netDot.className = "dot dot-offline";
      els.netText.textContent = t("offline");
      els.mapModeTag.textContent = "OFFLINE SAFE CORRIDOR";
    } else {
      els.netDot.className = "dot dot-online";
      els.netText.textContent = t("online");
      els.mapModeTag.textContent = "OPENSTREETMAP LIVE";
    }
  }

  function updateSafetyBanner() {
    const rt = state.routes[state.activeRouteIdx];
    const lowVis = state.simFogActive || (state.weather && state.weather.visKm < 2.0);
    const hitDanger = rt && rt.hazardHits.length > 0;

    els.safetyBanner.className = "safety-banner";
    if (hitDanger) {
      els.safetyBanner.classList.add("banner-danger");
      els.safetyBannerText.textContent = t("statusDanger");
    } else if (lowVis || state.hazards.length > 0) {
      els.safetyBanner.classList.add("banner-caution");
      els.safetyBannerText.textContent = t("statusCaution");
    } else {
      els.safetyBanner.classList.add("banner-safe");
      els.safetyBannerText.textContent = rt ? t("statusSafe") : t("statusLoading");
    }
  }

  // ---------- Multi-Stage Automated Location Engine ----------
  async function reverseGeocode(lat, lon) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`;
      const resp = await fetchWithTimeout(url, { headers: { "Accept-Language": state.lang === "ta" ? "ta,en" : "en" } }, 4500);
      const data = await resp.json();
      if (data && data.address) {
        const a = data.address;
        const local = a.suburb || a.neighbourhood || a.village || a.town || a.road || "";
        const city = a.city || a.state_district || a.county || a.state || "";
        const clean = [local, city].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(", ");
        if (clean) return clean;
      }
      if (data && data.display_name) {
        return data.display_name.split(",").slice(0, 2).join(", ");
      }
    } catch (_) {}
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }

  async function lookupIpLocation() {
    const providers = [
      async () => {
        const d = await (await fetchWithTimeout("https://ipwho.is/", {}, 3500)).json();
        if (d && d.success && typeof d.latitude === "number") return { lat: d.latitude, lon: d.longitude, city: d.city || "" };
        return null;
      },
      async () => {
        const d = await (await fetchWithTimeout("https://ipapi.co/json/", {}, 3500)).json();
        if (d && typeof d.latitude === "number") return { lat: d.latitude, lon: d.longitude, city: d.city || "" };
        return null;
      },
      async () => {
        const d = await (await fetchWithTimeout("https://freeipapi.com/api/json", {}, 3500)).json();
        if (d && typeof d.latitude === "number") return { lat: d.latitude, lon: d.longitude, city: d.cityName || "" };
        return null;
      }
    ];
    for (const fn of providers) {
      try {
        const res = await fn();
        if (res) return res;
      } catch (_) {}
    }
    return null;
  }

  function saveHomeSpot(loc) {
    saveJson(HOME_SPOT_KEY, { name: loc.name, lat: loc.lat, lon: loc.lon });
  }

  function setGpsBadge(text, note, tone = "") {
    els.gpsStatusBadge.textContent = text;
    els.gpsAccuracyNote.textContent = note;
    els.gpsAccuracyNote.className = "gps-accuracy-note " + tone;
  }

  async function autoDetectLocation(userInitiated = false) {
    if (state.isOfflineMode) return;
    // On auto-load, prefer user's last manually pinned exact spot (fixes wrong laptop Wi-Fi GPS forever!)
    if (!userInitiated) {
      const saved = loadJson(HOME_SPOT_KEY, null);
      if (saved && typeof saved.lat === "number" && typeof saved.lon === "number") {
        state.from = { ...saved };
        els.fromInput.value = saved.name;
        setGpsBadge("Saved Spot", "Using your exact saved location. Tap 📍 GPS to re-detect.", "good");
        if (state.map) state.map.setView([saved.lat, saved.lon], 14);
        renderMapLayers();
        fetchLiveWeather(saved.lat, saved.lon);
        updateSafetyBanner();
        return;
      }
    }
    if (userInitiated) showSpinner(true, "Finding your exact GPS location...");
    setGpsBadge("Locating...", "Checking device GPS...");

    const applyStart = async (lat, lon, badgeText, noteText, tone) => {
      const name = await reverseGeocode(lat, lon);
      state.from = { name, lat, lon };
      els.fromInput.value = name;
      setGpsBadge(badgeText, noteText, tone);
      if (state.map) {
        state.map.setView([lat, lon], tone === "good" ? 15 : 13);
      }
      renderMapLayers();
      fetchLiveWeather(lat, lon);
      if (state.to) {
        findSafeRoutes(true);
      } else {
        // Automatically load nearest Hospital as a helpful first live route on startup!
        els.activeRouteSummary.textContent = `Your spot: ${name} — tap any icon above!`;
        if (!userInitiated) addLog("AUTO GPS", `Detected location: ${name} (${badgeText}).`, tone === "good" ? "safe" : "warn");
        updateSafetyBanner();
      }
      showSpinner(false);
    };

    // Stage 1: Real Device GPS
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude: lat, longitude: lon, accuracy } = pos.coords;
          const acc = Math.round(accuracy || 0);
          if (acc > 0 && acc <= 150) {
            await applyStart(lat, lon, `GPS ±${acc}m`, `Exact GPS lock (±${acc}m). Drag blue pin anytime to fine-tune.`, "good");
          } else {
            await applyStart(lat, lon, `Approx ±${acc}m`, `Laptop Wi-Fi location (±${acc}m). Tap "Pin Exact Spot" or drag blue pin if off.`, "warn");
          }
          if (userInitiated) showToast("Location updated! Drag blue pin if needed.");
        },
        async () => {
          // Stage 2: Multi-provider IP Location Fallback (ipwho.is -> ipapi.co -> freeipapi.com)
          const ip = await lookupIpLocation();
          if (ip) {
            await applyStart(ip.lat, ip.lon, "Wi-Fi Approx", `ISP approximate area${ip.city ? " (" + ip.city + ")" : ""}. Drag the BLUE pin once to save your exact street!`, "warn");
            return;
          }
          // Stage 3: Safe default fallback
          setGpsBadge("Manual Pin", "GPS blocked. Tap 'Pin Exact Spot' or search your town above.", "warn");
          els.fromInput.value = state.from.name;
          renderMapLayers();
          fetchLiveWeather(state.from.lat, state.from.lon);
          showSpinner(false);
        },
        { enableHighAccuracy: true, timeout: 7500, maximumAge: 0 }
      );
    } else {
      setGpsBadge("Manual Pin", "GPS unavailable. Search your area or tap the map.", "warn");
      showSpinner(false);
    }
  }

  // ---------- Leaflet Real Map ----------
  function initRealMap() {
    if (!navigator.onLine || typeof window.L === "undefined") {
      activateOfflineFallback("Map or internet unavailable.");
      return false;
    }
    try {
      state.isOfflineMode = false;
      els.offlineFallbackPanel.hidden = true;
      els.realMap.hidden = false;

      if (!state.map) {
        state.map = L.map("realMap", { zoomControl: true }).setView([state.from.lat, state.from.lon], 12);
        state.tileLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "&copy; OpenStreetMap contributors"
        }).addTo(state.map);

        state.routeLayerGroup = L.layerGroup().addTo(state.map);
        state.hazardLayerGroup = L.layerGroup().addTo(state.map);
        state.routeWeatherLayerGroup = L.layerGroup().addTo(state.map);
        state.markerLayerGroup = L.layerGroup().addTo(state.map);
        state.tripLayerGroup = L.layerGroup().addTo(state.map);
        state.map.on("click", handleMapClick);
        setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 250);
      } else {
        state.map.invalidateSize();
      }
      updateNetworkPill();
      return true;
    } catch (_) {
      activateOfflineFallback("Live map failed to start.");
      return false;
    }
  }

  function activateOfflineFallback(reason) {
    state.isOfflineMode = true;
    els.offlineFallbackPanel.hidden = false;
    updateNetworkPill();
    showGlobalAlert(`${t("offlineFallbackTitle")}: ${reason}`, true);
    renderOfflineSvg();
    addLog("OFFLINE", "Auto-switched to offline safe corridor map.", "warn");
  }

  function renderOfflineSvg() {
    const svg = els.offlineSvg;
    if (!svg || !window.FOG_DATA || !window.FogRouter) return;
    svg.innerHTML = "";
    const data = window.FOG_DATA;
    const router = window.FogRouter;
    const nm = router.getNodeMap(data);
    const fs = { fog: state.offlineFog || state.simFogActive, roadBlock: state.offlineFog || state.simFogActive, offline: true, surge: false, manualBlockedEdges: new Set() };
    const route = router.runDijkstra(data, data.defaultStart, data.defaultEnd, fs, state.priority);
    const activeEdges = new Set(route ? route.edgeIds : []);
    const mapY = (y) => 30 + (y / 540) * 380;
    const el = (tag, attrs) => {
      const x = document.createElementNS(SVG_NS, tag);
      Object.entries(attrs).forEach(([k, v]) => x.setAttribute(k, v));
      return x;
    };
    data.edges.forEach((e) => {
      const a = nm[e.from], b = nm[e.to];
      const blocked = router.isEdgeBlocked(e, fs);
      const onPath = activeEdges.has(e.id);
      svg.appendChild(el("line", {
        x1: a.x, y1: mapY(a.y), x2: b.x, y2: mapY(b.y),
        stroke: blocked ? "#ef4444" : onPath ? "#22c55e" : "rgba(148,163,184,0.35)",
        "stroke-width": onPath ? 5.5 : blocked ? 4 : 2.5,
        "stroke-dasharray": blocked ? "7 5" : "none", "stroke-linecap": "round"
      }));
    });
    data.nodes.forEach((n) => {
      const isEnd = n.id === data.defaultStart || n.id === data.defaultEnd;
      svg.appendChild(el("circle", {
        cx: n.x, cy: mapY(n.y), r: isEnd ? 11 : 7,
        fill: n.id === data.defaultStart ? "#0ea5e9" : n.id === data.defaultEnd ? "#22c55e" : "#1e293b",
        stroke: "#e2e8f0", "stroke-width": 2
      }));
      const txt = el("text", { x: n.x, y: mapY(n.y) - 14, fill: "#e2e8f0", "font-size": 11, "font-weight": 600, "text-anchor": "middle" });
      txt.textContent = n.short;
      svg.appendChild(txt);
    });
    if (route) {
      els.kpiDistance.textContent = `${route.totalDist} km`;
      els.kpiEta.textContent = `${route.totalTime} min`;
      els.kpiVisibility.textContent = `${route.visibility}%`;
      els.kpiSafety.textContent = `${Math.max(0, 100 - route.avgRisk)}/100`;
      els.activeRouteSummary.textContent = `Offline Safe Path: ${router.formatPath(route.nodeIds, nm, true)}`;
    }
  }

  // ---------- Smart Nearby Place Search (1-Tap Icons!) ----------
  async function findNearestAndRoute(kindKey) {
    const info = NEARBY_META[kindKey];
    if (!info) return;
    if (state.isOfflineMode) {
      showToast("Offline mode — using safe corridor map.");
      return;
    }

    showSpinner(true, `Finding nearest ${info.label}...`);
    const { lat, lon } = state.from;

    // 1. Try Overpass API (real OpenStreetMap exact POIs within 6 km)
    try {
      const q = `[out:json][timeout:6];(node["amenity"="${info.amenity}"](around:6000,${lat},${lon});way["amenity"="${info.amenity}"](around:6000,${lat},${lon}););out center 8;`;
      const resp = await fetchWithTimeout("https://overpass-api.de/api/interpreter", {
        method: "POST",
        body: "data=" + encodeURIComponent(q)
      }, 6500);
      const json = await resp.json();
      if (json.elements && json.elements.length > 0) {
        let best = null, bestD = Infinity;
        json.elements.forEach((p) => {
          const pLat = p.lat ?? p.center?.lat;
          const pLon = p.lon ?? p.center?.lon;
          if (typeof pLat !== "number") return;
          const d = haversineMeters(lat, lon, pLat, pLon);
          if (d < bestD) {
            bestD = d;
            best = { name: p.tags?.name || `Nearest ${info.label}`, lat: pLat, lon: pLon };
          }
        });
        if (best) {
          state.to = best;
          els.toInput.value = best.name;
          addLog("NEARBY", `Auto-selected nearest ${info.label}: ${best.name} (${(bestD / 1000).toFixed(1)} km away).`, "safe");
          findSafeRoutes();
          return;
        }
      }
    } catch (_) { /* fall through to Nominatim */ }

    // 2. Reliable Fallback: Nominatim viewbox search near current spot
    try {
      const d = 0.08;
      const viewbox = `${lon - d},${lat + d},${lon + d},${lat - d}`;
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&bounded=1&viewbox=${viewbox}&q=${encodeURIComponent(info.query)}`;
      const resp = await fetchWithTimeout(url, {}, 5000);
      const list = await resp.json();
      if (list && list.length > 0) {
        const top = list[0];
        state.to = {
          name: top.display_name.split(",").slice(0, 2).join(", "),
          lat: parseFloat(top.lat),
          lon: parseFloat(top.lon)
        };
        els.toInput.value = state.to.name;
        addLog("NEARBY", `Found nearby ${info.label}: ${state.to.name}.`, "safe");
        findSafeRoutes();
        return;
      }
    } catch (_) {}

    showSpinner(false);
    showToast(`Could not auto-find nearby ${info.label}. Try typing or speaking it.`);
  }

  // ---------- Region-Biased Search Autocomplete ----------
  async function searchPlaces(query) {
    const { lat, lon } = state.from;
    const d = 0.6;
    const viewbox = `${lon - d},${lat + d},${lon + d},${lat - d}`;
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&viewbox=${viewbox}&q=${encodeURIComponent(query)}`;
    let resp = await fetchWithTimeout(url, { headers: { "Accept-Language": state.lang === "ta" ? "ta,en" : "en" } }, 5000);
    let results = await resp.json();
    // If empty, search worldwide without country restriction
    if (!results || results.length === 0) {
      resp = await fetchWithTimeout(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query)}`, {}, 5000);
      results = await resp.json();
    }
    return results || [];
  }

  function formatPlaceLabel(item) {
    const parts = (item.display_name || "").split(",").map((s) => s.trim()).filter(Boolean);
    const title = item.name || parts[0] || "Location";
    const desc = parts.slice(1, 5).join(", ") || parts.join(", ");
    const rawType = (item.type || item.class || "place").replace(/_/g, " ");
    return { title, desc, rawType };
  }

  function setupAutocomplete(inputEl, listEl, targetKey) {
    inputEl.addEventListener("input", () => {
      const q = inputEl.value.trim();
      clearTimeout(searchTimers[targetKey]);
      if (q.length < 2 || state.isOfflineMode) { listEl.hidden = true; return; }
      listEl.innerHTML = `<li style="color:#94a3b8;font-size:11px;">Searching "${escapeHtml(q)}"...</li>`;
      listEl.hidden = false;
      searchTimers[targetKey] = setTimeout(async () => {
        try {
          const results = await searchPlaces(q);
          listEl.innerHTML = "";
          if (!results.length) {
            listEl.innerHTML = `<li style="color:#fca5a5;font-size:11px;">No place found. Try adding district/city name.</li>`;
            return;
          }
          results.forEach((item) => {
            const { title, desc, rawType } = formatPlaceLabel(item);
            const li = document.createElement("li");
            li.innerHTML = `
              <div class="sug-top">
                <span class="sug-name">📍 ${escapeHtml(title)}</span>
                <span class="sug-type">${escapeHtml(rawType)}</span>
              </div>
              <span class="sug-desc">${escapeHtml(desc)}</span>`;
            li.addEventListener("click", () => {
              const label = desc ? `${title}, ${desc.split(",")[0]}` : title;
              state[targetKey] = {
                name: label,
                lat: parseFloat(item.lat),
                lon: parseFloat(item.lon)
              };
              inputEl.value = label;
              listEl.hidden = true;
              if (targetKey === "from") {
                saveHomeSpot(state.from);
                setGpsBadge("Saved Spot", `Start set: ${label}`, "good");
                if (state.map) state.map.setView([state.from.lat, state.from.lon], 13);
                fetchLiveWeather(state.from.lat, state.from.lon);
              }
              if (state.from && state.to) findSafeRoutes();
              else renderMapLayers();
            });
            listEl.appendChild(li);
          });
          listEl.hidden = false;
        } catch (_) { listEl.hidden = true; }
      }, 260);
    });
    document.addEventListener("click", (e) => {
      if (!inputEl.contains(e.target) && !listEl.contains(e.target)) listEl.hidden = true;
    });
  }

  // ---------- Voice Search (Mic for non-readers!) ----------
  function startVoiceSearch() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showToast(t("micNotSupported"));
      return;
    }
    const rec = new SR();
    rec.lang = LANG_LOCALES[state.lang] || "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    els.btnMicTo.classList.add("listening");
    showToast(t("micListening"), 4500);

    rec.onresult = async (e) => {
      const spoken = e.results[0][0].transcript;
      els.toInput.value = spoken;
      showToast(`Heard: "${spoken}"`);
      // Match simple keywords for non-readers
      const low = spoken.toLowerCase();
      if (low.includes("hospital") || low.includes("மருத்துவ") || low.includes("doctor")) {
        findNearestAndRoute("hospital");
      } else if (low.includes("police") || low.includes("போலீஸ்")) {
        findNearestAndRoute("police");
      } else if (low.includes("petrol") || low.includes("fuel") || low.includes("பெட்ரோல்")) {
        findNearestAndRoute("fuel");
      } else if (low.includes("bus") || low.includes("பஸ்") || low.includes("rail")) {
        findNearestAndRoute("bus_station");
      } else {
        try {
          const results = await searchPlaces(spoken);
          if (results.length > 0) {
            const top = results[0];
            state.to = { name: top.display_name.split(",").slice(0, 2).join(", "), lat: parseFloat(top.lat), lon: parseFloat(top.lon) };
            els.toInput.value = state.to.name;
            findSafeRoutes();
          } else {
            showToast(`Could not find "${spoken}". Try another landmark.`);
          }
        } catch (_) {}
      }
    };
    rec.onerror = () => { showToast("Could not hear clearly. Please try again."); };
    rec.onend = () => { els.btnMicTo.classList.remove("listening"); };
    rec.start();
  }

  // ---------- Live Weather + 6-Hour Problem Predictor ----------
  async function fetchLiveWeather(lat, lon) {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation,weather_code,visibility,wind_speed_10m&hourly=visibility,precipitation_probability,weather_code,wind_speed_10m&forecast_days=2&timezone=auto`;
      const resp = await fetchWithTimeout(url, {}, 6000);
      const json = await resp.json();
      const c = json.current || {};
      const code = c.weather_code ?? 0;
      const [icon, desc] = WEATHER_CODES[code] || ["🌤️", "Live weather"];
      const visKm = typeof c.visibility === "number" ? c.visibility / 1000 : 10;

      state.weather = {
        icon, desc,
        temp: typeof c.temperature_2m === "number" ? Math.round(c.temperature_2m) : "--",
        visKm: Number(visKm.toFixed(1)),
        wind: typeof c.wind_speed_10m === "number" ? Math.round(c.wind_speed_10m) : "--",
        rain: typeof c.precipitation === "number" ? c.precipitation : 0,
        code
      };
      renderWeather();
      renderPrediction(json.hourly);
      updateSafetyBanner();

      if (code === 45 || code === 48 || visKm < 2.0) {
        showGlobalAlert(`Real-time Fog Alert! Visibility is ${visKm.toFixed(1)} km — prioritizing safest route.`, false);
        els.fogVisualOverlay.hidden = false;
        speak(t("voiceFogAlert"));
      }
    } catch (_) {
      els.weatherCond.textContent = "Weather offline";
      if (els.predictStatus) els.predictStatus.textContent = "Offline — using local risk mode";
    }
  }

  function renderPrediction(hourly) {
    if (!hourly || !hourly.time || !els.predictGrid || !els.predictStatus) return;
    const now = Date.now();
    // Find current/upcoming hour index
    let startIdx = hourly.time.findIndex((ts) => new Date(ts).getTime() >= now - 30 * 60000);
    if (startIdx < 0) startIdx = 0;

    els.predictGrid.innerHTML = "";
    let worstLevel = "safe";
    let warningMsg = "";

    for (let i = 0; i < 6; i++) {
      const idx = startIdx + i;
      if (idx >= hourly.time.length) break;

      const dt = new Date(hourly.time[idx]);
      const hrLabel = dt.toLocaleTimeString([], { hour: "numeric" }).replace(" ", "");
      const visKm = ((hourly.visibility?.[idx] ?? 10000) / 1000);
      const rainProb = hourly.precipitation_probability?.[idx] ?? 0;
      const wind = hourly.wind_speed_10m?.[idx] ?? 0;
      const wCode = hourly.weather_code?.[idx] ?? 0;

      let level = "safe";
      let ico = "🟢";
      let badge = `${rainProb}%`;

      if (wCode === 45 || wCode === 48 || visKm < 2.0) {
        level = "bad"; ico = "🌫️"; badge = `${visKm.toFixed(1)}km`;
        if (!warningMsg) warningMsg = `Fog risk predicted ~${hrLabel} (${visKm.toFixed(1)} km vis)`;
      } else if (rainProb >= 65 || [65, 81, 95].includes(wCode)) {
        level = "bad"; ico = "⛈️"; badge = `${rainProb}%`;
        if (!warningMsg) warningMsg = `Heavy rain/flood risk ~${hrLabel} (${rainProb}%)`;
      } else if (visKm < 4.5 || rainProb >= 40 || wind >= 30) {
        level = "warn";
        ico = wind >= 30 ? "💨" : rainProb >= 40 ? "🌧️" : "🌫️";
        badge = wind >= 30 ? `${Math.round(wind)}k/h` : `${rainProb}%`;
        if (!warningMsg) warningMsg = `Caution ~${hrLabel}: ${wind >= 30 ? "strong wind" : rainProb >= 40 ? "rain likely" : "misty visibility"}`;
      } else {
        ico = wCode >= 2 ? "⛅" : "☀️";
      }

      if (level === "bad") worstLevel = "bad";
      else if (level === "warn" && worstLevel !== "bad") worstLevel = "warn";

      const slot = document.createElement("div");
      slot.className = `pred-slot pred-${level}`;
      slot.title = `Vis: ${visKm.toFixed(1)} km | Rain: ${rainProb}% | Wind: ${Math.round(wind)} km/h`;
      slot.innerHTML = `<span class="pred-time">${hrLabel}</span><span class="pred-ico">${ico}</span><span class="pred-prob">${badge}</span>`;
      els.predictGrid.appendChild(slot);
    }

    if (worstLevel === "bad") {
      els.predictStatus.className = "predict-status bad";
      els.predictStatus.textContent = `🔴 ${warningMsg}`;
      addLog("PREDICT", warningMsg, "danger");
    } else if (worstLevel === "warn") {
      els.predictStatus.className = "predict-status warn";
      els.predictStatus.textContent = `🟡 ${warningMsg}`;
    } else {
      els.predictStatus.className = "predict-status good";
      els.predictStatus.textContent = state.lang === "ta"
        ? "🟢 அடுத்த 6 மணிநேரம் பாதுகாப்பு!"
        : "🟢 Next 6h Forecast: Clear & Safe!";
    }
  }

  function renderWeather() {
    if (!state.weather) return;
    els.weatherIcon.textContent = state.weather.icon;
    els.weatherTemp.textContent = `${state.weather.temp}°C`;
    els.weatherCond.textContent = state.weather.desc;
    els.weatherVis.textContent = `${state.weather.visKm} km`;
    els.weatherWind.textContent = `${state.weather.wind} km/h`;
    els.weatherRain.textContent = `${state.weather.rain} mm`;

    const isLow = state.simFogActive || state.weather.visKm < 2.0;
    els.kpiVisibility.textContent = state.simFogActive ? "0.4 km" : `${state.weather.visKm} km`;
    els.kpiVisibilitySub.textContent = isLow ? "Low visibility!" : "Clear view";
    els.kpiVisibilitySub.className = isLow ? "bad" : "good";
  }

  // ---------- OSRM Real-World Safe Routing ----------
  async function findSafeRoutes(silent = false) {
    if (!state.from || !state.to) return;
    if (state.isOfflineMode) { renderOfflineSvg(); return; }
    if (!state.map && !initRealMap()) return;

    showSpinner(true, state.lang === "ta" ? "பாதுகாப்பான வழி தேடப்படுகிறது..." : "Finding safest routes...");

    try {
      const profile = state.travelMode === "foot" ? "foot" : "driving";
      const coords = `${state.from.lon},${state.from.lat};${state.to.lon},${state.to.lat}`;
      const url = `https://router.project-osrm.org/route/v1/${profile}/${coords}?alternatives=3&steps=true&geometries=geojson&overview=full`;

      const resp = await fetchWithTimeout(url, {}, 7500);
      const data = await resp.json();
      if (!data.routes || !data.routes.length) throw new Error("No road route found.");

      const scored = data.routes.map((rt, idx) => {
        const lineCoords = rt.geometry.coordinates;
        const distKm = Number((rt.distance / 1000).toFixed(1));
        let durationMin = rt.duration / 60;
        if (state.travelMode === "bike") durationMin *= 0.88;
        const hits = evaluateRouteHazards(lineCoords);

        let hazPen = 0;
        hits.forEach((h) => { hazPen += (HAZARD_META[h.type]?.penalty || 45); });
        if (hits.some((h) => h.type === "fog")) durationMin *= 1.35;
        if (state.weather && state.weather.visKm < 2.0) durationMin *= 1.2;

        const etaMin = Math.max(1, Math.round(durationMin));
        const safetyScore = Math.max(5, Math.min(100, Math.round(100 - hazPen * 0.72 - (state.weather && state.weather.visKm < 2 ? 18 : 0))));
        const w = state.priority === "fastest" ? { time: 1.4, dist: 0.2, haz: 0.35 } :
                  state.priority === "safest"  ? { time: 0.5, dist: 0.15, haz: 1.8 } :
                                                 { time: 1.0, dist: 0.3, haz: 1.1 };

        return {
          id: `r_${idx}_${Math.round(rt.distance)}`,
          distKm, etaMin, safetyScore, hazardHits: hits,
          score: etaMin * w.time + distKm * w.dist + hazPen * w.haz,
          coords: lineCoords, steps: extractSteps(rt),
          summary: rt.legs?.[0]?.summary || `Route ${idx + 1}`
        };
      });

      scored.sort((a, b) => a.score - b.score);
      const prevBest = state.lastRouteId;
      state.routes = scored;
      state.activeRouteIdx = 0;

      const best = scored[0];
      if (prevBest && prevBest !== best.id && state.hazards.length > 0) {
        state.pivotsCount += 1;
        addLog("PIVOT #" + state.pivotsCount, `Auto-switched to "${best.summary}" (Safety ${best.safetyScore}/100) to avoid hazard.`, "safe");
        if (!silent) { showToast("Safer route selected automatically!"); speak(t("voiceRerouted")); }
      } else if (!silent) {
        speak(t("voiceRouteFound", { dist: best.distKm, eta: best.etaMin }));
      }
      state.lastRouteId = best.id;

      renderMapLayers();
      renderRouteCards();
      renderDirections();
      renderKPIs();
      updateSafetyBanner();
      fetchRouteWeather(best.coords);
    } catch (err) {
      if (!navigator.onLine) activateOfflineFallback("Internet disconnected.");
      else showToast("Routing error: " + err.message, 4000);
    } finally {
      showSpinner(false);
    }
  }

  function extractSteps(rt) {
    const steps = [];
    (rt.legs || []).forEach((leg) => {
      (leg.steps || []).forEach((s) => {
        const type = s.maneuver?.type || "";
        const mod = s.maneuver?.modifier || "";
        const name = s.name || "road";
        const d = Math.round(s.distance || 0);
        const text = type === "depart" ? `Start on ${name}` :
                     type === "arrive" ? "Arrive safely at destination" :
                     type === "roundabout" ? `Take roundabout onto ${name}` :
                     type === "turn" ? `Turn ${mod} onto ${name}` : `Continue on ${name}`;
        steps.push({ text, dist: d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${d} m` });
      });
    });
    return steps.slice(0, 30);
  }

  // ---------- Render Map with DRAGGABLE Pins ----------
  function renderMapLayers() {
    if (!state.map) return;
    state.routeLayerGroup.clearLayers();
    state.markerLayerGroup.clearLayers();
    state.hazardLayerGroup.clearLayers();

    state.routes.forEach((rt, idx) => {
      if (idx === state.activeRouteIdx) return;
      L.polyline(rt.coords.map(([lon, lat]) => [lat, lon]), {
        color: rt.hazardHits.length ? "#ef4444" : "#94a3b8",
        weight: 4, opacity: 0.65, dashArray: "8 8"
      }).on("click", () => selectRoute(idx)).addTo(state.routeLayerGroup);
    });

    const active = state.routes[state.activeRouteIdx];
    if (active) {
      const line = L.polyline(active.coords.map(([lon, lat]) => [lat, lon]), {
        color: active.hazardHits.length ? "#f59e0b" : "#22c55e",
        weight: 7, opacity: 0.92
      }).addTo(state.routeLayerGroup);
      state.map.fitBounds(line.getBounds(), { padding: [42, 42], maxZoom: 16 });
    }

    state.hazards.forEach((h) => {
      const m = HAZARD_META[h.type] || HAZARD_META.block;
      const minsLeft = h.expiresAt ? Math.max(1, Math.round((h.expiresAt - Date.now()) / 60000)) : 120;
      const votes = h.verified || 1;
      const circle = L.circle([h.lat, h.lon], {
        radius: h.radius, color: m.color, fillColor: m.color, fillOpacity: 0.28, weight: 2
      }).addTo(state.hazardLayerGroup);
      const popHtml = `
        <div style="min-width:170px;">
          <strong>${m.emoji} ${m.label}</strong><br/>
          <small>${escapeHtml(h.note || "")}</small><br/>
          <small style="color:#94a3b8;">Verified: <b>${votes}</b> · Expires in ~${minsLeft}m</small>
          <div class="haz-pop-btns">
            <button type="button" class="haz-pop-btn" data-hz-act="verify" data-hz-id="${h.id}">👍 Still There</button>
            <button type="button" class="haz-pop-btn clear" data-hz-act="clear" data-hz-id="${h.id}">✅ Cleared</button>
          </div>
        </div>`;
      circle.bindPopup(popHtml);
    });

    // Draggable BLUE Start Pin
    const startIcon = L.divIcon({
      className: "",
      html: `<div style="width:22px;height:22px;border-radius:50%;background:#0ea5e9;border:3px solid #fff;box-shadow:0 0 12px #0ea5e9;cursor:grab;"></div>`,
      iconSize: [22, 22], iconAnchor: [11, 11]
    });
    const startMarker = L.marker([state.from.lat, state.from.lon], { icon: startIcon, draggable: true })
      .bindPopup(`<strong>You (Start) — Drag me!</strong><br/>${escapeHtml(state.from.name)}`)
      .addTo(state.markerLayerGroup);

    startMarker.on("dragend", async (ev) => {
      const { lat, lng } = ev.target.getLatLng();
      const name = await reverseGeocode(lat, lng);
      state.from = { name, lat, lon: lng };
      saveHomeSpot(state.from);
      els.fromInput.value = name;
      setGpsBadge("Saved Spot", "Exact start spot saved! It will be remembered next time.", "good");
      fetchLiveWeather(lat, lng);
      if (state.to) findSafeRoutes(true);
      showToast(`Saved exact start: ${name}`);
    });

    // Draggable GREEN Destination Pin
    if (state.to) {
      const endIcon = L.divIcon({
        className: "",
        html: `<div style="width:22px;height:22px;border-radius:50%;background:#22c55e;border:3px solid #fff;box-shadow:0 0 12px #22c55e;cursor:grab;"></div>`,
        iconSize: [22, 22], iconAnchor: [11, 11]
      });
      const endMarker = L.marker([state.to.lat, state.to.lon], { icon: endIcon, draggable: true })
        .bindPopup(`<strong>Destination — Drag me!</strong><br/>${escapeHtml(state.to.name)}`)
        .addTo(state.markerLayerGroup);

      endMarker.on("dragend", async (ev) => {
        const { lat, lng } = ev.target.getLatLng();
        const name = await reverseGeocode(lat, lng);
        state.to = { name, lat, lon: lng };
        els.toInput.value = name;
        findSafeRoutes(true);
        showToast(`Destination moved to: ${name}`);
      });
    }

    const anyFog = state.simFogActive || state.hazards.some((h) => h.type === "fog") || (state.weather && state.weather.visKm < 2);
    els.fogVisualOverlay.hidden = !anyFog;
  }

  function selectRoute(idx) {
    state.activeRouteIdx = idx;
    renderMapLayers();
    renderRouteCards();
    renderDirections();
    renderKPIs();
    updateSafetyBanner();
  }

  function renderRouteCards() {
    if (!state.routes.length) { els.routeCards.innerHTML = `<p class="empty-msg">Tap Hospital/Bus/Petrol above or search a place.</p>`; return; }
    els.routeCards.innerHTML = "";
    state.routes.forEach((rt, idx) => {
      const div = document.createElement("div");
      div.className = "route-card" + (idx === state.activeRouteIdx ? " active" : "");
      const hasRisk = rt.hazardHits.length > 0;
      div.innerHTML = `
        <div class="route-card-top">
          <strong>${escapeHtml(rt.summary || `Route ${idx + 1}`)}</strong>
          <span class="route-badge ${hasRisk ? "risky" : ""}">${hasRisk ? `${rt.hazardHits.length} danger` : idx === 0 ? "Safest" : `Option ${idx + 1}`}</span>
        </div>
        <div class="route-card-meta">${rt.distKm} km · ${rt.etaMin} min · Safety ${rt.safetyScore}/100</div>`;
      div.addEventListener("click", () => selectRoute(idx));
      els.routeCards.appendChild(div);
    });
  }

  function renderDirections() {
    const rt = state.routes[state.activeRouteIdx];
    if (!rt || !rt.steps.length) {
      els.stepsCount.textContent = "0 steps";
      els.stepsList.innerHTML = `<li class="empty-msg">Directions will appear here.</li>`;
      return;
    }
    els.stepsCount.textContent = `${rt.steps.length} steps`;
    els.stepsList.innerHTML = "";
    rt.steps.forEach((s) => {
      const li = document.createElement("li");
      li.innerHTML = `${escapeHtml(s.text)}<span>${s.dist}</span>`;
      els.stepsList.appendChild(li);
    });
  }

  function renderKPIs() {
    const rt = state.routes[state.activeRouteIdx];
    els.kpiHazards.textContent = String(state.hazards.length);
    els.kpiPivotsSub.textContent = `${state.pivotsCount} pivot${state.pivotsCount === 1 ? "" : "s"} made`;
    if (!rt) return;
    els.kpiDistance.textContent = `${rt.distKm} km`;
    els.kpiEta.textContent = `${rt.etaMin} min`;
    els.kpiEtaSub.textContent = `${state.priority} priority`;
    els.kpiSafety.textContent = `${rt.safetyScore}/100`;
    els.kpiSafetySub.textContent = rt.safetyScore >= 80 ? "Safe" : rt.safetyScore >= 55 ? "Caution" : "Danger!";
    els.kpiSafetySub.className = rt.safetyScore >= 80 ? "good" : rt.safetyScore >= 55 ? "warn" : "bad";
    els.activeRouteSummary.textContent = `${rt.summary} · ${rt.distKm} km · ${rt.etaMin} min`;
  }

  function renderActiveHazards() {
    els.activeHazardsList.innerHTML = "";
    if (!state.hazards.length) { els.activeHazardsList.innerHTML = `<span class="empty-msg">${t("noHazards")}</span>`; return; }
    state.hazards.forEach((h) => {
      const m = HAZARD_META[h.type] || HAZARD_META.block;
      const chip = document.createElement("span");
      chip.className = "hazard-chip";
      chip.innerHTML = `${m.emoji} ${m.label} <button title="Remove">✕</button>`;
      chip.querySelector("button").addEventListener("click", () => {
        state.hazards = state.hazards.filter((x) => x.id !== h.id);
        saveJson(HAZARDS_KEY, state.hazards);
        renderActiveHazards();
        updateSafetyBanner();
        if (state.to) findSafeRoutes(true);
      });
      els.activeHazardsList.appendChild(chip);
    });
  }

  function renderLogs() {
    els.logList.innerHTML = "";
    if (!state.logs.length) { els.logList.innerHTML = `<li class="empty-msg">Auto-monitoring active. Stay safe!</li>`; return; }
    state.logs.forEach((e) => {
      const li = document.createElement("li");
      li.className = `log-item log-${e.kind}`;
      li.innerHTML = `<div class="log-meta"><span>${escapeHtml(e.tag)}</span><span>${e.time}</span></div><div>${escapeHtml(e.message)}</div>`;
      els.logList.appendChild(li);
    });
  }

  // ---------- Map Click Modes (Hazard OR Exact Start Pin!) ----------
  function setHazardMode(type) {
    state.pendingHazardType = type;
    state.pinStartMode = false;
    els.btnPinExact.classList.remove("active");
    document.querySelectorAll(".haz-btn").forEach((b) => b.classList.toggle("active", b.dataset.type === type));
    if (type) {
      els.btnCancelHazard.hidden = false;
      els.realMap.classList.add("cursor-hazard");
      showToast(t("clickToPlace", { type: HAZARD_META[type].label }));
    } else {
      els.btnCancelHazard.hidden = true;
      els.realMap.classList.remove("cursor-hazard");
    }
  }

  async function handleMapClick(e) {
    const { lat, lng } = e.latlng;
    if (state.pinStartMode) {
      state.pinStartMode = false;
      els.btnPinExact.classList.remove("active");
      els.realMap.classList.remove("cursor-hazard");
      const name = await reverseGeocode(lat, lng);
      state.from = { name, lat, lon: lng };
      saveHomeSpot(state.from);
      els.fromInput.value = name;
      setGpsBadge("Saved Spot", "Exact start spot saved! It will be remembered next time.", "good");
      fetchLiveWeather(lat, lng);
      renderMapLayers();
      if (state.to) findSafeRoutes();
      showToast(`Saved exact start: ${name}`);
      return;
    }

    if (!state.pendingHazardType) return;
    const type = state.pendingHazardType;
    const m = HAZARD_META[type];
    state.hazards.push({
      id: "h_" + Date.now(), type, lat, lon: lng, radius: m.radius,
      verified: 1, expiresAt: Date.now() + HAZARD_TTL_MS,
      note: `Reported at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    });
    saveJson(HAZARDS_KEY, state.hazards);
    if (liveChannel) liveChannel.postMessage({ type: "hazards_sync", hazards: state.hazards });
    setHazardMode(null);
    addLog("HAZARD", `${m.emoji} ${m.label} added — auto-recalculating routes.`, "danger");
    speak(t("voiceFogAlert"));
    renderActiveHazards();
    updateSafetyBanner();
    if (state.to) findSafeRoutes();
  }

  function toggleSimulateFog() {
    if (state.isOfflineMode) {
      state.offlineFog = !state.offlineFog;
      state.simFogActive = state.offlineFog;
      els.btnSimFog.classList.toggle("is-active", state.simFogActive);
      els.btnSimFogLabel.textContent = state.simFogActive ? t("clearFog") : t("simulateFog");
      renderOfflineSvg();
      return;
    }

    if (!state.simFogActive) {
      state.simFogActive = true;
      els.btnSimFog.classList.add("is-active");
      els.btnSimFogLabel.textContent = t("clearFog");
      const rt = state.routes[state.activeRouteIdx];
      if (rt && rt.coords.length > 4) {
        const mid = rt.coords[Math.floor(rt.coords.length * 0.5)];
        state.hazards.push({
          id: "sim_fog_" + Date.now(), type: "fog", lat: mid[1], lon: mid[0],
          radius: 900, note: "Simulated fog bank on active road", simulated: true
        });
        saveJson(HAZARDS_KEY, state.hazards);
      }
      showGlobalAlert("FOG TEST ACTIVE — Low visibility hazard placed ahead. Auto-checking alternate roads!", false);
      addLog("FOG TEST", "Simulated fog bank ahead on current route.", "danger");
      speak(t("voiceFogAlert"));
      renderWeather(); renderActiveHazards(); updateSafetyBanner();
      if (state.to) findSafeRoutes();
    } else {
      state.simFogActive = false;
      els.btnSimFog.classList.remove("is-active");
      els.btnSimFogLabel.textContent = t("simulateFog");
      state.hazards = state.hazards.filter((h) => !h.simulated);
      saveJson(HAZARDS_KEY, state.hazards);
      els.globalAlert.hidden = true;
      renderWeather(); renderActiveHazards(); updateSafetyBanner();
      if (state.to) findSafeRoutes(true);
    }
  }

  async function shareAlert() {
    const rt = state.routes[state.activeRouteIdx];
    const mapLink = `https://www.openstreetmap.org/?mlat=${state.from.lat}&mlon=${state.from.lon}#map=15/${state.from.lat}/${state.from.lon}`;
    const text = rt
      ? `PathShift Safe Alert\nFrom: ${state.from.name}\nTo: ${state.to?.name || ""}\nRoute: ${rt.summary} (${rt.distKm} km, ${rt.etaMin} min, Safety ${rt.safetyScore}/100)\nLocation: ${mapLink}`
      : `PathShift Live Spot: ${state.from.name}\n${mapLink}`;
    if (navigator.share) { try { await navigator.share({ title: "PathShift Safe Alert", text }); return; } catch (_) {} }
    try { await navigator.clipboard.writeText(text); showToast(t("shareCopied")); } catch (_) { showToast(text, 5000); }
  }

  function exportReport() {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), from: state.from, to: state.to, weather: state.weather, hazards: state.hazards, logs: state.logs }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "pathshift-safety-report.json"; a.click();
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    setupAutocomplete(els.fromInput, els.fromSuggestions, "from");
    setupAutocomplete(els.toInput, els.toSuggestions, "to");

    els.langSelect.addEventListener("change", () => {
      state.lang = els.langSelect.value;
      applyI18n();
      renderActiveHazards();
    });

    // Night / Day map tile toggle
    els.btnMapTheme.addEventListener("click", () => {
      if (!state.map || !state.tileLayer) return;
      state.darkMap = !state.darkMap;
      state.map.removeLayer(state.tileLayer);
      const tileUrl = state.darkMap
        ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
      const attr = state.darkMap
        ? "&copy; OpenStreetMap &copy; CARTO"
        : "&copy; OpenStreetMap contributors";
      state.tileLayer = L.tileLayer(tileUrl, { maxZoom: 19, attribution: attr }).addTo(state.map);
      els.btnMapTheme.textContent = state.darkMap ? "☀️" : "🌙";
      els.btnMapTheme.classList.toggle("is-on", state.darkMap);
      showToast(state.darkMap ? "Night Map ON (eye-friendly dark tiles)" : "Day Map ON (OpenStreetMap)");
    });

    // PWA Install prompt handler
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.installPrompt = e;
      els.btnInstallApp.hidden = false;
    });
    els.btnInstallApp.addEventListener("click", async () => {
      if (!state.installPrompt) return;
      state.installPrompt.prompt();
      await state.installPrompt.userChoice;
      state.installPrompt = null;
      els.btnInstallApp.hidden = true;
    });

    // Hazard popup Verify / Cleared clicks (delegated)
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-hz-act]");
      if (!btn) return;
      const id = btn.dataset.hzId;
      const act = btn.dataset.hzAct;
      const item = state.hazards.find((h) => h.id === id);
      if (!item) return;
      if (act === "verify") {
        item.verified = (item.verified || 1) + 1;
        item.expiresAt = Date.now() + HAZARD_TTL_MS;
        addLog("VERIFIED", `Confirmed hazard still present (${item.verified} confirmations).`, "warn");
        showToast(`Verified! Extended alert for 2 more hours.`);
      } else if (act === "clear") {
        state.hazards = state.hazards.filter((h) => h.id !== id);
        addLog("CLEARED", "Hazard marked cleared by user.", "safe");
        showToast("Hazard cleared — re-checking safest route!");
      }
      saveJson(HAZARDS_KEY, state.hazards);
      if (liveChannel) liveChannel.postMessage({ type: "hazards_sync", hazards: state.hazards });
      if (state.map) state.map.closePopup();
      renderActiveHazards();
      updateSafetyBanner();
      if (state.to) findSafeRoutes(true);
      else renderMapLayers();
    });

    els.btnEasyBig.addEventListener("click", () => {
      const on = document.body.classList.toggle("easy-big-mode");
      els.btnEasyBig.classList.toggle("is-on", on);
      showToast(on ? "Senior / Big Text Mode ON" : "Standard View restored");
      setTimeout(() => { if (state.map) state.map.invalidateSize(); }, 180);
    });

    els.btnVoice.addEventListener("click", () => {
      state.voiceEnabled = !state.voiceEnabled;
      els.btnVoice.classList.toggle("is-on", state.voiceEnabled);
      els.btnVoiceLabel.textContent = state.voiceEnabled ? t("voiceOn") : t("voiceOff");
      if (state.voiceEnabled) speak(state.lang === "ta" ? "குரல் வழிகாட்டல் இயக்கப்பட்டது" : "Voice guidance is ON.");
    });

    const readGuide = () => {
      state.voiceEnabled = true;
      els.btnVoice.classList.add("is-on");
      els.btnVoiceLabel.textContent = t("voiceOn");
      speak(t("voiceGuideRead"));
      showToast(state.lang === "ta" ? "வழிமுறைகள் படிக்கப்படுகின்றன..." : "Reading instructions aloud...");
    };
    els.btnReadGuide.addEventListener("click", readGuide);
    els.btnReadGuide2.addEventListener("click", readGuide);

    document.querySelectorAll(".easy-btn[data-nearby]").forEach((btn) => {
      btn.addEventListener("click", () => findNearestAndRoute(btn.dataset.nearby));
    });

    els.btnGps.addEventListener("click", () => autoDetectLocation(true));
    els.btnPinExact.addEventListener("click", () => {
      state.pendingHazardType = null;
      els.btnCancelHazard.hidden = true;
      document.querySelectorAll(".haz-btn").forEach((b) => b.classList.remove("active"));
      state.pinStartMode = !state.pinStartMode;
      els.btnPinExact.classList.toggle("active", state.pinStartMode);
      els.realMap.classList.toggle("cursor-hazard", state.pinStartMode);
      if (state.pinStartMode) showToast(t("clickToPinStart"), 4500);
    });

    els.btnMicTo.addEventListener("click", startVoiceSearch);
    els.btnShare.addEventListener("click", shareAlert);
    els.btnSimFog.addEventListener("click", toggleSimulateFog);
    els.btnDismissAlert.addEventListener("click", () => { els.globalAlert.hidden = true; });
    els.btnFindRoute.addEventListener("click", resolveInputsAndRoute);
    els.fromInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); els.fromSuggestions.hidden = true; resolveInputsAndRoute(); } });
    els.toInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); els.toSuggestions.hidden = true; resolveInputsAndRoute(); } });
    els.btnRefreshWeather.addEventListener("click", () => fetchLiveWeather(state.from.lat, state.from.lon));
    els.btnExportLog.addEventListener("click", exportReport);

    // What Can I Do? Problem Solver events
    els.btnSolveProblem.addEventListener("click", () => solveUserProblem(els.problemInput.value));
    els.problemInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); solveUserProblem(els.problemInput.value); } });
    els.btnMicProblem.addEventListener("click", startProblemVoice);
    els.solverChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".solver-chip"); if (!chip) return;
      els.problemInput.value = chip.dataset.prob;
      solveUserProblem(chip.dataset.prob);
    });

    els.btnSwap.addEventListener("click", () => {
      if (!state.to) return;
      const tmp = state.from; state.from = state.to; state.to = tmp;
      els.fromInput.value = state.from.name; els.toInput.value = state.to.name;
      fetchLiveWeather(state.from.lat, state.from.lon);
      findSafeRoutes();
    });

    els.travelModeGroup.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn"); if (!btn) return;
      state.travelMode = btn.dataset.travel;
      els.travelModeGroup.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.to) findSafeRoutes(true);
    });

    els.priorityGroup.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn"); if (!btn) return;
      state.priority = btn.dataset.prio;
      els.priorityGroup.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.to) findSafeRoutes(true);
    });

    document.querySelectorAll(".preset-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = PRESETS[btn.dataset.preset]; if (!p) return;
        state.from = { ...p.from }; state.to = { ...p.to };
        els.fromInput.value = state.from.name; els.toInput.value = state.to.name;
        setGpsBadge("City Preset", "Drag blue pin to exact street if needed.", "good");
        fetchLiveWeather(state.from.lat, state.from.lon);
        findSafeRoutes();
      });
    });

    els.hazardPalette.addEventListener("click", (e) => {
      const btn = e.target.closest(".haz-btn"); if (!btn) return;
      setHazardMode(state.pendingHazardType === btn.dataset.type ? null : btn.dataset.type);
    });
    els.btnCancelHazard.addEventListener("click", () => setHazardMode(null));

    els.btnClearHazards.addEventListener("click", () => {
      state.hazards = []; state.simFogActive = false; state.offlineFog = false;
      els.btnSimFog.classList.remove("is-active");
      els.btnSimFogLabel.textContent = t("simulateFog");
      els.globalAlert.hidden = true;
      saveJson(HAZARDS_KEY, state.hazards);
      if (liveChannel) liveChannel.postMessage({ type: "hazards_sync", hazards: [] });
      renderActiveHazards(); renderWeather(); updateSafetyBanner();
      if (state.to) findSafeRoutes(true);
    });

    // Trip Tracker events
    els.btnStartTrip.addEventListener("click", startLiveTrip);
    els.btnPauseTrip.addEventListener("click", togglePauseTrip);
    els.btnStopTrip.addEventListener("click", stopLiveTrip);

    // Family SOS events
    els.btnSaveFamily.addEventListener("click", saveFamilyContact);
    els.btnSendSos.addEventListener("click", () => sendFamilyWhatsApp("sos"));
    els.btnSendSafe.addEventListener("click", () => sendFamilyWhatsApp("safe"));

    // Camera Fog Checker events
    els.btnStartCam.addEventListener("click", toggleCamera);
    els.btnAnalyzeFrame.addEventListener("click", analyzeCameraFrame);
    els.photoUpload.addEventListener("change", analyzeUploadedPhoto);

    // Multi-tab real-time hazard sync (BroadcastChannel)
    if (liveChannel) {
      liveChannel.onmessage = (ev) => {
        if (ev.data && ev.data.type === "hazards_sync" && Array.isArray(ev.data.hazards)) {
          state.hazards = ev.data.hazards;
          saveJson(HAZARDS_KEY, state.hazards);
          renderActiveHazards();
          updateSafetyBanner();
          if (state.to) findSafeRoutes(true);
          showToast("Live update: Hazards synced from another open tab!");
        }
      };
    }

    els.btnRetryOnline.addEventListener("click", () => {
      if (initRealMap()) autoDetectLocation(false);
    });

    window.addEventListener("online", () => { updateNetworkPill(); if (initRealMap()) autoDetectLocation(false); });
    window.addEventListener("offline", () => activateOfflineFallback("Internet disconnected."));
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.key === "f" || e.key === "F") toggleSimulateFog();
      else if (e.key === "Escape") { setHazardMode(null); state.pinStartMode = false; els.btnPinExact.classList.remove("active"); }
    });
  }

  // Auto-geocode typed text when user clicks "Show Safe Route" or presses Enter (fixes "ooty"!)
  async function resolveInputsAndRoute() {
    const fromTxt = els.fromInput.value.trim();
    const toTxt = els.toInput.value.trim();
    if (!toTxt) {
      showToast(state.lang === "ta" ? "செல்ல வேண்டிய இடத்தை எழுதுங்கள் அல்லது 🎤 மைக்கில் சொல்லுங்கள்!" : "Please type or speak a destination (or tap Hospital / Bus / Petrol).");
      els.toInput.focus();
      return;
    }

    showSpinner(true, state.lang === "ta" ? `"${toTxt}" தேடப்படுகிறது...` : `Searching "${toTxt}"...`);

    try {
      if (fromTxt && (!state.from || fromTxt.toLowerCase() !== state.from.name.toLowerCase())) {
        const fromRes = await searchPlaces(fromTxt);
        if (fromRes.length > 0) {
          state.from = {
            name: fromRes[0].display_name.split(",").slice(0, 2).join(", "),
            lat: parseFloat(fromRes[0].lat),
            lon: parseFloat(fromRes[0].lon)
          };
          els.fromInput.value = state.from.name;
          fetchLiveWeather(state.from.lat, state.from.lon);
        }
      }

      if (!state.to || toTxt.toLowerCase() !== state.to.name.toLowerCase()) {
        const toRes = await searchPlaces(toTxt);
        if (!toRes.length) {
          showSpinner(false);
          showToast(`Could not find "${toTxt}". Try adding city/district name.`);
          return;
        }
        state.to = {
          name: toRes[0].display_name.split(",").slice(0, 2).join(", "),
          lat: parseFloat(toRes[0].lat),
          lon: parseFloat(toRes[0].lon)
        };
        els.toInput.value = state.to.name;
      }

      els.fromSuggestions.hidden = true;
      els.toSuggestions.hidden = true;
      await findSafeRoutes();
    } catch (_) {
      showSpinner(false);
      showToast("Search unavailable right now. Check internet or try offline mode.");
    }
  }

  // ---------- "What Can I Do?" Universal Real-World Problem Solver ----------
  const PROBLEM_KB = [
    {
      keys: ["fog", "mist", "pani", "பனி", "visibility", "blur", "cant see", "smoke"],
      level: "danger",
      titleEn: "Heavy Fog / Low Visibility", titleTa: "அடர்ந்த பனி / பார்வை குறைவு",
      stepsEn: ["Slow down immediately & turn ON hazard/fog lights.", "Do NOT overtake — stay in your lane.", "Keep extra distance from vehicle ahead.", "Follow the green safe route & listen to Voice alerts."],
      stepsTa: ["உடனே வேகத்தைக் குறைத்து Hazard/Fog light போடவும்.", "முந்திச் செல்ல வேண்டாம் — ஒரே பாதையில் செல்லவும்.", "முன்னால் உள்ள வாகனத்திற்கு அதிக இடைவெளி விடவும்.", "பச்சை பாதுகாப்பு வழியையும் குரல் எச்சரிக்கையையும் பின்பற்றவும்."],
      actions: [{ label: "🌫️ Test Fog", fn: "fog" }, { label: "📤 Share Spot", fn: "share" }]
    },
    {
      keys: ["flood", "water", "vellam", "வெள்ளம்", "rain", "மழை", "storm", "submerged", "waterlog"],
      level: "danger",
      titleEn: "Flood / Waterlogging / Heavy Rain", titleTa: "வெள்ளம் / தண்ணீர் தேக்கம் / பலத்த மழை",
      stepsEn: ["NEVER drive or walk through deep standing water.", "Avoid underpasses, subways, and river bridges.", "Move to higher ground / safe building if water rises.", "Tap Flood on the map so others avoid this road."],
      stepsTa: ["ஆழமான தண்ணீரில் வண்டி ஓட்டவோ நடக்கவோ வேண்டாம்.", "சுரங்கப்பாதை, பாலம் பக்கத்தில் போக வேண்டாம்.", "தண்ணீர் ஏறினால் உயரமான பாதுகாப்பான இடத்திற்குச் செல்லவும்.", "வரைபடத்தில் வெள்ளம் எனக் குறித்து மற்றவர்களை எச்சரிக்கவும்."],
      actions: [{ label: "🏥 Safe Hospital", fn: "hospital" }, { label: "🆘 Call 112", tel: "112", sos: true }]
    },
    {
      keys: ["accident", "crash", "injury", "blood", "hurt", "விபத்து", "காயம்", "hit"],
      level: "danger",
      titleEn: "Road Accident / Injury", titleTa: "சாலை விபத்து / காயம்",
      stepsEn: ["Stop safely aside & turn ON hazard lights.", "Call 108 (Ambulance) or 112 immediately.", "Share your exact live location link below.", "Warn approaching traffic safely — do not crowd the injured."],
      stepsTa: ["ஓரமாக பாதுகாப்பாக நிறுத்தி Hazard light போடவும்.", "உடனே 108 (ஆம்புலன்ஸ்) அல்லது 112 அழைக்கவும்.", "உங்கள் சரியான இடத்தைப் பகிரவும் (Share button).", "வரும் வாகனங்களை எச்சரிக்கவும்."],
      actions: [{ label: "🚑 Call 108", tel: "108", sos: true }, { label: "🏥 Nearest Hospital", fn: "hospital" }, { label: "📤 Share GPS", fn: "share" }]
    },
    {
      keys: ["medical", "chest", "pain", "fever", "dizzy", "heart", "breath", "unconscious", "மருத்துவ", "வலி", "மயக்கம்", "காய்ச்சல்", "sick", "pregnant"],
      level: "danger",
      titleEn: "Medical Emergency", titleTa: "மருத்துவ அவசரம்",
      stepsEn: ["Stay calm and call 108 Ambulance immediately.", "Keep the person lying comfortably with fresh air.", "Tap 'Nearest Hospital' to see the fastest clear route.", "Share your live GPS pin with family."],
      stepsTa: ["பதட்டப்படாமல் உடனே 108 ஆம்புலன்ஸ் அழைக்கவும்.", "காற்றோட்டமான இடத்தில் சௌகரியமாக அமர/படுக்க வைக்கவும்.", "அருகிலுள்ள மருத்துவமனை வழியைத் தட்டி உடனே செல்லவும்.", "குடும்பத்தினருக்கு உங்கள் இடத்தைப் பகிரவும்."],
      actions: [{ label: "🚑 Call 108", tel: "108", sos: true }, { label: "🏥 Nearest Hospital", fn: "hospital" }]
    },
    {
      keys: ["petrol", "fuel", "diesel", "gas", "gaali", "empty", "பெட்ரோல்", "எரிபொருள்"],
      level: "warn",
      titleEn: "Low / Empty Fuel", titleTa: "பெட்ரோல் / டீசல் காலி",
      stepsEn: ["Coast safely to the left shoulder off moving traffic.", "Switch ON hazard lights & stay away from traffic.", "Tap 'Nearest Petrol' below to locate closest station.", "Share your location with a friend if completely empty."],
      stepsTa: ["பாதுகாப்பாக சாலையின் இடது ஓரம் நிறுத்தவும்.", "Hazard light போட்டு போக்குவரத்தில் இருந்து விலகி நிற்கவும்.", "கீழே உள்ள 'அருகில் பெட்ரோல்' பட்டனைத் தட்டி தூரம் பார்க்கவும்.", "முற்றிலும் காலி என்றால் நண்பருக்கு இடத்தைப் பகிரவும்."],
      actions: [{ label: "⛽ Nearest Petrol", fn: "fuel" }, { label: "📤 Share Spot", fn: "share" }]
    },
    {
      keys: ["puncture", "breakdown", "repair", "tyre", "tire", "engine", "stall", "battery", "car stop", "bike stop", "பழுது", "பஞ்சர்", "நின்னு"],
      level: "warn",
      titleEn: "Vehicle Breakdown / Puncture", titleTa: "வாகனம் பழுது / பஞ்சர்",
      stepsEn: ["Move vehicle completely off the main road if possible.", "Turn ON parking/hazard lights; keep reflective sign if available.", "Do NOT stay seated inside a car on a fast highway.", "Share live location & call roadside help / friend / 112 if stranded."],
      stepsTa: ["முடிந்தால் வண்டியை சாலையை விட்டு ஓரமாக நிறுத்தவும்.", "Hazard light போட்டு பாதுகாப்பான தூரத்தில் நிற்கவும்.", "வேகமான சாலையில் வண்டிக்குள் உட்கார்ந்திருக்க வேண்டாம்.", "உங்கள் இடத்தைப் பகிர்ந்து உதவிக்கு அழைக்கவும்."],
      actions: [{ label: "⛽ Petrol / Help", fn: "fuel" }, { label: "📤 Share GPS", fn: "share" }, { label: "🆘 Call 112", tel: "112", sos: true }]
    },
    {
      keys: ["unsafe", "police", "harass", "follow", "thief", "rob", "fight", "danger", "alone", "night", "பயம்", "போலீஸ்", "பாதுகாப்பு இல்ல"],
      level: "danger",
      titleEn: "Feeling Unsafe / Emergency Help", titleTa: "பாதுகாப்பு இல்லை / போலீஸ் உதவி",
      stepsEn: ["Move immediately toward a bright, crowded public place.", "Call 112 (Emergency) or 181 (Women Helpline) right now.", "Tap 'Share GPS' and send live spot to trusted family.", "Tap 'Nearest Police' for the quickest route to a station."],
      stepsTa: ["உடனே வெளிச்சமும் ஆட்களும் உள்ள இடத்திற்குச் செல்லவும்.", "உடனே 112 (அவசர உதவி) அல்லது 181 அழைக்கவும்.", "குடும்பத்தினருக்கு உங்கள் இடத்தைப் பகிரவும்.", "அருகிலுள்ள போலீஸ் நிலையத்திற்கு வழி பார்க்கவும்."],
      actions: [{ label: "🚓 Nearest Police", fn: "police" }, { label: "🆘 Call 112", tel: "112", sos: true }, { label: "📤 Share GPS", fn: "share" }]
    },
    {
      keys: ["lost", "way", "route", "internet", "offline", "signal", "network", "vazhi", "தெரியல", "இணையம் இல்லை", "நெட்வொர்க்"],
      level: "warn",
      titleEn: "Lost / No Internet Signal", titleTa: "வழி தெரியவில்லை / இணையம் இல்லை",
      stepsEn: ["Stop in a safe, well-lit spot — do not panic.", "Stay on this app: Offline Safe Corridor Map activates automatically!", "Ask a nearby shop/bus stop for main landmark name.", "Call 112 (works even without internet data!)."],
      stepsTa: ["பதட்டப்படாமல் பாதுகாப்பான இடத்தில் நிற்கவும்.", "இணையம் போனாலும் ஆஃப்லைன் வரைபடம் தானாக இயங்கும்!", "அருகில் உள்ள கடை/பஸ் நிறுத்தத்தில் முக்கிய ஊர் பெயர் கேட்கவும்.", "டேட்டா இல்லாமலும் 112 அழைக்கலாம்!"],
      actions: [{ label: "🚌 Bus / Rail", fn: "bus_station" }, { label: "🆘 Call 112", tel: "112", sos: true }]
    },
    {
      keys: ["traffic", "jam", "block", "closed", "bridge", "strike", "தடை", "நெரிசல்", "டிராபிக்"],
      level: "warn",
      titleEn: "Traffic Jam / Road Block", titleTa: "டிராபிக் நெரிசல் / சாலைத் தடை",
      stepsEn: ["Tap 'Block' under Warn Others and click the jammed road.", "App automatically switches to the best alternate road (green line).", "Switch Priority to 'Safest' or 'Fastest' to compare options.", "Keep fuel & water handy during long delays."],
      stepsTa: ["'தடை' பட்டனைத் தட்டி வரைபடத்தில் நெரிசலான சாலையைக் குறிக்கவும்.", "செயலி தானாக மாற்று வழியைக் (பச்சை) காட்டும்.", "Best Routes கார்டில் மற்ற வழிகளை ஒப்பிட்டுப் பாருங்கள்.", "நீண்ட நேரமானால் தண்ணீர் குடிக்க மறக்காதீர்கள்."],
      actions: [{ label: "🔄 Re-check Route", fn: "route" }]
    },
    {
      keys: ["landslide", "hill", "ooty", "kodaikanal", "ghat", "hairpin", "rock", "மலை", "நிலச்சரிவு", "பாறை"],
      level: "danger",
      titleEn: "Hill Road / Landslide Risk", titleTa: "மலைப் பாதை / நிலச்சரிவு ஆபத்து",
      stepsEn: ["Avoid hill/ghat roads during heavy rain or thick fog.", "Honk softly before blind hairpin bends & keep low gear.", "If mud/rocks fall ahead, STOP and reverse to a wide safe spot.", "Check 6-Hour Weather Predictor before climbing."],
      stepsTa: ["பலத்த மழை / அடர்ந்த பனியில் மலைப் பாதையைத் தவிர்க்கவும்.", "வளைவுகளில் ஹார்ன் அடித்து குறைந்த கியரில் செல்லவும்.", "பாறை / மண் சரிவு தெரிந்தால் உடனே நின்று பாதுகாப்பாகத் திரும்பவும்.", "கிளம்பும் முன் 6 மணிநேர வானிலையைச் சரிபார்க்கவும்."],
      actions: [{ label: "🆘 Call 112", tel: "112", sos: true }, { label: "🏥 Hospital", fn: "hospital" }]
    },
    {
      keys: ["fire", "burn", "தீ", "புகை", "gas leak"],
      level: "danger",
      titleEn: "Fire / Gas Leak", titleTa: "தீ விபத்து / காஸ் கசிவு",
      stepsEn: ["Move everyone away immediately — stay upwind of smoke.", "Do NOT touch electrical switches if you smell gas.", "Call 101 (Fire) or 112 immediately.", "Wait at a safe open area and guide rescue team."],
      stepsTa: ["உடனே அனைவரும் புகைக்கு எதிர்ப்புறம் பாதுகாப்பாக வெளியேறவும்.", "காஸ் வாடை வந்தால் மின் ஸ்விட்சுகளைத் தொட வேண்டாம்.", "உடனே 101 (தீயணைப்பு) அல்லது 112 அழைக்கவும்.", "திறந்த பாதுகாப்பான இடத்தில் உதவிக்காகக் காத்திருக்கவும்."],
      actions: [{ label: "🔥 Call 101", tel: "101", sos: true }, { label: "🆘 Call 112", tel: "112", sos: true }]
    },
    {
      keys: ["snake", "dog", "animal", "elephant", "bite", "பாம்பு", "நாய்", "யானை", "கடி"],
      level: "danger",
      titleEn: "Animal Hazard / Bite", titleTa: "விலங்கு ஆபத்து / கடி",
      stepsEn: ["Keep calm and slowly back away — never run or provoke.", "If bitten: keep the limb still & lower than the heart; DO NOT tie tight or suck venom.", "Go immediately to the nearest Hospital (anti-venom/tetanus).", "Call 108 if breathing/swelling gets worse."],
      stepsTa: ["பதட்டப்படாமல் மெதுவாகப் பின்வாங்கவும் — ஓட வேண்டாம்.", "கடித்தால்: அந்த இடத்தை அசைக்காமல் வைத்திருக்கவும், இறுக்கமாகக் கட்ட வேண்டாம்.", "உடனே அருகிலுள்ள மருத்துவமனைக்குச் செல்லவும்.", "மூச்சுத் திணறல் இருந்தால் உடனே 108 அழைக்கவும்."],
      actions: [{ label: "🏥 Nearest Hospital", fn: "hospital" }, { label: "🚑 Call 108", tel: "108", sos: true }]
    }
  ];

  function solveUserProblem(rawText) {
    const query = (rawText || "").trim();
    if (!query) {
      showToast(state.lang === "ta" ? "உங்கள் பிரச்சனையை எழுதுங்கள் அல்லது 🎤 மைக்கில் சொல்லுங்கள்!" : "Type or speak any problem first!");
      return;
    }
    const low = query.toLowerCase();
    let match = null;
    for (const item of PROBLEM_KB) {
      if (item.keys.some((k) => low.includes(k))) { match = item; break; }
    }

    const isTa = state.lang === "ta";
    const title = match ? (isTa ? match.titleTa : match.titleEn) : (isTa ? `தீர்வு திட்டம்: "${query}"` : `Safe Action Plan for "${query}"`);
    const level = match ? match.level : "warn";
    const steps = match
      ? (isTa ? match.stepsTa : match.stepsEn)
      : isTa
        ? [
            "முதலில் பாதுகாப்பான, வெளிச்சமான இடத்தில் நிற்கவும்.",
            "உங்கள் தற்போதைய இடத்தை (Share) குடும்பத்தினருக்கு அனுப்பவும்.",
            "தேவைப்பட்டால் அருகிலுள்ள மருத்துவமனை / போலீஸ் / பஸ் நிலையத்தைத் தேடவும்.",
            "அவசரநிலை என்றால் உடனே 112 அல்லது 108 அழைக்கவும்."
          ]
        : [
            "Pause in a safe, well-lit spot away from moving traffic.",
            "Share your live GPS location with a trusted family member.",
            "Check if you need the nearest Hospital, Police, Petrol, or Bus Station below.",
            "For any immediate emergency, call 112 (all-in-one) or 108 (ambulance)."
          ];
    const actions = match ? match.actions : [
      { label: "🏥 Hospital", fn: "hospital" },
      { label: "🚓 Police", fn: "police" },
      { label: "📤 Share GPS", fn: "share" },
      { label: "🆘 Call 112", tel: "112", sos: true }
    ];

    const box = els.solverResult;
    box.className = `solver-result lvl-${level}`;
    box.hidden = false;
    const badge = level === "danger" ? (isTa ? "அவசரம்" : "URGENT") : (isTa ? "கவனம்" : "ACTION");

    box.innerHTML = `
      <div class="solver-res-head">
        <strong>${escapeHtml(title)}</strong>
        <span class="solver-lvl">${badge}</span>
      </div>
      <ol class="solver-steps">${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>
      <div class="solver-actions">
        <button type="button" class="solver-act-btn" id="btnSpeakSolution">🔊 ${isTa ? "படி" : "Speak"}</button>
        ${actions.map((a, i) => a.tel
          ? `<a href="tel:${a.tel}" class="solver-act-btn ${a.sos ? "sos" : ""}">${a.label}</a>`
          : `<button type="button" class="solver-act-btn" data-act-idx="${i}">${a.label}</button>`
        ).join("")}
      </div>
    `;

    const spokenText = `${title}. ${steps.join(" ")}`;
    const spkBtn = box.querySelector("#btnSpeakSolution");
    if (spkBtn) spkBtn.addEventListener("click", () => { state.voiceEnabled = true; speak(spokenText); });

    box.querySelectorAll("[data-act-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fn = actions[Number(btn.dataset.actIdx)].fn;
        if (fn === "share") shareAlert();
        else if (fn === "fog") toggleSimulateFog();
        else if (fn === "route") resolveInputsAndRoute();
        else findNearestAndRoute(fn);
      });
    });

    addLog("SOLVED", `Provided action plan for: "${query}".`, level === "danger" ? "danger" : "warn");
    speak(spokenText);
  }

  function startProblemVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast(t("micNotSupported")); return; }
    const rec = new SR();
    rec.lang = LANG_LOCALES[state.lang] || "en-IN";
    rec.interimResults = false;
    els.btnMicProblem.classList.add("listening");
    showToast(state.lang === "ta" ? "உங்கள் பிரச்சனையைச் சொல்லுங்கள்..." : "Speak your problem now...");
    rec.onresult = (e) => {
      const spoken = e.results[0][0].transcript;
      els.problemInput.value = spoken;
      solveUserProblem(spoken);
    };
    rec.onend = () => { els.btnMicProblem.classList.remove("listening"); };
    rec.onerror = () => { showToast("Could not hear clearly. Please try again."); };
    rec.start();
  }

  // ---------- 1. Full-Route Weather Check (5 Checkpoints) ----------
  async function fetchRouteWeather(coords) {
    if (!coords || coords.length < 2 || state.isOfflineMode || !els.routeWeatherStrip) return;
    const idxs = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.min(coords.length - 1, Math.floor(f * (coords.length - 1))));
    const labels = ["Start", "25%", "50%", "75%", "End"];
    const lats = idxs.map((i) => coords[i][1].toFixed(4)).join(",");
    const lons = idxs.map((i) => coords[i][0].toFixed(4)).join(",");

    els.routeWeatherStrip.hidden = false;
    els.rwSummary.textContent = "Checking 5 checkpoints...";
    els.rwSummary.className = "rw-summary";

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,precipitation,weather_code,visibility,wind_speed_10m`;
      const resp = await fetchWithTimeout(url, {}, 6500);
      const json = await resp.json();
      const list = Array.isArray(json) ? json : [json];

      els.rwGrid.innerHTML = "";
      if (state.routeWeatherLayerGroup) state.routeWeatherLayerGroup.clearLayers();

      let worst = "safe";
      let alertSpot = "";

      list.forEach((item, k) => {
        const c = item.current || {};
        const code = c.weather_code ?? 0;
        const [ico, desc] = WEATHER_CODES[code] || ["🌤️", "Clear"];
        const temp = typeof c.temperature_2m === "number" ? Math.round(c.temperature_2m) : "--";
        const visKm = Number(((c.visibility ?? 10000) / 1000).toFixed(1));
        const rain = c.precipitation ?? 0;
        const wind = Math.round(c.wind_speed_10m ?? 0);

        let cls = "rw-safe";
        let color = "#22c55e";
        if (code === 45 || code === 48 || visKm < 2.0 || rain >= 5) {
          cls = "rw-bad"; color = "#ef4444"; worst = "bad";
          if (!alertSpot) alertSpot = `${labels[k]}: ${desc} (${visKm} km vis)`;
        } else if (visKm < 4.5 || rain > 0.5 || wind >= 30) {
          cls = "rw-warn"; color = "#f59e0b";
          if (worst !== "bad") { worst = "warn"; alertSpot = `${labels[k]}: ${desc} (${visKm} km vis)`; }
        }

        const lat = coords[idxs[k]][1], lon = coords[idxs[k]][0];
        const card = document.createElement("div");
        card.className = `rw-card ${cls}`;
        card.innerHTML = `<span class="rw-lbl">${labels[k]}</span><span class="rw-ico">${ico}</span><strong>${temp}°C</strong><small>${visKm} km vis</small>`;
        card.addEventListener("click", () => { if (state.map) state.map.setView([lat, lon], 13); });
        els.rwGrid.appendChild(card);

        if (state.routeWeatherLayerGroup && state.map) {
          L.circleMarker([lat, lon], {
            radius: 7, fillColor: color, color: "#fff", weight: 2, fillOpacity: 0.95
          }).bindPopup(`<strong>${labels[k]} Checkpoint</strong><br/>${ico} ${desc}<br/>Temp: ${temp}°C · Vis: ${visKm} km · Wind: ${wind} km/h`).addTo(state.routeWeatherLayerGroup);
        }
      });

      if (worst === "bad") {
        els.rwSummary.className = "rw-summary bad";
        els.rwSummary.textContent = `🔴 Hazard ahead — ${alertSpot}`;
        showGlobalAlert(`Full-Route Warning! ${alertSpot}`, false);
        speak(`Warning along your route: ${alertSpot}`);
      } else if (worst === "warn") {
        els.rwSummary.className = "rw-summary warn";
        els.rwSummary.textContent = `🟡 Caution — ${alertSpot}`;
      } else {
        els.rwSummary.className = "rw-summary";
        els.rwSummary.textContent = "🟢 Clear weather across all 5 checkpoints!";
      }
    } catch (_) {
      els.rwSummary.textContent = "Route weather temporarily unavailable";
    }
  }

  // ---------- 2. Live Moving Trip Tracker + Voice Turns ----------
  function startLiveTrip() {
    const rt = state.routes[state.activeRouteIdx];
    if (!rt || !rt.coords || rt.coords.length < 2) {
      showToast("Pick or search a route first, then tap Start Trip!");
      return;
    }
    if (!state.map || state.isOfflineMode) {
      showToast("Live trip tracker runs on the online OpenStreetMap.");
      return;
    }
    state.trip.running = true;
    state.trip.paused = false;
    state.trip.progress = 0;
    state.trip.lastTs = null;
    state.trip.lastStepIdx = -1;
    els.btnStartTrip.hidden = true;
    els.btnPauseTrip.hidden = false;
    els.btnStopTrip.hidden = false;
    els.btnPauseTrip.textContent = "⏸ Pause";
    els.tripProgressTrack.hidden = false;

    state.voiceEnabled = true;
    els.btnVoice.classList.add("is-on");
    els.btnVoiceLabel.textContent = t("voiceOn");
    speak(`Starting trip to ${state.to?.name || "destination"}. Distance ${rt.distKm} kilometers.`);

    state.trip.rafId = requestAnimationFrame(tickTrip);
  }

  function togglePauseTrip() {
    if (!state.trip.running) return;
    state.trip.paused = !state.trip.paused;
    els.btnPauseTrip.textContent = state.trip.paused ? "▶ Resume" : "⏸ Pause";
    if (!state.trip.paused) {
      state.trip.lastTs = null;
      state.trip.rafId = requestAnimationFrame(tickTrip);
    }
  }

  function stopLiveTrip() {
    state.trip.running = false;
    state.trip.paused = false;
    if (state.trip.rafId) { cancelAnimationFrame(state.trip.rafId); state.trip.rafId = null; }
    if (state.tripLayerGroup) state.tripLayerGroup.clearLayers();
    state.trip.marker = null;
    els.btnStartTrip.hidden = false;
    els.btnPauseTrip.hidden = true;
    els.btnStopTrip.hidden = true;
    els.tripProgressTrack.hidden = true;
  }

  function tickTrip(ts) {
    if (!state.trip.running || state.trip.paused) { state.trip.rafId = null; return; }
    const rt = state.routes[state.activeRouteIdx];
    if (!rt || !rt.coords.length) { stopLiveTrip(); return; }

    if (state.trip.lastTs === null) state.trip.lastTs = ts;
    const dt = ts - state.trip.lastTs;
    state.trip.lastTs = ts;

    // Smooth demo trip ~18 seconds full route (slower when fog is active)
    const speedFactor = state.simFogActive ? 0.65 : 1.0;
    state.trip.progress = Math.min(1, state.trip.progress + (dt / 18000) * speedFactor);

    const exact = state.trip.progress * (rt.coords.length - 1);
    const i = Math.floor(exact);
    const f = exact - i;
    const p1 = rt.coords[i];
    const p2 = rt.coords[Math.min(rt.coords.length - 1, i + 1)];
    const lat = p1[1] + (p2[1] - p1[1]) * f;
    const lon = p1[0] + (p2[0] - p1[0]) * f;

    if (!state.trip.marker && state.tripLayerGroup) {
      const carIcon = L.divIcon({
        className: "",
        html: `<div style="width:26px;height:26px;border-radius:50%;background:#0f172a;border:3px solid #38bdf8;display:grid;place-items:center;font-size:14px;box-shadow:0 0 14px #38bdf8;">🚗</div>`,
        iconSize: [26, 26], iconAnchor: [13, 13]
      });
      state.trip.marker = L.marker([lat, lon], { icon: carIcon, zIndexOffset: 1000 }).addTo(state.tripLayerGroup);
    } else if (state.trip.marker) {
      state.trip.marker.setLatLng([lat, lon]);
    }

    const remKm = Math.max(0, rt.distKm * (1 - state.trip.progress)).toFixed(1);
    const remMin = Math.max(0, Math.ceil(rt.etaMin * (1 - state.trip.progress)));
    els.tripProgressFill.style.width = `${Math.round(state.trip.progress * 100)}%`;
    els.tripLiveTag.textContent = `Live Trip: ${Math.round(state.trip.progress * 100)}% · ${remKm} km left · ~${remMin} min`;

    // Speak upcoming turn at key step milestones
    if (rt.steps && rt.steps.length > 0) {
      const stepIdx = Math.min(rt.steps.length - 1, Math.floor(state.trip.progress * rt.steps.length));
      if (stepIdx !== state.trip.lastStepIdx && (stepIdx === 0 || stepIdx % Math.max(2, Math.floor(rt.steps.length / 4)) === 0)) {
        state.trip.lastStepIdx = stepIdx;
        speak(rt.steps[stepIdx].text);
      }
    }

    if (state.trip.progress >= 1) {
      speak(`Arrived safely at ${state.to?.name || "destination"}!`);
      showToast(`Arrived safely at ${state.to?.name || "destination"}!`, 4500);
      addLog("ARRIVED", `Completed live trip to ${state.to?.name || "destination"}.`, "safe");
      stopLiveTrip();
      return;
    }

    state.trip.rafId = requestAnimationFrame(tickTrip);
  }

  // ---------- 3. Family Contact & 1-Tap WhatsApp SOS (with Battery %) ----------
  function initBatteryAndFamily() {
    if (els.familyName) els.familyName.value = state.family.name || "";
    if (els.familyPhone) els.familyPhone.value = state.family.phone || "";
    if ("getBattery" in navigator) {
      navigator.getBattery().then((bat) => {
        const upd = () => {
          state.batteryPct = Math.round(bat.level * 100);
          if (els.batteryBadge) els.batteryBadge.textContent = `🔋 ${state.batteryPct}%`;
        };
        upd();
        bat.addEventListener("levelchange", upd);
      }).catch(() => {});
    }
  }

  function saveFamilyContact() {
    const name = (els.familyName.value || "").trim() || "Family";
    const phone = (els.familyPhone.value || "").replace(/\D/g, "");
    if (phone.length < 10) {
      showToast("Enter a valid 10-digit mobile number.");
      return;
    }
    state.family = { name, phone };
    saveJson(FAMILY_KEY, state.family);
    showToast(`Saved ${name} (${phone}) for 1-tap SOS!`);
    addLog("FAMILY", `Emergency contact saved: ${name}.`, "safe");
  }

  function sendFamilyWhatsApp(kind) {
    const rt = state.routes[state.activeRouteIdx];
    const mapLink = `https://www.openstreetmap.org/?mlat=${state.from.lat}&mlon=${state.from.lon}#map=15/${state.from.lat}/${state.from.lon}`;
    const bat = state.batteryPct !== null ? `\nBattery: ${state.batteryPct}%` : "";
    const etaLine = rt ? `\nRoute: ${rt.summary} (${rt.distKm} km, ETA ${rt.etaMin} min)` : "";
    const msg = kind === "sos"
      ? `🆘 EMERGENCY SOS (PathShift)\nI need help! Current location:\n${state.from.name}\n${mapLink}${etaLine}${bat}\nTime: ${new Date().toLocaleTimeString()}`
      : `✅ I'm Safe (PathShift)\nUpdate from ${state.from.name}\n${mapLink}${etaLine}${bat}`;

    const cleanPhone = (state.family.phone || "").replace(/\D/g, "");
    const targetPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    if (targetPhone) {
      window.open(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      addLog(kind === "sos" ? "SOS SENT" : "SAFE PING", `Opened WhatsApp message for ${state.family.name || targetPhone}.`, kind === "sos" ? "danger" : "safe");
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(msg).catch(() => {});
      showToast("No family phone saved — message copied! Paste into WhatsApp/SMS.");
    }
  }

  // ---------- 4. Real Camera / Photo Fog Visibility Analyzer (Canvas Haze Math) ----------
  async function toggleCamera() {
    if (state.camStream) {
      state.camStream.getTracks().forEach((tr) => tr.stop());
      state.camStream = null;
      els.camWrap.hidden = true;
      els.btnStartCam.textContent = "📸 Camera";
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Camera not supported here — use Upload Photo instead!");
      return;
    }
    try {
      state.camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      els.camVideo.srcObject = state.camStream;
      els.camWrap.hidden = false;
      els.btnStartCam.textContent = "✖ Close Cam";
    } catch (_) {
      showToast("Camera permission blocked — try Upload Photo!");
    }
  }

  function analyzeCameraFrame() {
    if (!state.camVideo.videoWidth) return;
    const c = els.hazeCanvas;
    c.width = 160; c.height = 120;
    const ctx = c.getContext("2d");
    ctx.drawImage(state.camVideo, 0, 0, c.width, c.height);
    analyzeCanvasHaze(ctx, c.width, c.height);
  }

  function analyzeUploadedPhoto(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = els.hazeCanvas;
      c.width = 160; c.height = 120;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, c.width, c.height);
      analyzeCanvasHaze(ctx, c.width, c.height);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function analyzeCanvasHaze(ctx, w, h) {
    const mode = els.camCheckMode ? els.camCheckMode.value : "all";
    const data = ctx.getImageData(0, 0, w, h).data;
    const n = w * h;
    let sumLum = 0, sumSat = 0;
    let firePixels = 0, smokePixels = 0;
    let lowerWaterPixels = 0, lowerTotal = 0;
    const lowerStartY = Math.floor(h * 0.52);
    const lums = new Float32Array(n);
    let lowerLumSum = 0, lowerVarSum = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const i = p * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        lums[p] = lum;
        sumLum += lum;
        sumSat += sat;

        // Fire / Flame heuristic: bright warm orange-red pixels
        if (r > 195 && g > 75 && g < 210 && b < 110 && (r - b) > 95) firePixels++;
        // Thick grey-white smoke heuristic
        if (lum > 145 && sat < 0.14 && y < h * 0.65) smokePixels++;

        // Lower road surface flood / standing-water heuristic
        if (y >= lowerStartY) {
          lowerTotal++;
          lowerLumSum += lum;
          const murkyBrown = r > 70 && r < 170 && g > 65 && g < 160 && b > 50 && b < 145 && Math.abs(r - g) < 28 && r > b;
          const muddyBlue = b >= r && sat > 0.08 && sat < 0.45 && lum > 70 && lum < 190;
          if (murkyBrown || muddyBlue) lowerWaterPixels++;
        }
      }
    }

    const avgLum = sumLum / n;
    const avgSat = sumSat / n;
    let varSum = 0;
    for (let p = 0; p < n; p++) varSum += (lums[p] - avgLum) ** 2;
    const contrast = Math.sqrt(varSum / n);

    const lowerAvg = lowerTotal ? lowerLumSum / lowerTotal : avgLum;
    for (let p = lowerStartY * w; p < n; p++) lowerVarSum += (lums[p] - lowerAvg) ** 2;
    const lowerStd = lowerTotal ? Math.sqrt(lowerVarSum / lowerTotal) : contrast;

    // 1. Night / Darkness Score (0-100)
    const nightScore = Math.max(0, Math.min(100, Math.round((1 - Math.min(1, avgLum / 115)) * 100)));

    // 2. Fog / Low Visibility Score (0-100)
    const isTooDark = avgLum < 58;
    const fogScore = isTooDark ? 0 : Math.max(0, Math.min(100, Math.round(
      (1 - Math.min(1, contrast / 68)) * 55 +
      (1 - Math.min(1, avgSat / 0.45)) * 30 +
      (avgLum > 120 ? 15 : 0)
    )));

    // 3. Flood / Waterlogging Score (0-100) — flat murky/reflective lower half
    const waterRatio = lowerTotal ? lowerWaterPixels / lowerTotal : 0;
    const flatness = 1 - Math.min(1, lowerStd / 55);
    const floodScore = isTooDark ? 0 : Math.max(0, Math.min(100, Math.round(waterRatio * 68 + flatness * 32)));

    // 4. Fire / Smoke Score (0-100)
    const fireRatio = firePixels / n;
    const smokeRatio = smokePixels / n;
    const fireScore = Math.max(0, Math.min(100, Math.round(Math.min(1, fireRatio / 0.035) * 75 + Math.min(1, smokeRatio / 0.35) * 25)));

    // Determine primary alert based on selected mode
    let level = "safe", icon = "☀️", title = "Clear Road Conditions", pinType = null, estNote = "No major hazard detected.";
    if (mode === "night" || (mode === "all" && isTooDark && fireScore < 45)) {
      level = nightScore >= 55 ? "warn" : "safe";
      icon = "🌙";
      title = nightScore >= 55 ? "Low-Light / Night Road Detected" : "Sufficient Daylight";
      estNote = nightScore >= 55 ? "Use headlights & check live 6-Hour Weather Predictor for night fog." : `Brightness ${Math.round(avgLum)}/255.`;
    } else if (mode === "fire" || (mode === "all" && fireScore >= 52)) {
      level = fireScore >= 52 ? "danger" : fireScore >= 30 ? "warn" : "safe";
      icon = fireScore >= 30 ? "🔥" : "☀️";
      title = fireScore >= 52 ? "Possible Fire / Smoke Detected!" : fireScore >= 30 ? "Slight Smoke / Warm Glow" : "No Fire / Smoke Detected";
      pinType = fireScore >= 52 ? "block" : null;
      estNote = fireScore >= 52 ? "Stay clear & call 101 (Fire) / 112 immediately!" : "Looks safe from flame/smoke anomalies.";
    } else if (mode === "flood" || (mode === "all" && floodScore >= 66)) {
      level = floodScore >= 66 ? "danger" : floodScore >= 48 ? "warn" : "safe";
      icon = floodScore >= 48 ? "🌊" : "🛣️";
      title = floodScore >= 66 ? "Possible Waterlogging / Flood!" : floodScore >= 48 ? "Wet / Reflective Road Surface" : "No Flood Detected";
      pinType = floodScore >= 66 ? "flood" : null;
      estNote = floodScore >= 66 ? "Do NOT drive through deep water — take alternate route!" : "Road surface looks reasonably dry.";
    } else {
      level = fogScore >= 68 ? "danger" : fogScore >= 45 ? "warn" : "safe";
      icon = fogScore >= 68 ? "🌫️" : fogScore >= 45 ? "⛅" : "☀️";
      title = fogScore >= 68 ? "Dense Fog / Heavy Haze Detected!" : fogScore >= 45 ? "Light Mist / Reduced Visibility" : "Clear Daytime Road View";
      pinType = fogScore >= 45 ? "fog" : null;
      estNote = fogScore >= 68 ? "Est. visibility < 1.5 km. Slow down & turn ON fog lights." : fogScore >= 45 ? "Est. visibility 2–4 km." : "Est. visibility 6–10 km.";
    }

    const barColor = (v) => (v >= 66 ? "#ef4444" : v >= 42 ? "#f59e0b" : "#22c55e");
    const makeBar = (lbl, val) => `
      <div class="haze-bar-item">
        <div class="haze-bar-top"><span>${lbl}</span><span>${val}%</span></div>
        <div class="haze-bar-track"><div class="haze-bar-fill" style="width:${val}%;background:${barColor(val)};"></div></div>
      </div>`;

    els.hazeResult.hidden = false;
    els.hazeResult.className = `haze-result lvl-${level}`;
    els.hazeResult.innerHTML = `
      <strong>${icon} ${title}</strong><br/>
      <small style="color:#cbd5e1;">${estNote} <span style="opacity:0.7;">(Visual heuristic check)</span></small>
      <div class="haze-bars">
        ${makeBar("🌫️ Fog", fogScore)}
        ${makeBar("🌊 Flood", floodScore)}
        ${makeBar("🔥 Fire", fireScore)}
        ${makeBar("🌙 Night", nightScore)}
      </div>
      ${pinType ? `<div style="margin-top:6px;"><button type="button" class="solver-act-btn sos" id="btnPinDetectedHazard">📍 Pin ${pinType.toUpperCase()} Hazard on Map</button></div>` : ""}
    `;

    const pinBtn = els.hazeResult.querySelector("#btnPinDetectedHazard");
    if (pinBtn) {
      pinBtn.addEventListener("click", () => {
        state.hazards.push({
          id: "cam_" + Date.now(), type: pinType,
          lat: state.from.lat, lon: state.from.lon,
          radius: (HAZARD_META[pinType] || HAZARD_META.fog).radius,
          verified: 1, expiresAt: Date.now() + HAZARD_TTL_MS,
          note: `Camera check alert: ${title}`
        });
        saveJson(HAZARDS_KEY, state.hazards);
        if (liveChannel) liveChannel.postMessage({ type: "hazards_sync", hazards: state.hazards });
        renderActiveHazards();
        updateSafetyBanner();
        if (state.to) findSafeRoutes();
        showToast(`${pinType.toUpperCase()} hazard pinned from camera check!`);
      });
    }
    addLog("CAMERA", `Road check: ${title} (Fog ${fogScore}%, Flood ${floodScore}%, Fire ${fireScore}%, Night ${nightScore}%).`, level === "danger" ? "danger" : level === "warn" ? "warn" : "safe");
    speak(`Road check complete. ${title}. ${estNote}`);
  }

  function startAutoMonitoring() {
    clearInterval(state.autoTimer);
    // Automatically refresh live weather & expire old hazards every 2 minutes!
    state.autoTimer = setInterval(() => {
      pruneExpiredHazards();
      if (!state.isOfflineMode && navigator.onLine && state.from) {
        fetchLiveWeather(state.from.lat, state.from.lon);
      }
    }, 120000);
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && (location.protocol === "http:" || location.protocol === "https:")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  function init() {
    pruneExpiredHazards();
    els.fromInput.value = state.from.name;
    applyI18n();
    bindEvents();
    renderActiveHazards();
    renderLogs();
    initBatteryAndFamily();
    registerServiceWorker();
    if (initRealMap()) {
      autoDetectLocation(false); // Fully automated on startup!
      startAutoMonitoring();
    }
  }

  init();
})();
