/**
 * Example scenario for the narrated-demo-9x16 preset.
 *
 * Every app-specific detail lives here: host, storage state, off-camera
 * preparation, steps, and the two predicates that decide when an answer
 * arrived and when a confirm was applied. Replace the example labels with the
 * ones your UI really exposes; do not copy selectors from another product.
 *
 * The preset records one clip per scenario id, in the order of `steps`.
 * A step may ask `confirm: true` when the assistant proposes a change that the
 * user must approve on camera.
 */
const baseUrl = process.env.BASE_URL ?? "https://app.example.com"

export default {
  baseUrl,
  storageState: process.env.STORAGE_STATE ?? "state.json",

  // Proven 9:16 defaults; override only for a different device target.
  viewport: { width: 405, height: 720 },
  deviceScaleFactor: 2,
  isMobile: true,
  locale: "pt-BR",
  timezoneId: "America/Sao_Paulo",

  dialog: ({ page }) => page.getByRole("dialog").last(),

  ui: {
    input: ({ dialog }) => dialog().getByRole("textbox").last(),
    send: ({ dialog }) => dialog().getByRole("button", { name: "Send" }).last(),
    confirm: ({ dialog }) => dialog().getByRole("button", { name: "Confirm" }).last(),
  },

  // Off camera: land on the workspace, open the assistant, start a clean thread.
  async prepare({ page, dialog, tap, sleep }) {
    await page.goto(`${baseUrl}/workspace`, { waitUntil: "networkidle" })
    await tap(page.getByRole("button", { name: "Open assistant" }))
    await tap(dialog().getByRole("button", { name: "New conversation" }))
    await sleep(800)
  },

  // How many answers the thread already shows, before the next send.
  async answerCount({ dialog }) {
    return dialog().getByRole("button", { name: "Copy answer" }).count()
  },

  // Polled every 500 ms until it returns true (or the 30 s timeout throws).
  async answerArrived({ page, dialog, step, prev }) {
    const busy = await page.locator('[aria-busy="true"]').count()
    if (busy) return false
    if (step.confirm) {
      return (await dialog().getByRole("button", { name: "Confirm" }).count()) > 0
    }
    return (await dialog().getByRole("button", { name: "Copy answer" }).count()) > prev
  },

  // After the confirm tap: the proposal is gone, or a new answer replaced it.
  async applied({ dialog, before }) {
    const confirm = await dialog().getByRole("button", { name: "Confirm" }).count()
    const replies = await dialog().getByRole("button", { name: "Copy answer" }).count()
    return confirm === 0 || replies > before
  },

  transcript: ({ dialog }) => dialog().innerText().catch(() => ""),

  steps: {
    "01-overview": [
      { ask: "Which slots are free tomorrow for a 30-minute service?" },
      { ask: "Block Friday afternoon in my calendar", confirm: true },
    ],
    "02-report": [{ ask: "How much came in over the last 30 days?" }],
  },
}
