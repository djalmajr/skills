// Ties the page that a person wrote to the app that shows its build.
import { readVite } from "./code.mjs"
import { folderOf, follow, isRecord, nameOf, nearest, skipped } from "./scan.mjs"
import { isEnd, split } from "./shown.mjs"

const isViteConfig = (path) => /^vite\.config\.[cm]?[jt]s$/.test(nameOf(path))
const runners = new Set(["npm", "pnpm", "yarn", "bun"])
/** Programs that build or serve the page of the folder where they run, unless they name another one. */
const builders = new Set(["vite", "webpack", "webpack-cli", "parcel", "rsbuild", "rspack", "rollup", "react-scripts", "vue-cli-service", "ng", "next", "nuxt", "nuxi", "astro", "svelte-kit", "gatsby"])
/** A script that says itself where the build goes: the config does not tell it then. */
const outOption = /(^|\s)--(outDir|out-dir|outdir|dist-dir|output-path)[\s=]/
const copiers = new Set(["cp", "mv", "rsync", "robocopy", "xcopy", "copyfiles", "cpy", "cpx", "ncp", "copy"])
const maxScripts = 2000 // of all the packages together
const folderOptions = new Set(["--prefix", "-C", "--cwd", "--dir"])
const packageOptions = new Set(["--filter", "-F", "--workspace", "-w"])

export function pageFinder({ files, folders, text }, manifests, isPage) {
  const has = new Set(files)
  const names = new Map()
  for (const [folder, { name }] of manifests) for (const key of [nameOf(folder), folder, name]) if (typeof key === "string" && folder !== ".") names.set(key, folder)
  let builds
  let writers // folder of a build -> the pages that write there
  /** What each Vite config builds: the folder of its page, and the folder it writes to when the text says it. */
  const all = () => (builds ??= files.filter(isViteConfig).map((file) => {
    const { root, outDir } = readVite(text(file) ?? "")
    const folder = root === undefined ? undefined : follow(folderOf(file), root)
    return { file, folder: folder ?? folderOf(file), out: folder === undefined || outDir === undefined ? undefined : follow(folder, outDir) }
  }))

  /** The pages whose build a script sends to a folder of its own choice, or copies after. */
  let sent
  function isSent(folder) {
    if (!sent) {
      sent = new Set()
      let left = maxScripts
      for (const [owner, { scripts }] of manifests) for (const script of Object.values(isRecord(scripts) ? scripts : {})) {
        if (typeof script !== "string" || --left < 0) continue
        if (outOption.test(script.slice(0, 2000) + " ")) for (const page of named(script, owner)) sent.add(page)
        // `cp -r dist ../dist`: the first build that it names is the one that it copies.
        let isCopy = false
        for (const word of split(script.slice(0, 2000)).slice(0, 200)) {
          if (isEnd(word)) isCopy = false
          if (!isCopy) { isCopy = copiers.has(word); continue }
          const parts = (follow(owner, word) ?? "").split("/")
          const at = parts.findIndex((part) => skipped.has(part))
          if (at < 0) continue
          const page = parts.slice(0, at).join("/") || "."
          if (isPage(page)) sent.add(page)
          break
        }
      }
    }
    return sent.has(folder)
  }

  /** Whether the page of a folder is built into `out`: undefined when no text says where it goes. */
  function writes(folder, out) {
    const mine = all().filter((build) => build.folder === folder)
    return mine.some((build) => build.out === out) ? true : mine.length && mine.every((build) => build.out !== undefined) && !isSent(folder) ? false : undefined
  }

  /** The folders with a page of their own. A page below another one, in the same package, is of the same site. */
  let sites
  function allSites() {
    if (sites) return sites
    const own = new Set([...manifests.keys(), ...all().map(({ folder }) => folder)])
    const pages = new Set([...own].filter(isPage))
    for (const path of files) if (nameOf(path) === "index.html") pages.add(nameOf(folderOf(path)) === "public" ? folderOf(folderOf(path)) : folderOf(path))
    return (sites = [...pages].filter((folder) => {
      const above = folder === "." ? undefined : nearest(folderOf(folder), pages)
      return above === undefined || nearest(above, own) !== nearest(folder, own)
    }))
  }
  /** Whether a package has a script that builds a page. */
  const hasBuilder = (folder) => { const scripts = manifests.get(folder)?.scripts; return isRecord(scripts) && Object.values(scripts).some((script) => typeof script === "string" && split(script.slice(0, 2000)).some((word) => builders.has(word))) }

  /** The folders with a page that a command builds, also through a script of package.json. */
  function named(command, base, seen = new Set()) {
    const found = new Set()
    let home = base // where `cd` leaves the next commands
    let at = base
    let before
    let isRunner = false
    let isBuilder = false
    let isNamed = false // this command says the folder
    const add = (folder) => { isNamed = true; found.add(folder) }
    const look = (from, word) => {
      const path = follow(from, word)
      if (path === undefined) return
      const folder = isViteConfig(path) ? all().find(({ file }) => file === path)?.folder ?? folderOf(path) : has.has(path) ? folderOf(path) : path
      // A program beside the page, such as `node build.mjs`, does not say which page it builds.
      if (folder === from && has.has(path) && !isViteConfig(path) && !/\.html$/.test(path)) return
      if (isPage(folder)) add(folder)
    }
    const end = () => { if (isBuilder && !isNamed && isPage(at)) found.add(at); isBuilder = isNamed = false }
    for (const raw of split(command.slice(0, 2000)).slice(0, 200)) {
      const word = raw.replace(/^\(+|\)+$/g, "")
      if (isEnd(word)) { end(); at = home; before = undefined; isRunner = false; continue }
      const [, option, given] = word.match(/^(--?[\w-]+)=(.+)$/) ?? [undefined, before, word]
      if (before === "cd") { home = at = follow(home, word) ?? home; look(".", home) }
      else if (folderOptions.has(option)) { at = follow(at, given) ?? at; look(".", at) }
      else if (packageOptions.has(option)) { const folder = names.get(given.replace(/^[.{/]+|[.}]+$/g, "")); if (folder !== undefined) { at = folder; look(".", folder) } }
      else if (!word.startsWith("-")) {
        const owner = nearest(at, manifests)
        const script = isRunner && owner !== undefined ? manifests.get(owner)?.scripts?.[word] : undefined
        const key = owner + "\n" + word
        if (typeof script === "string" && Object.hasOwn(manifests.get(owner).scripts, word)) {
          if (!seen.has(key) && seen.size < 20) { seen.add(key); for (const folder of named(script, owner, seen)) add(folder) }
        } else if (builders.has(word)) isBuilder = true
        else look(at, word)
      }
      if (runners.has(word)) isRunner = true
      before = word
    }
    end()
    return found
  }

  /** The commands of one field of an app, each one a text or `{ script, cwd }`; `base` is where they run without `cwd`. */
  function foldersOf(command, own, base) {
    const script = typeof command === "string" ? command : command?.script
    if (typeof script !== "string") return []
    const cwd = typeof command?.cwd === "string" ? [follow(own, command.cwd), follow(base, command.cwd)].find((path) => path !== undefined && folders.has(path)) : undefined
    const found = named(script, cwd ?? base)
    if (!found.size && cwd !== undefined && isPage(cwd)) found.add(cwd)
    return [...found]
  }

  /**
   * The folders whose page is the inside of an app that shows the build in `out`.
   * `isFound` is false when no page is; `isDoubt` is true when more than one could be.
   * A page that writes to `out` is not proof alone: another one may write there too.
   */
  return function pagesOf(out, home, commands = [], own = home, base = home) {
    const isBuilt = out !== undefined && skipped.has(nameOf(out))
    const direct = out !== undefined && !isBuilt ? [out] : []
    if (!writers) {
      writers = new Map()
      for (const build of all()) if (build.out !== undefined) writers.set(build.out, new Set([...(writers.get(build.out) ?? []), build.folder]))
    }
    const same = [...(writers.get(out) ?? [])]
    if (direct.length && !same.length && isPage(out)) return { folders: direct, isFound: true, isDoubt: false }
    const usual = isBuilt ? folderOf(out) : out ?? home
    // The one page that a command builds is the answer, wherever its config says that it goes. Of several, the one that goes there.
    const lists = commands.map((command) => foldersOf(command, own, base)).filter((list) => list.length)
    const ways = [(folder) => same.includes(folder), (folder) => writes(folder, out) !== false]
    const one = [lists, ...ways.map((test) => lists.map((list) => list.filter(test)))].map((all) => all.find((list) => list.length === 1)).find(Boolean)
    if (one) return { folders: [...one, ...direct], isFound: true, isDoubt: false }

    const isUsual = !direct.length && isPage(usual) && writes(usual, out) !== false
    const could = [...new Set([...same, ...(isUsual ? [usual] : [])])]
    if (!could.length) return { folders: [usual], isFound: false, isDoubt: false }
    // The other pages whose build may go there too, because nothing says where it goes.
    const others = allSites().filter((folder) => folder !== out && !could.includes(folder) && writes(folder, out) === undefined)
    const isComputed = (folder) => all().some((build) => build.folder === folder)
    const built = others.filter((folder) => isSent(folder) || isComputed(folder) || hasBuilder(folder))
    const isKnown = isUsual && same.includes(usual)
    // Beside the usual page, one that nothing builds is only another page.
    const rivals = isKnown ? others.filter(isSent) : isUsual ? built : others
    if (could.length === 1 && !rivals.length) return { folders: [...could, ...direct], isFound: true, isDoubt: false }
    if (isUsual) return { folders: [usual], isFound: true, isDoubt: true }
    // One page writes there, and the others have no build that is known: it is taken, and said.
    return could.length === 1 && !built.length ? { folders: [...could, ...direct], isFound: true, isDoubt: true } : { folders: direct, isFound: false, isDoubt: true }
  }
}
