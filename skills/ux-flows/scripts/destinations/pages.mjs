// Ties the page that a person wrote to the app that shows its build.
import { readVite } from "./code.mjs"
import { folderOf, follow, nameOf, nearest, skipped, under } from "./scan.mjs"
import { isEnd, split } from "./shown.mjs"

const isViteConfig = (path) => /^vite\.config\.[cm]?[jt]s$/.test(nameOf(path))
const runners = new Set(["npm", "pnpm", "yarn", "bun"])
/** Programs that build or serve the page of the folder where they run, unless they name another one. */
const builders = new Set(["vite", "webpack", "webpack-cli", "parcel", "rsbuild", "rspack", "rollup", "react-scripts", "vue-cli-service", "ng", "next", "nuxt", "nuxi", "astro", "svelte-kit", "gatsby"])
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

  /** Whether the page of a folder is built into `out`: undefined when no text says where it goes. */
  function writes(folder, out) {
    const mine = all().filter((build) => build.folder === folder)
    return mine.some((build) => build.out === out) ? true : mine.length && mine.every((build) => build.out !== undefined) ? false : undefined
  }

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
    // What the commands build, when it can go there.
    const lists = commands.map((command) => foldersOf(command, own, base)).filter((list) => list.length).map((list) => list.filter((folder) => writes(folder, out) !== false))
    const one = lists.find((list) => list.length === 1) ?? lists.map((list) => list.filter((folder) => same.includes(folder))).find((list) => list.length === 1)
    if (one) return { folders: [...one, ...direct], isFound: true, isDoubt: false }

    const isUsual = !direct.length && isPage(usual) && writes(usual, out) !== false
    const could = [...new Set([...same, ...(isUsual ? [usual] : [])])]
    if (!could.length) return { folders: [usual], isFound: false, isDoubt: false }
    const isKnown = isUsual && same.includes(usual)
    const isAlone = could.length === 1 && (isKnown || !all().some((build) => build.out === undefined && build.folder !== could[0]))
    if (isAlone) return { folders: [...could, ...direct], isFound: true, isDoubt: false }
    return { folders: isUsual ? [usual] : direct, isFound: isUsual, isDoubt: true }
  }
}
