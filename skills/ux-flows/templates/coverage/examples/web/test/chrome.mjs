import { existsSync } from "node:fs"

const PLACES = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"]

export const findChrome = () => PLACES.find((path) => path && existsSync(path)) ?? null
