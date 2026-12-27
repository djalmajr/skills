// What is shown of a config, where any text may be a secret, and what the examples of the documentation give.
import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { inspect } from "../skills/qa-workflow/scripts/destinations.mjs"
import { cleanUp, doctor, fixture } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const J = JSON.stringify
const said = (files) => { const [place] = inspect(fixture(files)).destinations; return { place, text: place.targets.map(({ opens }) => opens).concat(place.doubts ?? []).join(" | ") } }
const ofCommand = (command) => said({ "package.json": { private: true, scripts: { "dev:web": "x" } }, "index.html": "", "tools/a.txt": "", "playwright.config.ts": `export default { webServer: { command: ${J(command)} } }` }).text.match(/webServer\.command: (.*?)\)?$/)[1]

// ---- a secret is always the word S3CRET ----

const web = 'import { web } from "@e2e-dev/web";\n'
const url = (u) => web + `export default { targets: [{ engine: web(), app: { url: ${u} } }] }`
const args = (...a) => web + `export default { targets: [{ engine: web(), app: { url: 'http://localhost:1', command: { executable: 'npx', args: ${JSON.stringify(a)} } } }] }`
const pw = (c) => ["playwright.config.ts", `export default { webServer: { command: ${JSON.stringify(c)}, url: 'http://localhost:1' } }`]
const cases = {
  "user and password in the address": url("'https://joe:S3CRET@host/x'"),
  "password with @": url("'https://joe:a@S3CRET@host/x'"),
  "only a token as user": url("'https://S3CRET@host'"),
  "token in the query": url("'http://localhost:1/?token=S3CRET&x=1'"),
  "token in the fragment": url("'http://localhost:1/#access_token=S3CRET'"),
  "default of a variable": url("process.env.U ?? 'https://joe:S3CRET@host'"),
  "template": url("`https://joe:S3CRET@${process.env.H}/`"),
  "function with a password field": url("login({ user: 'joe', password: 'S3CRET' })"),
  "variable of the command": pw("API_KEY=S3CRET npm start"),
  "variable with quotes and spaces": pw("API_KEY='a S3CRET' npm start"),
  "cross-env": pw("cross-env TOKEN=S3CRET vite"),
  "--token value": args("serve", "--token", "S3CRET"),
  "--token=value": args("serve", "--token=S3CRET"),
  "--password with two words as one argument": args("serve", "--password", "one S3CRET"),
  "--pass value": args("serve", "--pass", "S3CRET"),
  "--pwd value": args("serve", "--pwd", "S3CRET"),
  "--credentials value": args("serve", "--credentials", "S3CRET"),
  "-p value": args("serve", "-p", "S3CRET"),
  "--header Authorization": args("proxy", "--header", "Authorization: Bearer S3CRET"),
  "-H x-api-key in a string": pw("proxy -H 'x-api-key: S3CRET' http://localhost:1"),
  "-u user:password": pw("proxy -u joe:S3CRET http://localhost:1"),
  "--basic user:password": pw("serve --basic joe:S3CRET"),
  "database address": pw("serve --db postgres://joe:S3CRET@db/x"),
  "docker -e": pw("docker run -e DB_PASSWORD=S3CRET app"),
  // More places for a secret than the usual options.
  "attached to a short option": args("serve", "-pS3CRET"),
  "option that looks like a known one": args("serve", "--port", "S3CRET", "--host=joe:S3CRET@host", "--config", "joe:S3CRET@x"),
  "positional word": pw("login S3CRET"),
  "positional word after a script": pw("npm run dev -- S3CRET"),
  "positional word with a slash": pw("login ab/S3CRET+x=="),
  "base64 as a word": pw("login S3CRET=="),
  "after a separator": pw("export TOKEN=S3CRET && echo S3CRET | login; npm start"),
  "docker exec": pw("docker exec S3CRET"),
  "quote that does not end": pw("serve --password 'one S3CRET"),
  "computed argument before it": web + "export default { targets: [{ engine: web(), app: { url: 'http://localhost:1', command: { executable: 'npx', args: ['serve', '--filter', get(), 'S3CRET'] } } }] }",
  "computed command": web + "export default { targets: [{ engine: web(), app: { command: start('S3CRET') } }] }",
  "computed program": web + "export default { targets: [{ engine: web(), app: { command: { executable: get('S3CRET'), args: ['--pass', 'S3CRET'] } } }] }",
  "default of a command": ["playwright.config.ts", "export default { webServer: { command: process.env.C ?? 'serve --pass S3CRET' } }"],
  "one of two commands": web + "export default { targets: [{ engine: web(), app: { command: ci ? 'serve --pass S3CRET' : 'serve --pwd S3CRET' } }] }",
  "variable of a command object": web + "export default { targets: [{ engine: web(), app: { command: { executable: 'npm', args: ['start'], env: { TOKEN: 'S3CRET' } } } }] }",
  "password with # and ?": url("'https://joe:a#S3CRET@host/x'"),
  "password with a slash": url("'https://joe:a/S3CRET@host/x'"),
  "password cut by a slash": url("'https://joe:S3CRET/a@host/x'"),
  "word after the end of the options": pw("npm run -- S3CRET"),
  "user without a scheme": url("'joe:S3CRET@host'"),
  "call inside a template": url("`https://host/${get('S3CRET')}`"),
  "folder of the command": ["playwright.config.ts", "export default { webServer: { command: 'npm start', cwd: 'https://joe:S3CRET@host' } }"],
}

for (const [name, value] of Object.entries(cases)) test("no secret is shown: " + name, () => {
  const [file, text] = Array.isArray(value) ? value : ["e2e.config.ts", value]
  const { place, text: shown } = said({ "index.html": "", [file]: text })
  assert.match(shown, /(app\.url|app\.command|webServer\.command): /) // it did say what it opens
  assert.doesNotMatch(J(place), /S3CRET/)
})

for (const folder of ["demo", "tests", "a-report"]) test("the reason of a doubt does not write a value with the form of a path: " + folder, () => {
  const { place } = said({ "index.html": "", "playwright.config.ts": `export default { webServer: { command: 'login --pass ${folder}/S3CRET' } }` })
  assert.match(J(place), /it starts a folder of tests, of an example or of a report, which is not this destination/)
  assert.doesNotMatch(J(place), /S3CRET/)
})

test("the header of -H, quoted as in a shell, is not shown", () => {
  assert.equal(ofCommand("proxy -H 'x-api-key: S3CRET'"), "proxy -H ...")
})

test("a value of two words in the arguments is not shown", () => {
  assert.equal(said({ "index.html": "", "e2e.config.ts": args("--password", "one S3CRET") }).text, "app.url: http://localhost:1, app.command: npx --password ...")
})

test("a word that is no path and no script is not shown", () => {
  assert.equal(ofCommand("login S3CRET"), "login ...")
})

test("the doctor shows no secret either", () => {
  const { text } = doctor(fixture({ "index.html": "", "playwright.config.ts": "export default { webServer: { command: 'proxy -u joe:S3CRET ./a.mjs' } }" }))
  assert.match(text, /proxy -u \.\.\. \.\/a\.mjs/)
  assert.doesNotMatch(text, /S3CRET/)
})

test("what helps to compare is shown", () => {
  for (const [command, expected] of [
    ["npm run dev", "npm run dev"],
    ["pnpm --filter @x/site dev -- --port 3000 --host localhost", "pnpm --filter @x/site dev -- --port 3000 --host localhost"],
    ["npm run start --workspace=apps/site", "npm run start --workspace=apps/site"],
    ["pnpm -C tools dev:web && node ./tools/a.mjs", "pnpm -C tools dev:web && node ./tools/a.mjs"],
    ["npx vite tools --config vite.e2e.config.ts --mode test", "npx vite tools --config vite.e2e.config.ts --mode ..."],
    ["cross-env NODE_ENV=test pnpm exec next dev", "cross-env NODE_ENV=... pnpm exec next dev"],
    ["cargo run --manifest-path api/Cargo.toml", "cargo run --manifest-path api/Cargo.toml"],
  ]) assert.equal(ofCommand(command), expected)
  const address = (text) => said({ "index.html": "", "e2e.config.ts": url(text) }).text.match(/app\.url: (.*?)\)?$/)[1]
  assert.equal(address("'http://localhost:3000/a/b'"), "http://localhost:3000/a/b")
  assert.equal(address("process.env.APP_URL ?? 'http://localhost:3000'"), "http://localhost:3000 by default, or process.env.APP_URL")
  assert.equal(address("base"), "base")
  assert.equal(address("'https://joe:a@b@host:8080/x?y=1'"), "https://host:8080/x") // up to the last @
})

// ---- the examples of the documentation of e2e and of Playwright ----

const from = (n, p) => `import type { E2EConfig } from 'e2e';\nimport { ${n} } from '@e2e-dev/${p ?? n}';\n`
const end = " satisfies E2EConfig;"
const page = { "package.json": J({ private: true }), "index.html": "" }
const next = { "package.json": J({ private: true, dependencies: { next: "15" } }) }
const rn = { "package.json": J({ private: true, dependencies: { "react-native": "0.8" } }), "android/app/build.gradle": 'android { defaultConfig { applicationId "com.example.app" } }', "ios/A.xcodeproj/project.pbxproj": "PRODUCT_BUNDLE_IDENTIFIER = com.example.app;" }
const expo = { "package.json": J({ private: true, dependencies: { expo: "54" } }), "app.json": J({ expo: { ios: { bundleIdentifier: "com.example.app" }, android: { package: "com.example.app" } } }) }
const electron = { "package.json": J({ private: true, main: "m.js", devDependencies: { electron: "39" }, build: { mac: {}, win: {}, linux: {} } }) }
const xc = (os) => `productType = "com.apple.product-type.application";\nSDKROOT = ${os};\nPRODUCT_BUNDLE_IDENTIFIER = com.example.app;\n`
const tauri = { ...page, "src-tauri/tauri.conf.json": J({ identifier: "com.example.app", bundle: { targets: "all" } }), "src-tauri/gen/android/x": "", "src-tauri/gen/apple/x": "" }
const command = "command: { executable: 'npm', args: ['run', 'dev'], reuseExisting: true, log: '.e2e/logs/app.log' }"
const examples = [
  ["web: docs/web, first example (APP_URL ?? localhost)", { ...page, "e2e.config.ts": from("web") + `export default { targets: [{ engine: web(), app: { url: process.env.APP_URL ?? 'http://localhost:3000', ${command} } }] }` + end }],
  ["web: quickstart, common options (shared app const, APP_URL)", { ...page, "e2e.config.ts": from("web") + `const app = { url: process.env.APP_URL ?? 'http://localhost:3000', ${command} };\nexport default { targets: [{ name: 'chromium', engine: web({ viewport: { width: 1440, height: 900 } }), app }, { name: 'firefox', engine: web({ browser: 'firefox' }), app }], workers: 4 }` + end }],
  ["web: quickstart, plain", { ...page, "e2e.config.ts": from("web") + `export default { agents: { default: { model: gateway('m') } }, targets: [{ engine: web(), app: { url: 'http://localhost:3000' } }] }` + end }],
  ["web: free port", { ...page, "e2e.config.ts": from("web") + "export default { targets: [{ engine: web(), app: { url: 'http://127.0.0.1:0', command: { executable: 'pnpm', args: ['dev', '--port', '{port}'], env: { PORT: '{port}' } } } }] }" + end }],
  ["web: Next.js page (command by ci)", { ...next, "e2e.config.ts": from("web") + "const ci = !!process.env.CI;\nexport default { targets: [{ engine: web(), app: { url: 'http://localhost:3000', command: ci ? { executable: 'npm', args: ['run', 'start'] } : { executable: 'npm', args: ['run', 'dev'], reuseExisting: true } } }] }" + end }],
  ["web: file as the app", { ...page, "e2e.config.ts": from("web") + "export default { targets: [{ engine: web(), app: { url: pathToFileURL('dist/index.html').href } }] }" + end }],
  ["playwright: npm init playwright, uncommented", { ...page, "playwright.config.ts": "import { defineConfig, devices } from '@playwright/test';\nexport default defineConfig({ testDir: './e2e', use: { baseURL: 'http://localhost:3000' }, projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }], webServer: { command: 'npm run start', url: 'http://localhost:3000', reuseExistingServer: !process.env.CI } });" }],
  ["playwright: two servers", { ...page, "playwright.config.ts": "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ webServer: [{ command: 'npm run start', url: 'http://localhost:3000', name: 'Frontend', timeout: 120 * 1000 }, { command: 'npm run backend', url: 'http://localhost:3333', name: 'Backend' }], use: { baseURL: 'http://localhost:3000' } });" }],
  ["playwright: baseURL by variable", { ...page, "playwright.config.ts": "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ use: { baseURL: process.env.BASE_URL || 'http://localhost:3000' }, webServer: { command: 'npm run dev' } });" }],
  ["mobile: bundleId, both platforms (React Native)", { ...rn, "e2e.config.ts": from("mobile") + "const app = { bundleId: 'com.example.app' };\nexport default { targets: [{ name: 'iphone', engine: mobile({ platform: 'ios' }), app }, { name: 'pixel', engine: mobile({ platform: 'android' }), app }] }" + end }],
  ["mobile: engines in constants (Expo)", { ...expo, "e2e.config.ts": from("mobile") + "const app = { bundleId: 'com.example.app' };\nconst iphone = mobile({ platform: 'ios' });\nconst pixel = mobile({ platform: 'android' });\nexport default { targets: [{ name: 'i', engine: iphone, app }, { name: 'p', engine: pixel, app }] }" + end }],
  ["mobile: bundleId and appPath", { ...rn, "e2e.config.ts": from("mobile") + "export default { targets: [{ engine: mobile({ platform: 'ios' }), app: { bundleId: 'com.example.app', appPath: './build/MyApp.app' } }] }" + end }],
  ["mobile: appPath only", { ...rn, "e2e.config.ts": from("mobile") + "export default { targets: [{ name: 'ios', engine: mobile({ platform: 'ios' }), app: { appPath: './build/MyApp.app' } }] }" + end }],
  ["mobile: Tauri app", { ...tauri, "e2e.config.ts": from("mobile") + "const app = { bundleId: 'com.example.app' };\nexport default { targets: [{ engine: mobile({ platform: 'ios' }), app }, { engine: mobile({ platform: 'android' }), app }] }" + end }],
  ["mobile: Flutter app", { "pubspec.yaml": "dependencies:\n  flutter:\n    sdk: flutter\n", "android/app/build.gradle.kts": 'android { defaultConfig { applicationId = "com.example.app" } }', "ios/Runner.xcodeproj/project.pbxproj": xc("iphoneos"), "e2e.config.ts": from("mobile") + "const app = { bundleId: 'com.example.app' };\nexport default { targets: [{ engine: mobile({ platform: 'ios' }), app }, { engine: mobile({ platform: 'android' }), app }] }" + end }],
  ["mobile: native Android and iOS apps, tests at the root", { "package.json": J({ private: true }), "app/build.gradle.kts": 'plugins { id("com.android.application") }\nandroid { defaultConfig { applicationId = "com.example.app" } }', "ios/A.xcodeproj/project.pbxproj": xc("iphoneos"), "e2e.config.ts": from("mobile") + "const app = { bundleId: 'com.example.app' };\nexport default { targets: [{ engine: mobile({ platform: 'ios' }), app }, { engine: mobile({ platform: 'android' }), app }] }" + end }],
  ["desktop: appPath", { "A.xcodeproj/project.pbxproj": xc("macosx"), "e2e.config.ts": from("desktop") + "export default { targets: [{ name: 'mac', engine: desktop(), app: { appPath: 'build/MyApp.app' } }] }" + end }],
  ["electron: appPath '.' (decision: doubt)", { ...electron, "e2e.config.ts": from("electron") + "export default { targets: [{ name: 'electron', engine: electron(), app: { appPath: '.', launchArguments: ['--x'] } }] }" + end }],
  ["electron: packaged macOS", { ...electron, "e2e.config.ts": from("electron") + "export default { targets: [{ name: 'p', engine: electron({ executablePath: 'dist/mac/MyApp.app/Contents/MacOS/MyApp' }) }] }" + end }],
  ["electron: packaged Windows", { ...electron, "e2e.config.ts": from("electron") + "export default { targets: [{ name: 'p', engine: electron({ executablePath: 'dist/win-unpacked/MyApp.exe' }) }] }" + end }],
  ["API: without an engine, url by the test", { "package.json": J({ private: true, dependencies: { express: "5" } }), "e2e.config.ts": "export default { targets: [{ name: 'api' }] };" }],
  ["API: app.url of this computer", { "package.json": J({ private: true, dependencies: { express: "5" } }), "e2e.config.ts": "export default { targets: [{ name: 'api', app: { url: 'http://localhost:3000' } }] };" }],
  ["API: APP_URL ?? localhost", { "package.json": J({ private: true, dependencies: { express: "5" } }), "e2e.config.ts": "export default { targets: [{ name: 'api', app: { url: process.env.API_URL ?? 'http://localhost:3000' } }] };" }],
]

/** The ones that stay in doubt: the text does not say the system, or the address. */
const inDoubt = { "web: file as the app": 1, "electron: appPath '.' (decision: doubt)": 3, "API: without an engine, url by the test": 1 }
test("each official example gives a target, or the doubt that was decided", () => {
  assert.equal(examples.length, 23)
  for (const [name, files] of examples) {
    const found = inspect(fixture(files)).destinations.filter(({ status }) => /target|tell/.test(status)).map(({ status }) => status)
    if (inDoubt[name]) assert.deepEqual(found, Array(inDoubt[name]).fill("could not tell"), name)
    else assert.deepEqual([...new Set(found)], ["has a target"], name)
  }
})

test("a variable with an address by default opens that address", () => {
  const status = (address) => said({ "index.html": "", "playwright.config.ts": `export default { use: { baseURL: ${address} } }` }).place.status
  for (const address of ["process.env.BASE_URL || 'http://localhost:3000'", "process.env.BASE_URL ?? \"http://localhost:3000\"", "process.env['BASE_URL'] ?? `http://localhost:${port}`"]) assert.equal(status(address), "has a target", address)
  for (const address of ["process.env.BASE_URL || 'https://example.com'", "process.env.BASE_URL || ''", "process.env.BASE_URL", "process.env.A ?? process.env.B", "other ?? 'http://localhost:3000'"]) assert.equal(status(address), "could not tell", address)
  assert.equal(said({ "index.html": "", "playwright.config.ts": "export default { webServer: { command: 'npm start', port: process.env.PORT || 3000 } }" }).place.status, "has a target")
})

test("a command with two options is a doubt only when they lead to different places", () => {
  const site = (command) => inspect(fixture({ "package.json": {}, "site/package.json": {}, "site/index.html": "", "ui/package.json": {}, "ui/index.html": "", "e2e.config.ts": web + `const command = ${command}\nexport default { targets: [{ engine: web(), app: { url: 'http://localhost:1', command } }] }` })).destinations.map(({ status, doubts }) => doubts?.[0]?.match(/different places/)?.[0] ?? status)
  assert.deepEqual(site("ci ? 'npm start --prefix site' : { executable: 'npx', args: ['vite', 'site'] }"), ["has a target", "available, not configured"])
  assert.deepEqual(site("ci ? 'npm start --prefix site' : 'npm start --prefix ui'"), ["different places", "different places"])
  assert.deepEqual(site("ci ? 'npm start --prefix site' : 'npm start'"), ["different places", "different places"])
})
