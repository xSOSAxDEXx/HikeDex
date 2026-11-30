# HikeDex — personal hiking app

A mobile-first, offline-first hiking web app (PWA) in plain HTML/CSS/JavaScript. No build step, no frameworks.
**Current focus: Android (Chrome).** iPhone support will come later.

## Status

| # | Feature | Status |
|---|---------|--------|
| 1 | Map + my location, installable, offline app shell | ✅ Built |
| 2 | Hike recorder (GPS track, live stats, saved on device) | ✅ Built |
| 3 | Hike history + detail page (route map, stats, elevation chart) | ✅ Built |
| 4 | Waypoints with notes/photos | ⏳ Next |
| 5 | GPX import/export | — |
| 6 | Offline map download for an area | — |
| P2 | Group features (needs a backend) | — |

## Features

### Map (Step 1)
- Full-screen map with **Topo** (OpenTopoMap) and **Street** (OpenStreetMap) layers. Switch with the layers button, top right
- **Locate button**: follows your position. Dragging the map stops following; tap the button to re-center
- GPS accuracy, elevation and coordinates readout. Tap the coordinates to copy them
- Online/Offline badge. Remembers your last map position and layer
- Works offline after the first online visit, including any map area you've already viewed (about the last 5,000 tiles)

### Hike recorder (Step 2)
- **Red Record button** → starts recording. The panel shows time, miles, moving time, pace (min/mi), current elevation, gain, loss and the number of points kept
- **Pause / Resume**. No distance is counted across a pause, and paused time isn't counted
- **Finish** → name the hike, then **Save hike**, **Keep recording** or **Discard** (tap Discard twice to confirm)
- Your route is drawn as a red line on the map
- **Screen stays on** while recording (the "☀ Screen stays on" chip shows it's working)
- **Crash-safe**: every point is saved on the phone as it comes in. If the app closes, crashes or the battery dies, reopening it shows **Unfinished hike found** with Resume / Save / Discard. The time it was closed counts as paused
- After you save, the app opens that hike's detail page

**How the numbers are cleaned up:**
- Readings less accurate than ±65 ft are ignored
- GPS jitter is smoothed with a Kalman filter, a weighted running average that trusts accurate readings more
- A new point is kept only after you've moved at least ~10 ft
- Moving time leaves out stops automatically (gaps over 30 s, or slower than ~0.6 mph)
- Elevation gain/loss only counts once a climb or descent adds up to ~10 ft
- In simulated tests on a switchback trail, distance came out within about 5% and moving time within about 10%. Elevation gain ran 0–20% high, depending on how noisy the GPS was

### Hike history (Step 3)
- **Hikes** button (top right) → list of saved hikes, newest first, with totals for **this year** and **all time** (hikes, miles, moving time, elevation gain)
- Tap a hike → **detail page**:
  - Route map with a green start dot and a black finish dot
  - Stats: miles, moving time, total time, pace, average mph, GPS points, gain, loss, high and low point
  - **Elevation chart** (feet vs. miles). Drag your finger along it and a blue dot shows that spot on the map
  - **Fix elevation** (needs internet): looks up ground elevation along your route from Open-Meteo, a free service with no account needed. It uses Copernicus DEM GLO-90 data and recalculates gain/loss and the chart. Switch between **Ground data** and **Phone GPS** at any time; both are kept. This sends the route's coordinates to Open-Meteo, and only when you tap the button
  - **Rename**, and **Delete hike** (tap twice to confirm)
- The **Android back button** works: detail → list → map

## Files (all in the repo root)
| File | What it is |
|------|-----------|
| `index.html` | The page layout |
| `styles.css` | Look and layout |
| `app.js` | Map, GPS and screen logic |
| `recorder.js` | Start/pause/finish, crash recovery, keep-screen-on |
| `history.js` | Hike list, detail page, elevation chart, Fix elevation, rename/delete |
| `stats.js` | Distance, moving time, pace, elevation math and GPS clean-up |
| `db.js` | On-phone storage for hikes and GPS points |
| `sw.js` | Service worker: saves app files and map tiles for offline use |
| `manifest.webmanifest` | Lets phones install it like an app |
| `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | App icons |

## Setup: publish on GitHub Pages (free, HTTPS)
GPS in the browser only works on an `https://` address, so it's hosted on GitHub Pages.

1. Go to github.com → **+** (top right) → **New repository**. Name it `HikeDex` (already done ✅), make it **Public**, click **Create repository**.
2. On the repo page click **Add file → Upload files**.
3. Pick **all the files** in this folder (unzip first), then **Commit changes**.
4. **Settings → Pages**. Set Source = **Deploy from a branch**, Branch = **main**, folder = **/ (root)**, then **Save**.
5. Wait 1–2 minutes. Your app is at **https://xsosaxdexx.github.io/HikeDex/** (use the same capital letters).

### Updating to a new version
Claude pushes updates straight to the repo, and GitHub Pages republishes in 1–2 minutes. Each release bumps `VERSION` in `sw.js` (currently `v4`); if you edit files yourself, raise that number. On the phone, fully close the app (swipe it away from recent apps) and reopen it. Sometimes it takes two reopens.

## Testing on Android

### Step 1: map
1. Open the URL in **Chrome** → tap the locate button → **Allow**. A blue dot appears with an accuracy circle.
2. **Install**: Chrome ⋮ menu → **Add to Home screen** / **Install app**. Open it from the icon.
3. Offline: browse an area, turn on **Airplane mode**, close and reopen. The map and blue dot should still work.

### Step 2: recorder
1. **Short walk**: go outside, tap the red button, and walk around your yard or block for 5–10 minutes.
   - The red line should follow your path, and the screen shouldn't turn off
   - Stand still for a minute: distance and moving time should stop growing (elevation may wobble slightly)
2. **Pause test**: Pause, walk 50 ft, Resume. There should be a gap in the line and no distance added for it.
3. **Crash test**: while recording, swipe the app away from recent apps, then reopen it. You should see **Unfinished hike found**. Tap **Resume recording**.
4. **Finish**: tap **Finish**, give it a name, **Save hike**. You should get a "Saved" message.
5. **Sanity check**: walk a route you know (a measured track lap is 0.25 mi) and compare.

### Step 3: history
1. Tap **Hikes** → your saved walk(s) should be listed, with this year's totals at the top.
2. Tap a hike → check the route map, stats and elevation chart. Drag along the chart: the blue dot should move along the route.
3. Tap **Fix elevation** (with signal) → gain/loss should update, and a Ground data / Phone GPS switch appears.
4. **Rename** it, then go back: the list shows the new name.
5. Press Android **back**: detail → list → map.
6. Turn on Airplane mode: the list and detail pages still work. Map tiles show only for areas you've viewed before.

## Known issues / platform limits
- **The first open must be online**, so the map library (Leaflet, from unpkg.com) and app files can be saved.
- **Keep the app open and on screen while recording.** Chrome stops giving GPS to web apps when the screen is off or you switch apps. If you do switch away briefly, recording continues when you come back, but that stretch becomes a straight line. Real screen-off tracking needs the Android app wrapper (Capacitor, planned), which would show a "recording" notification like Strava does.
- **Battery**: screen-on plus GPS uses roughly 10–20% per hour depending on the phone. Turn brightness down while recording.
- **Battery Saver** mode may block the keep-screen-on feature. The ☀ chip disappears when that happens.
- **Elevation**: phone GPS elevation is rough. **Fix elevation** uses 90 m ground data, which is usually better for total gain. It can slightly smooth over very steep, narrow features like cliffs or tight switchbacks.
- **Hikes recorded before Step 3** show up in the list normally.
- Map tiles come from free community servers (OpenStreetMap / OpenTopoMap). Normal personal use is fine. Bulk download for offline areas (Step 6) needs care with their usage rules.
- **Location blocked?** Chrome: tap the icon left of the address → Permissions → Location → Allow. For the installed app: long-press the icon → App info → Permissions → Location.
- **iPhone**: not a focus yet. The map works in Safari, but the recorder is untested there.

## Privacy
Nothing leaves your phone. Hikes and GPS points are stored only in the phone's browser storage for this app. Uninstalling the app or clearing Chrome's site data deletes them. GPX export (Step 5) will let you back them up.
