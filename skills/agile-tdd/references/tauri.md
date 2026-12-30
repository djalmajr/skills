# Tauri MCP validation (project type)

Read when the `tauri` project type is active. Knowhow from real Tauri debug/test sessions — read before touching `src-tauri/src/**` or `src/{routes,components,hooks}/**` in a Tauri-detected repo.

## Toolbox (canonical references)

- `mcp__tauri__driver_session(start)` — always first; webview tools assume an active session
- `mcp__tauri__webview_screenshot` — canonical "I opened the screen" signal; pass `windowId="main"` (Tauri apps usually have `main` + `tray-panel`)
- `mcp__tauri__webview_execute_js` — invokes longer than the JS executor timeout (≈seconds): fire-and-forget `window.__TAURI_INTERNALS__.invoke(cmd, args).then(r => window.__last = r)`; poll DB/screenshot instead of `await`-ing
- `mcp__tauri__webview_interact` / `webview_find_element` / refs in `webview_dom_snapshot` — depend on `window.__MCP__.resolveRef`, **undefined after dev-server HMR reload**; prefer `document.querySelector(...).click()` via `webview_execute_js`

## Rebuild flow

- Rust change → `touch src-tauri/src/<file.rs>` forces `tauri-dev` rebuild (cargo mtime watcher)
- Wait for `Finished` + `MCP Bridge plugin initialized` in dev output before re-running MCP calls; HMR covers frontend only
- Claude Code: prefer `Monitor` with `tail -f tauri.log | grep --line-buffered -E "Finished|error\\[|MCP Bridge plugin initialized"`

## Validation patterns

- **DB direct read** — cheaper than `invoke()` for state: `sqlite3 <workspace>/<app>.db "SELECT ..."`
- **GPU offload check** — `ps -p $(pgrep -x <app-name>) -o pcpu,etime`: Metal/CUDA apps show low CPU (5–15%) when GPU works; CPU-only fallback 200–400%
- **Visual check** — `location.assign('/route/...')` via `webview_execute_js`, wait ~500ms, `webview_screenshot`

## Known gotchas

Per-project in-tree fixes (e.g. `wiki/technical/tauri-gotchas.md` under the LLM wiki pattern) carry the project list; below are the patterns (paths vary per project).

- **whisper-rs 0.14.x `set_abort_callback_safe` type confusion** — v0.14.4 instantiates the trampoline with the original closure type, but `user_data` is written as `Box<dyn FnMut() -> bool>`; wrong layout → garbage bools, whisper aborts at 0–5% with error `-6`. Workaround: `unsafe` `set_abort_callback` + `set_abort_callback_user_data`, hand-written trampoline matching the stored type:

  ```rust
  unsafe extern "C" fn abort_trampoline(ud: *mut std::ffi::c_void) -> bool {
      let f = &mut *(ud as *mut Box<dyn FnMut() -> bool>);
      f()
  }
  let closure: Box<dyn FnMut() -> bool> = Box::new({
      let cancel = cancel.clone();
      move || cancel.load(Ordering::Relaxed)
  });
  let ud = Box::into_raw(Box::new(closure)) as *mut std::ffi::c_void;
  unsafe {
      params.set_abort_callback(Some(abort_trampoline));
      params.set_abort_callback_user_data(ud);
  }
  ```

- **Background jobs stuck `running` after binary kill** — tokio task dying mid-flight (cargo restart, crash) never terminal-updates its DB row. Reconcile at pool-open:

  ```rust
  // db::open_pool, after schema migration
  sqlx::query(
      "UPDATE jobs SET status='cancelled',
           error_message=COALESCE(error_message,'interrupted by app restart'),
           finished_at=?
       WHERE status IN ('running','pending')"
  ).bind(now_iso()).execute(&pool).await?;
  ```

- **Modal libraries coupling `open` to data** (e.g. Base UI Dialog, some Radix patterns) — data prop `null` in the same render `open` flips false unmounts before close animation; pointer-events stay trapped on `document.body`, page unclickable. Decouple `open` (boolean) from data; defer data clear via `setTimeout(..., 200)` (or library `onCloseComplete`).

- **`CREATE TABLE IF NOT EXISTS` no-op on existing tables** — reused workspaces/DBs miss new schema columns; symptom `no such column` after upgrade. Fix: explicit `ALTER TABLE … ADD COLUMN IF NOT EXISTS` per drift, or, only for a disposable test database, recreate it. Never drop a workspace database on your own: show the user which file it is, back it up and wait for their yes.

- **`hound::WavReader` decodes WAV only** — `.mp3`/`.mp4`/`.m4a`/`.webm`: pipe through ffmpeg to `f32le @ 16 kHz mono` before Whisper:

  ```rust
  // ffmpeg -hide_banner -loglevel error -nostdin -i <input>
  //   -ac 1 -ar 16000 -f f32le -
  let mut child = Command::new(ffmpeg)
      .args(["-hide_banner","-loglevel","error","-nostdin","-i"])
      .arg(input)
      .args(["-ac","1","-ar","16000","-f","f32le","-"])
      .stdout(Stdio::piped()).spawn()?;
  // read stdout, reinterpret bytes as &[f32]
  ```

## Definition of Done (Tauri)

Per change touching `affected_paths`, in **every affected app** (monorepo: per-app):

1. `cargo check --manifest-path <app>/src-tauri/Cargo.toml --lib` green
2. `bun run typecheck` (or `tsc --noEmit`) green
3. `tauri-dev` showed `Finished` after the last `touch` in `<app>/src-tauri/src/**`
4. Companion test exists (base TDD rule, if applicable)
5. **≥1 `mcp__tauri__webview_screenshot`** after last edit under `<app>/{src-tauri,src}/**`
6. Post-operation state confirmed: DB query, DOM snapshot, or screenshot-visible evidence

`tdd-session-audit.sh` (the `tauri` template) checks (1), (2), (5) automatically; (3), (4), (6) remain agent responsibility.
