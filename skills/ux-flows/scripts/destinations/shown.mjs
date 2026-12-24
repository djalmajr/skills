// What a target opens, as it can be shown. A config may have a secret anywhere, so only what is known to be harmless is written.
import { follow, nameOf } from "./scan.mjs"

const hidden = "..."
const longest = 120
const runners = new Set(["npm", "pnpm", "yarn", "bun"])
const launchers = new Set(["npx", "bunx", "pnpx"]) // the next word is a program
const setters = new Set(["env", "cross-env"]) // variables, and then a program
/** Commands of the usual tools. Another word is shown only when it is a script, a package or a path of the project. */
const usual = new Set(["run", "exec", "dlx", "start", "dev", "build", "serve", "server", "preview", "test", "watch", "workspace"])
export const isEnd = (word) => /^(&&|\|\|?|;|&)$/.test(word)
const isProgram = (word) => /^(@[\w.-]+\/)?[\w.\-/\\]+$/.test(word)

const isPort = (value) => /^(\d{1,5}|\{port\})$/.test(value)
const isHost = (value) => /^[A-Za-z0-9.-]+$/.test(value)
const isPlace = (value) => /^(@[\w.-]+\/|\.{0,3}\/?)?[\w.*-]+([/\\][\w.*-]+)*[/\\]?$/.test(value) || /^\.{1,2}[/\\]?$/.test(value)
/** The only options whose value is shown, when it has the form that the option takes. */
const valued = { "--port": isPort, "--host": isHost, "--filter": isPlace, "--workspace": isPlace, "--prefix": isPlace, "-C": isPlace, "--cwd": isPlace, "--manifest-path": isPlace, "--config": isPlace }

/** The words of a command written as one text, as a shell takes them: what is quoted is one word. */
export function split(text) {
  const words = []
  let word
  let quote
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) { if (c === quote) quote = undefined; else word += c }
    else if (c === '"' || c === "'") { quote = c; word ??= "" }
    else if (c === "\\" && /["'\s\\]/.test(text[i + 1] ?? "")) word = (word ?? "") + text[++i]
    else if (/\s/.test(c)) { if (word !== undefined) words.push(word); word = undefined }
    else word = (word ?? "") + c
  }
  return word === undefined ? words : [...words, word]
}

/** Whether a word is a path of the project, or has the form of one. */
function isPath(word, known) {
  if (!isPlace(word)) return false
  const at = follow(".", word)
  if (at === undefined) return false
  return at === "." || known.files.has(at) || known.folders.has(at) || /^\.{1,2}[/\\]/.test(word) || (/[/\\]/.test(word) && known.folders.has(at.split("/")[0])) ||
    /\.([cm]?[jt]sx?|json|toml|ya?ml|py|rb|go|rs|php|html?|sh|exe|app|jar)$/.test(word)
}

/** A command, word by word: the program, scripts, paths and names of options. The value of an option is hidden, except of a few. */
function command(words, known) {
  const out = []
  let program // undefined while the next word is the program
  let isSetter = false
  let option
  let before
  for (const word of words) {
    if (isEnd(word)) { out.push(word); program = option = before = undefined; isSetter = false; continue }
    const variable = (program === undefined || isSetter) && word.match(/^([A-Za-z_]\w*)=/)?.[1]
    const flag = word.match(/^(--[A-Za-z][\w-]*|-[A-Za-z])(=)?/)
    if (variable) out.push(variable + "=" + hidden)
    else if (word === "--") { out.push(word); option = before = undefined }
    else if (flag) {
      const [start, name, equals] = flag
      const value = word.slice(start.length)
      if (equals) out.push(name + "=" + (valued[name]?.(value) ? value : hidden))
      else out.push(value ? name + hidden : name) // `-pSECRET`, or a name that is not one
      option = value || equals ? undefined : name
      continue
    } else if (option) { out.push(Object.hasOwn(valued, option) && valued[option](word) ? word : hidden); option = undefined }
    else if (program === undefined || isSetter || (before === program && launchers.has(program)) || (/^(exec|dlx)$/.test(before) && runners.has(program))) {
      out.push(isProgram(word) ? word : hidden)
      isSetter = setters.has(word)
      if (!isSetter) program = nameOf(word)
      before = program
    } else {
      const isScript = before === "run" && runners.has(program) && /^[\w:.-]+$/.test(word)
      out.push(isScript || usual.has(word) || known.scripts.has(word) || known.names.has(word) || isPath(word, known) ? word : hidden)
      before = word
    }
  }
  return out.join(" ")
}

/** The scheme, the host, the port and the path of an address. What precedes the last `@` is a user. */
function address(text) {
  const [, scheme = "", rest] = text.match(/^([a-z][a-z0-9+.-]*:\/\/)?([\s\S]*)$/i)
  const end = rest.search(/[/\\]/)
  const authority = end < 0 ? rest : rest.slice(0, end)
  const host = authority.slice(authority.lastIndexOf("@") + 1).replace(/[?#][\s\S]*$/, "")
  if (!/^(\[[0-9a-f:.]+\]|[\w.-]+|\$\{[\w.$]+\})(:(\d+|\{port\}|\$\{[\w.$]+\}))?$/i.test(host)) return scheme + hidden
  const hasPath = end >= 0 && !/[?#]/.test(authority.slice(authority.lastIndexOf("@") + 1))
  const path = hasPath ? rest.slice(end).replace(/[?#;][\s\S]*$/, "") : ""
  return scheme + host + (/^[\w./~%+-]*$/.test(path) ? path : "/" + hidden)
}

const file = (text) => (/^[a-z][\w+.-]*:\/\//i.test(text) ? address(text) : /^([A-Za-z]:[/\\])?[\w .@()+\-/\\]+$/.test(text) ? text : hidden)

/** One field: its text, or the name of the variable that has it and the text that is used without it. */
function value(field, entry, known) {
  const show = (text) => {
    if (field.endsWith("command") || field === "app.build") return command(split(text), known)
    return /(url|URL)$/.test(field) ? address(text) : file(text)
  }
  const expression = ({ text, variable, fallback }) =>
    variable !== undefined ? variable + (fallback === undefined ? "" : ", by default " + show(fallback)) : /^[A-Za-z_$][\w$]*(\.[\w$]+)*$/.test(text) ? text : "(computed)"
  if (entry.program || entry.args) {
    const first = !entry.program ? "(not written)" : entry.program.isPlain ? undefined : expression(entry.program)
    return first === undefined ? command([entry.program.text, ...entry.args], known) : [first, command(["program", ...entry.args], known).replace(/^program ?/, "")].filter(Boolean).join(" ")
  }
  if (!entry.isPlain) return expression(entry)
  return show(entry.text) + (entry.variable ? " by default, or " + entry.variable : "")
}

/** What a target opens, field by field. */
export function opened(target, known) {
  if (!known.shown.has(target)) known.shown.set(target, target.opens.map((entry) => {
    const text = value(entry.field, entry, known) || "(not written)"
    return entry.field + ": " + (text.length > longest ? text.slice(0, longest) + hidden : text) + (entry.cwd ? " in " + value("cwd", entry.cwd, known) : "")
  }).join(", "))
  return known.shown.get(target)
}

const servers = new Set(["vitepress", "vuepress", "docusaurus", "vite", "next", "nuxt", "astro", "gatsby", "react-scripts", "storybook", "start-storybook", "http-server", "live-server", "serve", "webpack-dev-server"])
const builders = new Set(["webpack", "hugo", "jekyll", "mkdocs", "eleventy"]) // they serve only when asked

/** Whether a script starts a page of its own package: a tool that serves pages, and no folder of another known place. */
export function startsPage(script, known) {
  if (typeof script !== "string") return false
  let words = []
  const parts = [words]
  for (const word of split(script.slice(0, 2000))) if (isEnd(word)) parts.push((words = [])); else words.push(word)
  return parts.some((part) => {
    const rest = part.slice(part.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word) && !setters.has(word) && !launchers.has(word) && !runners.has(word) && !/^(exec|dlx)$/.test(word)))
    const [program, ...args] = rest
    if (args.some((word) => /^(build|generate|export|check|info|lint|telemetry|optimize)$/.test(word))) return false
    if (!servers.has(program) && !(builders.has(program) && args.some((word) => /^(--)?(serve|server)$/.test(word)))) return false
    return !args.some((word) => { const at = follow(".", word); return at !== undefined && at !== "." && (known.places.has(at) || known.packages.has(at)) })
  })
}
