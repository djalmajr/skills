# Recording the UI

Playwright `recordVideo` on a **demo script** (no asserts).

## Shape

1. Launch Chromium (`headless: true` is fine; `slowMo ≈ 40`).
2. Context A: sign in, keep `storageState` in memory, close. **No video.** When a preset needs a state file, keep it outside the repository or git-ignored, and delete it after the recording: it holds live cookies.
3. Context B: `storageState` + `recordVideo: { dir, size: viewport }`.
4. Play beats in **narrative** order. Per beat: go to the route, do 0–2 allowed actions, hold until VO+breath+slack elapses.
5. Close page/context so Playwright flushes the webm. Rename to `clips/continuous.webm`.
6. Write `shots.json` markers (start/end ms, beat id, route).

Template: [templates/record.mjs](../templates/record.mjs).

## Why continuous

BGM on concatenated clips clicks at every boundary; one take = one bed. Per-beat files only for VO-only rough cuts (`NO_BGM=1`).

## Cursor overlay

After every navigation (incl. `framenavigated`): hide native cursor (`cursor: none` on `html` + descendants); fixed 40×40 SVG pointer, drop shadow, `pointer-events: none`, max z-index; `window.__demoSetCursor(x, y)` from Playwright `mouse.move`; slight scale-down on `mousedown`. No extra rings — native `:hover`/`:focus`/`:active` emphasis.

## Motion rules

| Do | Don't |
|---|---|
| Move to the control, pause 300–400 ms, click, pause 450–550 ms | Wander, then return |
| Type with 70–90 ms/char after focusing the field | `fill()` instantly (ok for login off-camera) |
| Wheel-scroll with the cursor parked | Drag the pointer just to "show" the page |
| Skip disabled / occupied / forbidden labels | Click notifications, account, logout |

Keep a `forbidden` regex for labels: notification, bell, account, profile, logout, inbox.

## Hydration

SPA/SSR: clicks can precede hydration. Template waits `html[data-hydrated='true']` by default; set `hydration` in `beats.json` to app's signal (`#root` ready, `data-app-ready`, …). Re-install cursor after nav.

## Login

- Credentials only via `DEMO_EMAIL` / `DEMO_PASSWORD` (or a project-specific env name).
- Never commit them. Never bake them into the skill.
- If the app has an org picker after login, handle it in `signIn` — still off-camera.

## Viewport and video

- Default `1440×900`. Larger is slower and rarely more readable in a tutorial.
- `recordVideo.size` must match the viewport or Playwright letterboxes.
- `reducedMotion: "no-preference"` so the app looks like a normal user session.

## Beat timing

```text
holdMs = ceil((wavDuration + breath + 0.9) * 1000)
```

Actions first, sleep remainder. Overrun → next beat late: shorten actions, never speed mux.

## Seed

VO names objects → they must exist. Run demo seed/dedicated screencast fixture before recording. Empty states only if VO is about emptiness.
