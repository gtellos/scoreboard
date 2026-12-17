# Gannitello Arena — 21.5" Touchscreen Wall Scoreboard

A clean, kid-friendly wall scoreboard with official club & country logos, oversized `+`/`−` touch targets, sound effects, confetti bursts, and hands-free voice scoring — ready for the **Apolosign 21.5" Digital Calendar**.

---

## Step 1: Host It on HTTPS (Required for Voice Scoring!)

Android browsers require **HTTPS** to allow microphone access for voice scoring (plain `http://192.168.x.x` on a local network won't enable the mic).

Free, 2-minute static hosting options (all give automatic HTTPS and zero server maintenance):
- **GitHub Pages:** Push this folder to a GitHub repo → Settings → Pages → Deploy from `main`.
- **Netlify Drop:** Drag and drop `/Users/jgannitello/scoreboard` onto [app.netlify.com/drop](https://app.netlify.com/drop).
- **Cloudflare Pages:** Connect the repo or upload this folder directly.

Your live kiosk URL for this repo (`gtellos/scoreboard`):
```text
https://gtellos.github.io/scoreboard/?kiosk=1&theme=clash
```
*(The `?kiosk=1` parameter hides the desktop frame-preview bar and fills the 21.5" display edge-to-edge.)*

---

## Step 2: Set Up on the Apolosign 21.5" Digital Calendar

1. **Switch to Android Mode:** On the Apolosign, go to `Settings → Mode Switch` and enable **Android Mode** (gives you full Google Play Store & Chrome access, and you can still flip back to Calendar Mode anytime).
2. **Enable the Built-in Microphone:** Go to `Settings → Security & privacy → Privacy Controls → Microphone` and make sure microphone access is turned **On**.
3. **Choose How You Want to Run It Fullscreen:**
   - **Option A — Zero-install Chrome Fullscreen (Free, 30 seconds):**
     1. Open **Google Chrome** on the Apolosign and go to `https://gtellos.github.io/scoreboard/?kiosk=1&theme=clash`.
     2. Tap the `⋮` menu → **Add to Home screen** (the included `manifest.json` launches it true edge-to-edge fullscreen with no address bar).
     3. Tap the **Voice** button once and tap **Allow** on the microphone prompt.
   - **Option B — Dedicated Always-On Kiosk + Photo Screensaver (Fully Kiosk Browser):**
     1. Install **Fully Kiosk Browser** from the Google Play Store.
     2. Set the Start URL to `https://gtellos.github.io/scoreboard/?kiosk=1&theme=clash`.
     3. Enable **Web Audio / Microphone permissions** inside Fully Kiosk's Web Content Settings.
     4. *(Optional)* Configure Fully Kiosk's **Screensaver** so the frame shows family photos when idle and wakes straight back to **Gannitello Arena** on tap!

---

## Voice Commands (Tap Mic Button or Press `V`)
- **Add a goal:** *"Goal Man United"*, *"Man City scores"*, *"Real Madrid plus one"*, *"Point Barcelona"*, *"Left scores"*, *"Right scores"*
- **Fix a mistake:** *"Minus one Man United"*, *"Undo"*
- **Match actions:** *"Swap sides"*, *"Reset score"* / *"New game"*

---

## Local Preview (Mac / Laptop)

```bash
python3 -m http.server 8765
```

Open `http://localhost:8765/?theme=clash` (or `http://localhost:8765/?kiosk=1&theme=clash`).
