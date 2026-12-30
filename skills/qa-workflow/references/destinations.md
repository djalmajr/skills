# Destinations: where the product runs

A destination is a place where someone, or another program, uses the product: a page, an API, the app on Windows, the app on Android. The tests of one say little about another: an app tested only in its desktop window was never tested on a phone.

- [What the script does](#what-the-script-does)
- [How to read the answer](#how-to-read-the-answer)
- [Correct what was found](#correct-what-was-found)
- [What it does not see](#what-it-does-not-see)
- [What is new in the tools](#what-is-new-in-the-tools)
- [Update the facts](#update-the-facts)

## What the script does

```bash
node "<installed skill directory>/scripts/destinations.mjs" "<project root>"   # JSON, for /qa-workflow plan
node "<installed skill directory>/scripts/doctor.mjs" "<project root>"         # one line per destination
```

Without `--news`, it reads the files of the project as text. It runs nothing, calls no model, uses no network and writes nothing. The same files give the same answer.

- It follows no link, and says how many it met.
- It stops at a depth, a number of files and a size, and says what was left out. The limits are at the top of `scripts/destinations/scan.mjs`.
- It skips dependencies, build output, folders whose name starts with a dot, and other Git worktrees of the repository.
- Folders of tests, examples, demos and reports (`tests/`, `e2e/`, `examples/`, `demo/`, `fixtures/`, `coverage-report/`) are not a place where the product runs. `leftOut` says how many destinations were found there. One that is a product is declared with its path.
- An API description (`openapi.yaml`) beside one API is evidence of that API.
- What an app generates for a system (`gen/` of Tauri, `android/` and `ios/` of Capacitor and React Native) belongs to that app and is not a second product.
- A program in Rust with `wry`, `tao` or `tray-icon` in `Cargo.toml`, without Tauri, is a native app with a web view (`webview-macos`, `webview-windows`, `webview-linux`). Its systems come from the dependencies by platform (`[target.'cfg(...)'.dependencies]`). When the dependency is for every system, they come from the files that pack the app: `*.desktop`, `PKGBUILD`, `Info.plist`, `*.entitlements`, `*.wxs`, `*.iss`, `*.nsi`, a folder such as `packaging/linux/`, or the tables of `package.metadata`. A system that neither one shows is named in a warning, also when another system is known: declare it, or say that it does not apply. Each `Cargo.toml` with a package owns the files of its folder: what packs a server, or the page that it embeds, says nothing about the app above it. The program is still listed as `cli`, because it can have commands too. A library with a window crate is named in a warning only when no app is found, and a program that uses that library is named in one of its own. Without `wry`, the web view is a doubt, and it is said.
- The page of an app is its interface, not a site. For Tauri, it is the page that `beforeBuildCommand` or `beforeDevCommand` builds, with their `cwd` and the scripts they call. The one page that they name is the answer, wherever its config says that it goes. When they do not say it, it is the page whose Vite `outDir`, written as text, is the `frontendDist`, or the usual one, beside that folder. Another page is a doubt only when nothing tells where its build goes: a computed `outDir`, a script that passes `--outDir` or copies the build, or a builder that is not Vite. Vite without a config writes to `dist` beside the page, and a page with no build writes nowhere. When the command builds two pages and only one says where it goes, that is a doubt too, unless it is the usual page or the one that the `build` script of the app's package builds. In doubt there is a warning, and only the usual page is taken. For an app in Rust, it is the HTML file, or the folder, that the source embeds (`include_str!`, `include_bytes!`, `include_dir!`, `rust-embed`). A page that nothing ties to the app stays `web`; when the page of an app was not found, a warning says it.
- A broken JSON file is a warning with its path. Its name still counts as evidence.

## How to read the answer

| `status` | Meaning |
|---|---|
| `has a target` | The text of an e2e or Playwright config ties a target to this destination. `targets[].opens` has what it opens, without what may be a secret: compare it with the destination. It does not mean that a test exists, passed or checked something |
| `available, not configured` | A tool drives it and no target does. An installed package without a target is still this |
| `could not tell` | A config exists and its text does not say. `doubts` has the reason and what the target opens: the engine comes from another file or is called outside `targets`, the address is computed, the app is not the one of this destination, or several places could be the one it opens. Read only the part of the config that names the targets, and never quote a value that may be a secret |
| `no tool known` | None of these tools drives it; `instead` says what to use. A window that is a web view is one of them: `@e2e-dev/desktop` does not support web views, so it is not offered there |
| `not applicable` | The project declared it, with the reason |

`evidence` has the file, and the field when there is one. `isAssumed` is true for a desktop system or a phone that the project does not name: a Tauri app without `bundle.targets`, for example, is taken as an app for the three desktop systems.

A text can say that a target exists and what it opens. It cannot prove more, so `has a target` asks for something in the config that ties the target to the destination:

| Destination | What ties a target to it |
|---|---|
| An app on a phone, or a native app on macOS | `bundleId` is the identifier in the files of the app (`tauri.conf.json`, `app.json`, the Capacitor, Gradle or Xcode file), or `appPath` is a build for that system in the folder of the app |
| Electron | `executablePath` is in the folder of the app, and its path says the system (`.app`, `.exe`, `linux-unpacked`) |
| A Tauri window | The command or the build names the folder of the app, and the path of the program says the system |
| A page or an API | An address of this computer, and one of: the command names the folder, the config is in the folder, or no other known place could answer |

An app that starts from its source runs on the system of the computer that runs the tests: the answer is `could not tell` for each system, and the job that runs the tests has the answer. Pages inside an app, pages of a server, pages declared not applicable and pages of the examples are known places too. A config of another package needs the folder or the identifier. `process.env.NAME ?? '<address>'` opens the address that is written, and is shown "by default". A command with two options (`ci ? {...} : {...}`) is a doubt only when they lead to different places. A `bundleId` that is not known to be of the app is a doubt also beside an `appPath`: it is what the engine opens. A script of the root package that starts a page makes the root a known place. An address outside this computer, a computed one and a catalog of components are always a doubt. What is shown is only what is on a short list, because a config may have a secret anywhere: of a command, the program, the scripts, the paths of the project and the names of the options, with the value of a few (`--port`, `--host`, `--filter`, `--workspace`, `--prefix`, `-C`, `--cwd`, `--manifest-path`, `--config`); of an address, the scheme, the host, the port and the path; of an expression, the name of the variable and the text it falls back to. The rest is `...` or `(computed)`: read the config.

`mayRender` lists servers whose framework can send pages, or that have templates. The script does not know if they do: declare `web` with the path, or with `applies: false` and the reason. Until then the web suggestions stay.

`interfaces` lists the pages that are the inside of an app: they are not a web destination, unless the project also publishes them and declares `web`.

A driver has `from` (the computer it runs from), `reach`, `screenshots`, `experimental`, `stated` and `sources`: for each page, the facts that came from it, the version of the package and the day it was read. `"stated": false` means that the documentation does not say that it works: try one screen before planning more.

`kinds` has the kinds of test that fit the destination, with the side they look at (`front`, `back`, or `both` in one test); `notStated` has what no page describes, with what to use instead. [Kinds of test](kinds.md) says what each one proves. `tear` says what Tear offers for the languages of the project. It looks for races and wrong properties in the code, not on the screen of a device.

## Correct what was found

In `skills.config.json`:

```json
{
  "version": 1,
  "ux": {
    "destinations": [
      { "destination": "web", "path": "apps/site" },
      { "destination": "tauri-ios", "applies": false, "reason": "not published yet" }
    ]
  }
}
```

- `destination`: a name of the list in `scripts/destinations/matrix.json`. Another name is an error.
- `path`: the folder of that product, when there are several. A folder that does not exist is an error.
- `applies: false`: it does not apply. `reason` is mandatory, and is shown at each `doctor`. It may name a destination that was not detected, to record that it was considered.
- An entry with `path` answers a warning about that folder only. One without `path` answers for the whole project.
- Without `applies: false`, the entry adds a destination that was not detected.

## What it does not see

It looks for known files and fields. For an app made with Wails, `webview_go`, Neutralinojs, pywebview, Electrobun, Dioxus for desktop, or a .NET web view (WebView2, Photino, Blazor), it gives only a warning, because it does not read the systems of the app: declare the `webview-` ones, and `web` with `applies: false` when the page is only the inside of the app. A Mac app that links WebKit gets a warning too: its window may be native or a web view. A page that a server renders with a framework it does not know, an API in another framework, or a Windows app made with the tools of that system is not found: declare it. Two products in one folder can be told as one. It does not know what is published, only what the files can build.

## What is new in the tools

The tools change faster than this skill. `--news` compares three versions of each package: the one the facts were read for, the one the project has installed, and the published one. It also lists the packages of the `@e2e-dev` and `@anomaly` scopes that the facts do not know: a new engine can turn "no tool known" into a target.

```bash
node "<installed skill directory>/scripts/destinations.mjs" "<project root>" --news
```

| Line | Meaning |
|---|---|
| `NEW` | A package that the facts do not know. A version `0.0.0` may only reserve the name |
| `NEWS` | A version newer than the facts, with the pages to read again |
| `WARN ... could not check` | No connection, no answer in time, or an answer that was not understood, such as a list without any package that is known. It is never "nothing new" |
| `OK nothing new` | Everything was checked and nothing differs |

It exits with 0 when everything was checked and with 3 when something was not. It asks fixed addresses (the npm registry and the index of the e2e documentation) for public names, and sends nothing of the project. It installs nothing.

`doctor` uses no network. It says once, as information, when the oldest fact has more than 30 days or when the project has a newer version than the facts, with this command.

## Update the facts

The facts are only in `scripts/destinations/`: `matrix.json` (what drives each destination), `kinds.json` (the kinds of test) and `sources.json` (the page, the day and the version of each fact, and the packages known). This page explains them and repeats none; the tables of [the kinds of test](kinds.md) are written from them. The script refuses facts without a source, a day or a version.

When a source changes, open it again, change the row, its day and its version, and keep the rule: what the source does not state is written as "not stated", never as supported. Send the change [upstream](../SKILL.md#improving-this-skill) with the page and the day. In the project, use what you learned at once; do not edit the installed copy.
