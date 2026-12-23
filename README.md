# SECRET METHOD — Creator Workspace

A multi-section responsive website with a browser-based video editor and a Zernio-backed TikTok publishing workflow. Includes email/password authentication.

## Website sections

- `/` — Home dashboard and category navigation
- `/upload` — Video import workspace
- `/editor` — Video processing/export workspace (Lite / Classic / Max, resolutions up to 4K, FPS, codec, filters and audio options)
- `/effects` — Effects Library module landing page (feature module placeholder)
- `/ai-tools` — AI Tools module landing page (feature module placeholder)
- `/tiktok` — TikTok Publisher through Zernio
- `/history` — History module landing page (feature module placeholder)

The navigation and routes are in place. Effects, AI Tools, and History are currently category landing pages; their actual tools and persistent activity feed still need implementation.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set `ZERNIO_API_KEY`. Never put the key in frontend code or commit `.env`.
4. Run `npm start`.
5. Open `http://localhost:3000`.
6. Create the first account. After the first account is created, public registration is closed by default.

## Authentication

Passwords are hashed using Node.js scrypt and random salts. Sessions use HttpOnly, SameSite cookies. The initial account is the site owner. To permit additional registrations, set `ALLOW_REGISTRATION=true` deliberately. Sessions are held in server memory and will be cleared on server restart; users persist in `data/users.json`. Use HTTPS in production.

## Deploy on Render

1. Upload this project to a private GitHub repository.
2. In Render choose **New → Blueprint** and select the repository.
3. Set `ZERNIO_API_KEY` in the service Environment settings.
4. Deploy and open the generated HTTPS website URL.
5. The Blueprint provisions a persistent disk for `data/users.json`.

## TikTok workflow

1. Connect TikTok in your Zernio dashboard.
2. Add the Zernio API key as a server environment variable.
3. Sign in, open `/tiktok`, choose the connected account, add a caption and privacy settings, then confirm the preview/consent.
4. Publish now or schedule.

The backend requires sign-in for TikTok account lookup and publishing. It uploads the processed MP4 to Zernio and submits a post request. Zernio/TikTok may still reject or delay publication; verify final status in Zernio.

## Important deployment boundary

This starter is configured as a private, single-owner workspace: all signed-in users (if registration is manually opened) share the Zernio connection configured on this server. Do not enable public registration or expose the site to the public until per-user Zernio account isolation, authorization, upload quotas, stronger rate limiting, persistent sessions and audit logs are implemented.

## Limits

- FFmpeg WebAssembly is downloaded from a CDN on first use and requires internet access.
- 4K/120 FPS processing can be slow or exceed mobile browser memory.
- This is not AI upscaling or AI frame interpolation. HDR metadata preservation is not guaranteed.
- Effects, AI Tools and History are route-ready placeholders, not complete modules yet.
