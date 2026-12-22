# PathShift RealWorld — *The Fog Descends*

A **real-world, public-ready, adaptive safe navigation web app (PWA)** built for everyone — in **English & தமிழ் (Tamil)** — with **live OpenStreetMap, real turn-by-turn routing, live weather/fog visibility alerts, community hazard reporting, voice guidance, and automatic offline fallback**.

## How to Run (Zero `npm install` Needed!)

### Option 1 — Terminal (`npm start`)
```powershell
npm start
```
Then open **`http://localhost:3000`** in Chrome / Edge.

### Option 2 — VS Code Live Server
Click **Go Live** in the bottom-right corner of VS Code.

## Real-World Features (Free, No API Keys Required!)
- **Real OpenStreetMap (Leaflet.js):** Search any street, city, or landmark worldwide (Nominatim API) or click **📍 Use My GPS**.
- **Real Turn-by-Turn Routing (OSRM):** Live road routes, distance, ETA, and alternate paths for **Car / Auto**, **2-Wheeler**, and **Walk**.
- **Live Weather & Fog Detection (Open-Meteo):** Real temperature, visibility (km), wind, and rain — auto-alerts if real fog/low visibility (< 2 km) is detected!
- **Community Hazard Reporting:** Click **Fog / Flood / Road Block / Accident** and tap any road on the map to warn others and automatically re-score alternate routes. Saved locally in `localStorage`.
- **Everyone-Friendly Accessibility:**
  - **EN | தமிழ்** instant language switch
  - **Voice Guidance** (Web Speech API, `en-IN` / `ta-IN`)
  - **Share Alert** (WhatsApp / SMS copyable emergency summary)
  - **PWA Installable** (`manifest.json` + `sw.js`)
- **Offline Fallback (*The Fog Descends!*):** If internet disconnects, it seamlessly switches to the built-in local **Dijkstra safe corridor map** (`data.js` + `routing.js`) instead of showing a blank page.

## Quick Hackathon Demo (60 Seconds)
1. Run `npm start` and open `http://localhost:3000` (loads **Chennai Central → Velachery** live route).
2. Point out **live weather visibility** and real **street directions**.
3. Switch language to **தமிழ்** & toggle **Voice ON**.
4. Click **Simulate Fog** (or press **`F`**) → drops a dense fog bank right on the active real-world route, flashes a warning, speaks aloud, and automatically picks the safest alternate road!
5. Click **Report a Hazard** (`Flood` / `Road Block`) and tap any road on the map to show live adaptation.
6. Disconnect internet (or test offline) to show the built-in **Offline Safe Corridor Fallback**.

## Files
| File | Purpose |
|---|---|
| `package.json` & `server.js` | Zero-dependency local HTTP server (`npm start`) |
| `index.html` & `styles.css` | Responsive real-world web app UI |
| `app.js` | Leaflet map, Nominatim search, OSRM routing, Open-Meteo weather, voice, share, offline switcher |
| `i18n.js` | English & தமிழ் (Tamil) translations |
| `data.js` & `routing.js` | Built-in offline Dijkstra safe corridor fallback engine |
| `manifest.json`, `sw.js`, `icon.svg` | PWA install & offline app shell cache |
