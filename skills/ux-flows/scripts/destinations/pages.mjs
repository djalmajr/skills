// Ties the page that a person wrote to the app that shows its build.
import { readVite } from "./code.mjs"
import { folderOf, follow, nameOf, nearest, skipped, under } from "./scan.mjs"
import { isEnd, split } from "./shown.mjs"

const isViteConfig = (path) => /^vite\.config\.[cm]?[jt]s$/.test(nameOf(path))
const runners = new Set(["npm", "pnpm", "yarn", "bun"])
const folderOptions = new Set(["--prefix", "-C", "--cwd", "--dir"])
const packageOptions = new Set(["--filter", "-F", "--workspace", "-w"])

export function pageFinder({ files, folders, text }, manifests, isPage) {
  const has = new Set(files)
  const names = new Map()
  for (const [folder, { name }] of manifests) for (const key of [nameOf(folder), folder, name]) if (typeof key === "string" && folder !== ".") names.set(key, folder)
  let builds
  /** What each Vite config builds: the folder of its page, and the folder it writes to when the text says it. */
  const all = () => (builds ??= files.filter(isViteConfig).map((file) => {
    const { root, outDir } = readVite(text(file) ?? "")
    const folder = root === undefined ? undefined : follow(folderOf(file), root)
    return { file, folder: folder ?? folderOf(file), out: folder === undefined || outDir === undefined ? undefined : follow(folder, outDir) }
  }))

  /** The folders with a page that a command names, also through a script of package.json. */
  function named(command, base, seen = new Set()) {
    const found = new Set()
    let home = base // where `cd` leaves the next commands
    let at = base
    let before
    let isRunner = false
    const look = (from, word) => {
      const path = follow(from, word)
      if (path === undefined || path === ".") return
      const folder = isViteConfig(path) ? all().find(({ file }) => file === path)?.folder ?? folderOf(path) : has.has(path) ? folderOf(path) : path
      if (folder !== "." && isPage(folder)) found.add(folder)
    }
    for (const raw of split(command.slice(0, 2000)).slice(0, 200)) {
      const word = raw.replace(/^\(+|\)+$/g, "")
      if (isEnd(word)) { at = home; before = undefined; isRunner = false; continue }
      const [, option, given] = word.match(/^(--?[\w-]+)=(.+)$/) ?? [undefined, before, word]
      if (before === "cd") { home = at = follow(home, word) ?? home; look(".", home) }
      else if (folderOptions.has(option)) { at = follow(at, given) ?? at; look(".", at) }
      else if (packageOptions.has(option)) { const folder = names.get(given.replace(/^[.{/]+|[.}]+$/g, "")); if (folder !== undefined) { at = folder; look(".", folder) } }
      else if (!word.startsWith("-")) {
        const owner = nearest(at, manifests)
        const script = isRunner && owner !== undefined ? manifests.get(owner)?.scripts?.[word] : undefined
        const key = owner + "\n" + word
        if (typeof script === "string" && Object.hasOwn(manifests.get(owner).scripts, word)) {
          if (!seen.has(key) && seen.size < 20) { seen.add(key); for (const folder of named(script, owner, seen)) found.add(folder) }
        } else look(at, word)
      }
      if (runners.has(word)) isRunner = true
      before = word
    }
    return found
  }

  /** The commands of one field of an app, each one a text or `{ script, cwd }`; `base` is where they run without `cwd`. */
  function foldersOf(command, own, base) {
    const script = typeof command === "string" ? command : command?.script
    if (typeof script !== "string") return []
    const cwd = typeof command?.cwd === "string" ? [follow(own, command.cwd), follow(base, command.cwd)].find((path) => path !== undefined && folders.has(path)) : undefined
    const found = named(script, cwd ?? base)
    if (!found.size && cwd !== undefined && cwd !== "." && isPage(cwd)) found.add(cwd)
    return [...found]
  }

  /**
   * The folders whose page is the inside of an app that shows the build in `out`.
   * `isFound` is false when nothing in the project says which page it is.
   */
  return function pagesOf(out, usual, commands = [], own = usual, base = usual) {
    const isBuilt = out !== undefined && skipped.has(nameOf(out))
    const direct = out !== undefined && !isBuilt ? [out] : []
    const same = out === undefined ? [] : [...new Set(all().filter((build) => build.out === out).map(({ folder }) => folder))]
    if (same.length === 1) return { folders: [...same, ...direct], isFound: true }
    const lists = commands.map((command) => foldersOf(command, own, base)).filter((list) => list.length)
    // Of several that write to the same folder, the one that its commands build.
    const both = same.length ? lists.map((list) => list.filter((folder) => same.includes(folder))) : lists
    const one = both.find((list) => list.length === 1)
    if (same.length) return { folders: [...(one ?? []), ...direct], isFound: one !== undefined }
    if (direct.length && isPage(out)) return { folders: direct, isFound: true }
    if (one) return { folders: [...one, ...direct], isFound: true }
    const folder = isBuilt ? folderOf(out) : out ?? usual
    return { folders: [folder], isFound: isPage(folder) }
  }
}
