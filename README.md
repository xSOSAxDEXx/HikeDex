# HikeDex — personal hiking app

<img src="logo-wordmark.svg" alt="HikeDex logo: Dexter the doodle in front of the White Mountains" width="420">

A mobile-first, offline-first hiking web app (PWA) in plain HTML/CSS/JavaScript. No build step, no frameworks.
**Current focus: Android (Chrome).** iPhone support will come later.

## Status

| # | Feature | Status |
|---|---------|--------|
| 1 | Map + my location, installable, offline app shell | ✅ Built |
| 2 | Hike recorder (GPS track, live stats, saved on device) | ✅ Built |
| 3 | Hike history + detail page (route map, stats, elevation chart) | ✅ Built |
| 4 | Waypoints with notes/photos | ✅ Built |
| 5 | GPX import/export | ✅ Built |
| 6 | Offline map download for an area | ✅ Built |
| P2.1 | Groups: create / join by invite code or link (Supabase) | ✅ Built |
| P2.2 | Live group locations on the map (on/off switch) | ✅ Built |
| P2.3 | Chat & quick statuses ("At summit", "Need help"…) | ✅ Built |
| P2.4 | Shared routes, shared places & meeting point | ✅ Built |
| P2.5 | Safety alerts (member stopped / off-route / not heard from) | ✅ Built |
| P3.1 | Weather at the trailhead (+ US warnings, summit vs. start) | ✅ Built |
| P3.2 | Trail search & place search (OpenStreetMap) | ✅ Built |
| P3.3 | Yearly goals, badges, NH 48 peak-bagging | ✅ Built |
| P3.4 | Garmin FIT import with heart rate | ✅ Built |
| UX | **Home profile + tab bar; Active hike GPS screen** (route following, trail names, junctions, heading-up map) | ✅ Built |
| Look | **White Mountains look**: line icons (no emoji), light & dark mode, serif trail-sign headings, mountain-ridge Home header | ✅ Built |
| App | **Android app** (Capacitor): screen-off GPS, notifications, Health Connect, full backup/restore | ✅ Built (needs signing secrets once) |
| Later | Push notifications when the app is fully closed · Meshtastic radio route · more peak lists · Play Store | Ideas |

## Features

### Look & feel: White Mountains theme
- **Colors** from the White Mountains: spruce green, granite gray, birch-white paper, yellow trail blazes, and fall-maple red for warnings and Finish.
- **Light and dark mode.** Home → **Appearance**: **Auto** follows your phone's dark-mode setting; or choose **Light** or **Dark**. The round button at the top right of Home switches between light and dark instantly. In dark mode the topo map is dimmed about 25% so it's easier on your eyes at night; lines stay readable.
- **Icons**: clean line icons drawn into the app (no emoji, no extra download, work offline). Waypoints show as colored discs with the type's icon (summit green, water blue, trailhead brown, parking navy, viewpoint purple, campsite orange, junction gray, hazard red). Badges are colored medallions.
- **Logo**: Dexter the goldendoodle as a rugged trail dog (shaggy apricot coat and ears, scruffy beard, red-and-black buffalo-check bandana, hiking harness, his blue paw tag) in front of a White Mountains skyline. It's the app icon on your home screen and in the Android app, the browser tab icon, and the badge in the map's top bar.
- **Headings** use a serif font, like a carved trail sign. The active tab gets a little yellow blaze, and the GPS screen's "You're on" sign has a painted blaze.

### App layout: Home · Explore · ▶ Hike · Log · Group
The app opens on **Home**, your hiker profile, with a tab bar along the bottom:
- **🏠 Home**: your name (tap to change), this year's miles / feet climbed / hikes / moving time, goal bars, recent hikes, NH 48 progress and latest badges, your group, and all-time totals. Big **▶ Start a hike** and **🗺 Explore map** buttons. A red banner shows when a hike is in progress.
- **🗺 Explore**: the map with all its tools (trail search, weather, offline maps, waypoints, layers, legend). While recording, a black pill at the bottom says **Open GPS ›**.
- **▶ Hike** (the big middle button): the **Active hike** GPS screen. It turns red and pulses while you're recording.
- **📒 Log**: hikes, places, goals.
- **👥 Group**: your group, sharing, chat.

### Active hike (GPS screen)
1. Tap **▶**. Pick **Just record**, a **saved route**, or a **past hike** to follow, then **Start**. You can also tap **▶ Follow this route on a hike** on any hike's page.
2. While you still have signal, HikeDex saves the OpenStreetMap trail lines for the area (the route plus a ⅓-mile margin, or about 2½ miles around you). After that, trail names work with no signal.
3. On the screen:
   - **You're on: Blue Trail** (and a route it's part of, such as "Appalachian Trail"). It says "Not on a mapped trail" when you're away from every mapped path.
   - **Junction in 0.2 mi: ↑ Blue Trail ↗ Red Trail**. Arrows show which way each trail leaves the junction compared with the way you're walking. The trail you're on is shaded green.
   - **Route progress**: miles done and total, %, miles left, feet still to climb, ETA. The ETA uses your own moving pace after 15 minutes; before that it uses "book time" (2 mph plus 30 min per 1,000 ft).
   - **Off route** (red, with a buzz): shows when you're more than ~150 ft from the route for 3 GPS readings. The arrow points back to the route.
   - **Mini elevation profile** with a blue "you are here" dot; the climbed part is shaded.
   - Big stats (miles, moving time, gain, elevation) and big **Pause / Mark / Finish** buttons.
   - **Tap the handle** at the top of the bottom panel to shrink it to one summary line plus Pause / Mark / Finish; tap again to open it. Your arrow always sits in the middle of the map area you can see.
   - Trail names box says *not loaded*? Tap it (with signal) to try loading them again.
   - **Compass button** (top right): **Heading up** turns the map so the way you face is up, with you low on the screen to see more ahead. **North up** keeps north at the top with a heading arrow; there you can drag the map, then tap **◎ Re-center**.
4. **‹** (top left) leaves the GPS screen; recording keeps going.

### Map legend
**ⓘ Legend** (top right of the map) explains every line and marker: HikeDex's own (your track in red, trail search results in orange, shared group routes as purple dashes, offline areas as blue dashed outlines, waypoints, NH 48 peaks, group members, meeting point) plus the symbols of the base map you're on (USGS Topo: contours with labels in feet, dashed trails, roads, streams, marsh, boundaries; OpenTopoMap contours are in meters). It updates when you switch map layers.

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

### Waypoints (Step 4)
- **Three ways to add one:**
  - 📍 button on the map: marks where you're standing
  - 📍 **Mark** in the recording panel: marks where you're standing and links the waypoint to that hike
  - **Press and hold** anywhere on the map: drops a pin at that spot, e.g. to plan a trailhead or parking spot
- **Each waypoint** has a name, a type, notes and photos. Location and elevation are filled in automatically. Pins dropped by press-and-hold have a **Look up** button for elevation, which needs internet and sends that one spot to Open-Meteo
- **Types:** 🥾 Trailhead, 🅿️ Parking, ⛰️ Summit, 👀 Viewpoint, 💧 Water, ⛺ Campsite, 🔀 Junction, ⚠️ Hazard, 📍 Other. Picking a type renames an unnamed waypoint to match
- **Photos:** 📷 Take photo or 🖼 From gallery (several at once). They're shrunk to 1600 px, roughly 200–400 KB each, and stored on the phone; originals stay in your gallery. Tap a photo to view it full screen or delete it
- **Saving is automatic** when you leave: **Done** or the Android back button. **Delete waypoint** (tap twice) removes it
- **Where they show up:**
  - icons on the main map (tap one to open it; turn them on/off with the layers button → *Waypoints*)
  - the hike's detail page, if they were marked during that hike
  - **Places** tab next to Hikes: every waypoint, newest first, with photo, type and distance from you
- **Legend** under each hike's map: route, start, finish, chart spot, plus the waypoint types on that hike
- Deleting a hike **keeps** its waypoints; they just stop being linked to that hike

### GPX import / export (Step 5)
GPX is the standard file that hiking and GPS apps (Gaia GPS, Garmin, AllTrails, Strava, CalTopo…) use to swap tracks and waypoints.
- **Export one hike:** hike page → **⬇ Export GPX**. The file has the route (a new segment after each pause), times, elevation (whichever source is selected: ground data or GPS), and that hike's waypoints with names, notes and types
- **Export everything:** Hikes → **⬇ Export all** puts every hike, route and waypoint into one file. Use it as a backup; photos are not included because GPX can't hold them
- **Where the file goes:** Android's share menu if Chrome offers it for GPX files, otherwise your **Downloads** folder. Then open it in Gaia, Garmin Connect, Drive, email, etc.
- **Import:** Hikes → **⬆ Import GPX** → pick one or more files:
  - **Recorded tracks** (with times) become hikes with full stats and count in your totals. Pauses/segments are kept
  - **Planned routes** (no times, like most AllTrails downloads) become **Route** entries (purple tag). They show the map, distance, elevation and chart, but no times, and don't count in totals
  - **Waypoints** become Places. The type is guessed from the file's symbol or name (e.g. "Trailhead", "Drinking Water", "Summit"). If the file has a single track, its waypoints are linked to it
  - **Duplicates are skipped** (same start time and distance, or same waypoint name within 16 ft), so re-importing a backup is safe
  - Importing a single hike opens its page; otherwise you get a summary message

### Offline maps (Step 6)
- **New map layers:** **USGS Topo** (now the default) and **USGS Satellite** (aerial photo with contours and trails). Both are public domain, with no use restrictions, US only. OpenTopoMap and Street are still in the layers menu for online browsing, but **can't be downloaded**: OpenStreetMap's tile policy forbids offline downloading, and OpenTopoMap doesn't clearly allow it
- **Download an area:** zoom the map to where you'll hike → tap **⬇** → a dashed outline shows what will be saved. Pick USGS Topo and/or Satellite → see the tile count and size → **Download**
- **Download along a route:** open a hike or imported route → **🗺 Download map around this route**. It saves a strip about ½ mile wide along it
- **Detail:** zoom 8 (region) down to zoom 16 (individual trails and contour lines). A 3×3-mile area is roughly 2–6 MB; a 5-mile route strip roughly 2 MB
- **Limits:** warns above 300 MB, refuses above 1 GB ("zoom in to a smaller area")
- **Progress bar** at the top with **Pause**. It downloads 4 tiles at a time and keeps the screen on. It pauses itself if the connection drops; **Resume** continues where it left off
- **Offline maps screen** (⬇ → *Manage offline maps*): each area's name, maps, size, date and status, with **Show** (zoom to it), **Resume**, **Update** (re-download fresh tiles) and **Delete**. It also shows how much phone storage HikeDex uses
- **Dashed blue outlines** on the map show your saved areas (layers menu → *Offline areas* to hide them)
- **No signal?** If you're inside a saved area while on another map layer, the app switches to your saved USGS map automatically

### Phase 3 — extras
**Weather (3.1).** ☁️ on the map shows weather for the map center. **☁️ Weather at the start** on a hike or route page adds **summit vs. start** temperatures when the route climbs 500 ft+. **☁️ Weather here** on any waypoint.
- Shows right now (temperature, feels-like, wind/gusts, humidity), the next 12 hours (rain chance, gusts), the next 3 days, and sunrise/sunset
- **⚠️ Official US warnings** (winter storm, wind, thunderstorm…) from the National Weather Service appear at the top
- The last forecast for each spot is **saved for offline reading**, labeled with its age (orange if older than 3 hours)
- Data: Open-Meteo (free for non-commercial use, CC BY 4.0) and api.weather.gov

**Trail search (3.2).** 🔎 on the map opens **Explore**:
- **Search a place** ("Mt Major", "Pawtuckaway"): jumps the map there (OpenStreetMap's Nominatim, only when you press Search)
- **🔎 Find trails in this map area:** named trails (orange lines), peaks, trailheads, viewpoints, water, shelters/huts and trail parking in the visible area, for areas up to ~12 × 12 miles. Results stay on the map and in the list until you clear them
- Tap a result for a card: trails → **💾 Save as route** (then *Fix elevation* for the climb) or **🗺 Download map**; places → **💾 Save to my places** or **☁️ Weather**
- Same-named trail pieces are only joined when they actually connect, so two different "Red Trail"s in nearby parks stay separate
- Uses the free Overpass API, so searches run only when you tap. Trail data © OpenStreetMap contributors and can be incomplete

**Goals, badges & peaks (3.3).** Hikes → **Goals** tab:
- **Yearly goals** for miles, elevation gain and hikes (defaults 200 mi / 50,000 ft / 30; tap a number to change it), with a progress bar, a pace marker and "ahead / behind pace by …"
- **NH 48 peak list** with automatic check-off: a summit counts when a recorded hike passes within ~330 ft of it (you get a "Peak bagged!" message after saving). **Tap the circle** to check one off by hand (e.g. hikes from before HikeDex). **Map** zooms to it; *Show these peaks on the map* adds ▲ / ✓ markers. Summit locations are from OpenStreetMap, heights from the AMC list
- **18 badges** (first hike, 10-mile day, 3,000 ft day, early bird, winter hiker, busy month, first 4,000-footer, halfway, NH 48 finisher…)
- Planned routes never count toward goals, badges or peaks

**Garmin import (3.4).** Hikes → **⬆ Import GPX** now also accepts Garmin **.fit** files (Garmin Connect → activity → ⚙️ → *Export Original*, then unzip):
- Keeps pauses, elevation, **heart rate**, cadence and temperature. Hike pages show **average / max heart rate** and a **❤️ heart-rate chart**
- Importing the same activity twice (as FIT or GPX) is skipped
- **Health Connect / Apple Health** aren't reachable from a web app; Health Connect would come with the Android app wrapper

### Android app
The same HikeDex, packaged as a real Android app with native extras. **Built automatically by GitHub** every time the code changes (Actions → *Build Android app*, ~3 min) and published as a **GitHub Release**.
- **Install / update:** on your phone open **https://github.com/xSOSAxDEXx/HikeDex/releases/latest/download/HikeDex.apk** → open the downloaded file → allow "install unknown apps" for Chrome/Files the first time → Install. Updates install **over** the old app and keep your data (same signing key). The app shows a **"new version ready"** banner when there's an update
- **Recording & sharing with the screen off:** while recording or sharing, Android shows a *"HikeDex is recording / sharing"* notification and GPS keeps running in your pocket. No more keeping the screen on. If it stops anyway: Settings → Apps → HikeDex → **Battery → Unrestricted**
- **Notifications:** group messages, 🆘 Need help (urgent channel) and safety alerts appear as Android notifications while HikeDex is in the background (open, recording or sharing). Alerts when the app is **fully closed** need push notifications: a later step
- **Health Connect** (Hikes → ❤️ *Health & app settings*): connect once, then
  - **Add watch heart rate to my hikes**: pulls heart rate recorded by your watch (Galaxy Watch/Samsung Health, Fitbit, Garmin Connect…) for the time of each hike → avg/max + ❤️ chart
  - **Import workouts from other apps** (last 30 days, over 0.1 mi): imported as hikes **without a route**, since Health Connect doesn't share routes between apps
  - Optionally **writes the distance** of hikes you record to Health Connect
- **Built-in code:** works fully offline from the first launch (map and server libraries bundled)
- **Moving your data from Chrome into the app:** in Chrome, Hikes → **💾 Back up everything** → in the app, Hikes → **♻️ Restore backup** → pick the file. Hikes, points, waypoints + photos, goals, peaks and settings come over. Downloaded maps need re-downloading (tap Resume), and re-join your group with its invite code
- **Signing key:** stored as two GitHub repository secrets (`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`); keep the backup copy safe. Losing it would mean uninstalling and reinstalling (back up first)
- Files: `package.json`, `capacitor.config.json`, `android-build/` (build scripts), `.github/workflows/android.yml`, `native.js` (app-only features), `privacy.html` (required by Health Connect)

### Full backup & restore
Hikes → **💾 Back up everything** saves one `.json` file with all hikes + GPS points, waypoints + photos, goals, bagged peaks, offline-area list and settings (share menu or Downloads). **♻️ Restore backup** merges a backup into this phone. Anything already here is skipped, so restoring twice is safe. Not included: downloaded map tiles and group membership.

### Group hiking — Phase 2
**Backend:** Supabase, free plan, project `HikeDex` (us-east-2). The database setup is in `supabase/setup.sql` (also saved as a snippet in the Supabase SQL Editor); the public connection settings are in `config.js`.
- **Hybrid design:** every group message is a small packet (`id, groupId, from, ts, kind, body`). Today packets travel through Supabase; later a **Meshtastic** LoRa radio can be added as a second route for no-signal areas, without changing the rest of the app
- **Step 1 (built):** **👥** button → enter your name → **Create** a group (you get a 6-character invite code) or **Join** with a code. **Share invite link** opens Android's share menu with a link like `…/HikeDex/#/join/K7P2QX`. You'll see the member list, and can change your name or **Leave group** (tap twice; the group is deleted when its last member leaves). The 👥 button turns green while you're in a group
- **Step 2 (built): live locations.** When you're in a group, a **Sharing OFF / ON** switch appears at the top left of the map:
  - **Off by default.** Tap to turn on; the green pulsing light means your position is being shared. It turns itself **off after 12 hours**. If the app closes while sharing, it stays on when reopened, with a message saying so
  - While on, your position goes to the group **every 15 s when you're moving (10 m+)** and **every 60 s when you're stopped**. The **screen stays on** (dim it), because Chrome stops GPS when the screen turns off
  - **Group members** show on your map as colored circles with their initial and name. After 3 minutes without an update they turn grey and show "x min" since their last update. **Tap one** for distance from you, elevation and last update time
  - You see others **even when your own sharing is off** (seeing isn't sharing)
  - Someone who opens the app mid-hike sees everyone right away, because the server keeps each sharer's latest position
  - Turning sharing off removes your dot from everyone's map and deletes your saved position
  - Layers menu → **Group members** hides the dots
- **Step 3 (built): chat and quick statuses.** A **💬** button appears in the top bar when you're in a group, with a red number for unread messages:
  - **Chat screen:** your messages on the right (green), others on the left with their names, grouped by day. Messages from the last 7 days load from the server; the phone keeps up to 300 per group for reading offline
  - **One-tap statuses:** ⛰️ At summit · 🆘 Need help · ⬇️ Heading down · ⏸️ Taking a break · 🚗 Back at car · 👍 All good. Statuses include your **location and elevation**, with a **📍 Show on map** link
  - **🆘 Need help** takes **two taps** (so it isn't sent by accident). Everyone else in the group gets a **flashing red banner** on the map with your name, distance and time, plus a **vibration**. **Show** zooms to your spot
  - **No signal?** Messages show *🕓 waiting for signal* and send automatically when you're back online. Nothing is lost if the app is closed in between
  - If the app is open but you're on another screen, new messages pop up briefly at the top
- **Step 4 (built): shared routes, places and meeting point** (buttons appear only when you're in a group):
  - **Share a route:** open any hike or route → **📤 Share with my group**. It's simplified to at most 600 points (usually a few KB) and appears on everyone's map as a **purple dashed line** (layers menu → *Shared routes*). Tap the line for its name
  - **Share a place:** open a waypoint → **📤 Share with group** (name, type, notes and location; photos stay on your phone)
  - **🚩 Meeting point:** open a waypoint (or press and hold the map to make one) → **🚩 Meeting point**. Everyone gets a red-flag marker plus a **"🚩 Meet: … · 0.6 mi away"** chip under the sharing switch. Tap the chip to zoom to it, or **✕** twice to clear it for everyone. The newest meeting point replaces older ones
  - **In the chat** these show as cards with **Show on map** and **💾 Save to my hikes / Save to my places** (saved routes become purple-tagged *Route* entries; saving twice is caught)
  - Like messages, they wait for signal and send later if you're offline
- **Step 5 (built): safety alerts.** Each phone watches the group members who are sharing:
  - **⏱️ Stopped:** a member hasn't moved more than ~100 ft for **20 minutes**, while their updates are still arriving
  - **🧭 Off route:** a member is more than **330 ft** from the group's route for **5 minutes**. The group's route is the newest route shared in chat in the last 24 h. **You** also get warned if *you* wander off it
  - **📵 Not heard from:** no update from a sharing member for **30 minutes**. Shown as a soft grey notice with no vibration, because no signal is common on trails
  - **Amber banner** with **Show** (zooms to them, or to the route if it's you), **Snooze 30 min** (re-alerts afterwards if it's still true) and **✕** (quiet until the situation changes). Alerts show one at a time; "+2" means more are waiting. Need help stays red and separate
  - **Statuses pause alerts:** ⏸️ *Taking a break* or ⛰️ *At summit* pause that person's stopped alert for 30 min; 👍 *All good* snoozes their alerts for 30 min; 🚗 *Back at car* pauses all their alerts for 3 hours
  - Alerts only work for members with **Sharing ON**, and only on phones with HikeDex open
- **Sign-in is invisible:** each phone gets a private anonymous account. No email or password
- **Security:** Row Level Security, so only members can see a group, its messages and locations; live channels are private to members (tested locally and on the live server)
- **Keeping the free server awake:** a GitHub Action (`.github/workflows/keep-supabase-awake.yml`) pings it every 3 days, because free Supabase projects pause after a week of inactivity. You can also run it by hand: GitHub repo → **Actions** → *Keep Supabase awake* → **Run workflow**
- **Data kept on the server:** only each member's latest location (deleted 24 h after it stops updating) and messages for 7 days

## Files (all in the repo root)
| File | What it is |
|------|-----------|
| `index.html` | The page layout |
| `styles.css` | Look and layout |
| `app.js` | Map, GPS, tab bar and screen logic |
| `home.js` | Home: hiker profile screen |
| `icons.js` | Line icon set, badge medallions, light/dark theme switching |
| `logo-badge.svg`, `logo-wordmark.svg`, `app-icon.svg` | The Dexter logo (round badge, logo with name, square app icon). `icon-*.png` / `apple-touch-icon.png` are made from `app-icon.svg`; `logo-badge-512.png` is a see-through PNG for sharing |
| `nav.js` | Active hike GPS screen: route following, trail names and junctions, heading-up map |
| `recorder.js` | Start/pause/finish, crash recovery, keep-screen-on |
| `history.js` | Hike list, detail page, elevation chart, Fix elevation, rename/delete, legend |
| `waypoints.js` | Waypoints: map icons, editor, photos, Places list |
| `gpx.js` | GPX export (one hike / everything) and import (tracks, routes, waypoints) |
| `offline.js` | Offline maps: USGS layers, area/route downloads, progress, manager, auto-switch |
| `group.js` | Group hiking: sign-in, create/join/leave, invite links, members |
| `live.js` | Live locations: sharing switch, sending, member dots on the map |
| `chat.js` | Group chat, quick statuses, Need-help alert, offline outbox |
| `weather.js` | Weather screen (Open-Meteo forecast, NWS warnings, offline copy) |
| `trails.js` | Explore: trail & place search, result layer, save as route/place |
| `goals.js` | Goals, badges, peak-bagging, peak map layer |
| `peaks.js` | Peak list data (NH 48 summits) |
| `fit.js` | Garmin FIT file reader |
| `backup.js` | Full backup & restore |
| `native.js` | Android-app-only features: background GPS, notifications, Health Connect, update banner |
| `share.js` | Shared routes, shared places, meeting point (map layers, chat cards, save-to-mine) |
| `safety.js` | Safety alerts: stopped, off route, not heard from; snooze; status pauses |
| `config.js` | Supabase project address + public (publishable) key |
| `supabase/setup.sql` | Database tables, security rules and server functions (run once in Supabase) |
| `stats.js` | Distance, moving time, pace, elevation math and GPS clean-up |
| `db.js` | On-phone storage for hikes, GPS points, waypoints, photos and offline-area info |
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
Claude pushes updates straight to the repo, and GitHub Pages republishes in 1–2 minutes. Each release bumps `VERSION` in `sw.js` (currently `v27`); if you edit files yourself, raise that number. On the phone, fully close the app (swipe it away from recent apps) and reopen it. With signal, the app loads its latest files on open (it waits at most 3 seconds, then uses the saved copy). Right after a release, GitHub's delivery network can keep serving the old files for up to ~10 minutes.

## Testing on Android

### Look & feel
1. Reopen the app: no emoji anywhere; icons are clean lines. Home has a dark-green header with a mountain-and-spruce skyline.
2. Tap the moon button (top right of Home): everything goes dark, and the map in Explore is a bit dimmer. Tap the sun to go back.
3. Home → Appearance → **Auto**, then switch your phone's dark mode on/off (Settings → Display): HikeDex follows it.

### Home + Active hike (GPS screen)
1. Open the app. It should open on **Home**. Tap your name to set it.
2. Tap each bottom tab: Explore shows the map, Log shows hikes, Group shows your group. Phone **Back** from any tab returns to Home.
3. At home with signal: tap **▶**, choose **Just record**, then **Start**. Within ~10 seconds a toast should say trail names were saved. Walk on a nearby path or sidewalk trail; the top box should show its name (or "Not on a mapped trail").
4. Tap the **compass button**: the map should turn as you turn your body (Heading up) and stay north-up after another tap.
5. On a real trail: pick a saved route (save one from 🔎 trail search in Explore first), start, and check the **Junction** box and the progress line. Step about 200 ft off the route and the red **Off route** box should appear within a few readings.
6. Tap **‹**: Home shows the red "Hike in progress" banner, and Explore shows the **Open GPS ›** pill. **Finish** opens the saved hike's page.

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

### Step 4: waypoints
1. On the map, tap 📍 → pick a type, add a note, then **Take photo** and **From gallery** → **Done**. An icon appears on the map.
2. Press and hold somewhere else on the map → a new waypoint opens at that spot. Tap **Look up** for its elevation.
3. Start a recording, walk a bit, tap **📍 Mark** → name it → **Done**. Recording keeps going. Finish and save: the hike page shows the waypoint on its map and in its list, plus the legend.
4. **Hikes → Places**: all waypoints listed. Open one, tap a photo, try **Show on map**.
5. Android **back** from the editor saves and returns to where you were.

### Step 5: GPX
1. Open a hike → **⬇ Export GPX**. Either the share menu opens, or the file lands in Downloads. Open it in Gaia/Garmin or email it to yourself to confirm.
2. Hikes → **⬇ Export all** → a backup file with everything.
3. Download a GPX from AllTrails, Gaia or Garmin Connect → Hikes → **⬆ Import GPX** → pick it. A recorded hike shows times and stats; an AllTrails route shows with a purple **Route** tag.
4. Import your backup file again: it should say everything was already saved.

### Phase 3: extras
1. **Weather:** tap ☁️ on the map, or ☁️ on a route or hike page. Check the summit line on a climb. Turn on Airplane mode and reopen: the saved forecast still shows, with its age.
2. **Trail search:** 🔎 → search "Mount Major" → tap the result → 🔎 → **Find trails in this map area**. Orange trails and icons appear. Tap a trail → **Save as route**.
3. **Goals:** Hikes → **Goals**. Change a goal number. Check off a 4,000-footer you've done by hand. Turn on *Show these peaks on the map*.
4. **Garmin:** in Garmin Connect (web), open an activity → ⚙️ → **Export Original** → unzip → in HikeDex **⬆ Import GPX** → pick the .fit file. The hike page shows heart rate.

### Phase 2: live locations
1. Both phones: reopen the app and make sure both are in the same group (👥).
2. Phone A: tap **Sharing OFF** → it turns green, **Sharing ON**.
3. Phone B: within a few seconds, A's colored dot and name appear on the map, with a message "… is sharing their location".
4. Walk around with phone A: B's dot for A should move every ~15 s.
5. Tap A's dot on phone B: you'll see distance, elevation and how recent the update is.
6. Phone A: tap **Sharing ON** to turn it off. A's dot disappears from B ("… stopped sharing").

### Phase 2: chat
1. Both phones in the same group. Phone A: tap **💬** → type a message → **Send**.
2. Phone B: a red **1** appears on 💬 and the message pops up at the top. Open chat to read and reply.
3. Phone A: turn on **Airplane mode** → tap **⛰️ At summit**. It shows "waiting for signal". Turn Airplane mode off: it sends within a few seconds and appears on B with **📍 Show on map**.
4. Phone A: tap **🆘 Need help** twice. Phone B (on the map screen): a red banner appears and the phone vibrates. Tap **Show**.
5. Close and reopen the app on B: the chat history is still there.

### Phase 2: shared routes & meeting point
1. Phone A: open a hike or route → **📤 Share with my group**.
2. Phone B: a purple dashed line appears on the map and a card in 💬 chat. Tap **💾 Save to my hikes**: it opens as a *Route*.
3. Phone A: press and hold the map somewhere → in the waypoint screen tap **🚩 Meeting point** → **Done**.
4. Phone B: a 🚩 flag on the map and a "🚩 Meet: … · x mi away" chip. Tap the chip → map zooms there. Tap **✕** twice → cleared on both phones.
5. Phone A: open a waypoint → **📤 Share with group** → on B, chat card → **💾 Save to my places**.

### Phase 2: safety alerts (real-world test; takes a while)
1. Phone A shares a route with the group (📤 on a route page), then both phones turn **Sharing ON**.
2. **Off route:** walk phone B ~400 ft away from the shared route and stay there 5+ minutes. Phone A shows "🧭 … off the group route", and phone B shows "You're … off the group route".
3. **Stopped:** leave phone B still (sharing on, app open) for 20 minutes. Phone A shows "⏱️ … hasn't moved for 20 min". Tap **Snooze 30 min**.
4. Phone B posts **⏸️ Taking a break**: the stopped alert clears on A.
5. **Not heard from:** turn on Airplane mode on phone B for 30+ minutes. Phone A shows a grey "📵 No update from …".

### Step 6: offline maps
1. Reopen the app: the map should now look like a USGS topo quad (layers menu shows USGS Topo selected).
2. Zoom to a hiking area (a few miles across) → **⬇** → **Download**. Watch the progress bar finish → "saved for offline use".
3. **⬇ → Manage offline maps**: the area is listed as ✅ Ready offline, with its size.
4. Open an imported route or a hike → **🗺 Download map around this route** → Download.
5. **Real test:** turn on **Airplane mode**, close and reopen the app, and pan and zoom inside the saved area: the map should be fully there down to trail level. Outside it there will be blank spots.
6. Switch the layer to OpenTopoMap, turn Airplane mode on, reopen: it should switch to USGS Topo on its own.

## Known issues / platform limits
- **The first open must be online**, so the map library (Leaflet, from unpkg.com) and app files can be saved.
- **Keep the app open and on screen while recording.** Chrome stops giving GPS to web apps when the screen is off or you switch apps. If you do switch away briefly, recording continues when you come back, but that stretch becomes a straight line. Real screen-off tracking needs the Android app wrapper (Capacitor, planned), which would show a "recording" notification like Strava does.
- **Battery**: screen-on plus GPS uses roughly 10–20% per hour depending on the phone. Turn brightness down while recording.
- **Battery Saver** mode may block the keep-screen-on feature. The ☀ chip disappears when that happens.
- **Elevation**: phone GPS elevation is rough. **Fix elevation** uses 90 m ground data, which is usually better for total gain. It can slightly smooth over very steep, narrow features like cliffs or tight switchbacks.
- **Hikes recorded before Step 3** show up in the list normally.
- **Photos live only in this app's storage on your phone.** GPX export (Step 5) carries waypoints and notes but not photos. A full backup that includes photos is a possible later feature.
- **Photo location**: the app uses the waypoint's spot, not the location stored in the photo, because Chrome on Android usually strips it.
- The press-and-hold menu may differ on some Android browsers other than Chrome.
- **Import picker shows all files**, not only .gpx, on purpose: Android often greys out .gpx files when a picker is restricted to them. Non-GPX files are rejected with a message.
- Imported elevation gain is computed by HikeDex (3 m dead-band), so it can differ a little from what Garmin or Gaia show for the same track.
- **Trail names come from OpenStreetMap** volunteers. Most well-known trails are mapped, but some side paths have no name ("Unnamed path") or are missing. A junction only shows where the mapped lines actually connect.
- **Heading up needs the phone's compass.** Hold the phone fairly flat. Near metal or in a car it can point wrong. Without a compass reading, HikeDex uses the direction you've been walking, so the map turns only once you're moving.
- **In Heading-up mode the map can't be dragged** (pinch zoom still works). Switch to North up to look around.
- The off-route buzz only works while the screen is on. With the screen off you won't feel it.
- **Group alerts only arrive while HikeDex is open** (any screen). Notifications when the app is closed need push notifications, a later upgrade.
- **Offline maps are US only** (USGS). Worldwide offline maps would need vector maps (e.g. Protomaps + MapLibre) or a paid map service: a possible later project.
- **Keep the app open while an offline download runs**; it pauses if you leave. Resume continues where it stopped.
- **Not tested against the live USGS server from the build workspace.** If a download fails right away with "could not be reached or does not allow saving" even with good signal, report it; that would mean USGS blocks web apps from saving tiles.
- Downloaded maps take a little storage. Android may clear app data only if the phone runs critically low; HikeDex asks Chrome to keep its data ("persistent storage").
- **Location blocked?** Chrome: tap the icon left of the address → Permissions → Location → Allow. For the installed app: long-press the icon → App info → Permissions → Location.
- **iPhone**: not a focus yet. The map works in Safari, but the recorder is untested there.

## Privacy
Nothing leaves your phone. Hikes and GPS points are stored only in the phone's browser storage for this app. Uninstalling the app or clearing Chrome's site data deletes them. GPX export (Step 5) will let you back them up.
