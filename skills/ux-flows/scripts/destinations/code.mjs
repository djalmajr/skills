// Reads JavaScript and TypeScript as text. It never runs it, and says when it is in doubt.

/**
 * Two copies of the text with the same length: `text` without the comments, and
 * `code` also without what is inside strings. `isWhole` is false when a string
 * or a comment does not end: what follows cannot be trusted.
 */
export function lex(source) {
  const text = source.split("")
  const code = source.split("")
  let isWhole = true
  let before = "" // the last character of code that is not a space
  let word = ""
  const blank = (list, from, to) => { for (let i = from; i < to; i++) if (list[i] !== "\n") list[i] = " " }
  for (let i = 0; i < source.length; ) {
    const c = source[i]
    const two = source.slice(i, i + 2)
    if (two === "//" || two === "/*") {
      const end = two === "//" ? source.indexOf("\n", i) : source.indexOf("*/", i + 2)
      if (end < 0 && two === "/*") isWhole = false
      const to = end < 0 ? source.length : two === "//" ? end : end + 2
      blank(text, i, to)
      blank(code, i, to)
      i = to
      continue
    }
    const isPattern = c === "/" && (before === "" || "(,=:[!&|?{};+-*%<>~^".includes(before) || /^(return|typeof|case|in|of)$/.test(word))
    if (c === '"' || c === "'" || c === "`" || isPattern) {
      let to = i + 1
      let inClass = false
      while (to < source.length && (source[to] !== c || inClass) && (c === "`" || source[to] !== "\n")) {
        if (isPattern && source[to] === "[") inClass = true
        if (isPattern && source[to] === "]") inClass = false
        to += source[to] === "\\" ? 2 : 1
      }
      if (source[to] !== c) isWhole = false
      blank(code, i + 1, Math.min(to, source.length))
      i = to + 1
      before = c === "/" ? ")" : c
      word = ""
      continue
    }
    if (/[\w$]/.test(c)) word = /[\w$]/.test(source[i - 1] ?? "") ? word + c : c
    else if (!/\s/.test(c)) word = ""
    if (!/\s/.test(c)) before = c
    i++
  }
  return { text: text.join(""), code: code.join(""), isWhole }
}

/** Where the bracket that opens at `from` closes, or -1. */
export function closes(code, from) {
  let open = 0
  for (let i = from; i < code.length; i++) {
    if ("([{".includes(code[i])) open++
    else if (")]}".includes(code[i]) && --open === 0) return i
  }
  return -1
}

const plain = (name) => name.replace(/\$/g, "\\$")

const maxConfig = 256 * 1024
const maxCalls = 200

/** The engines a config calls, by the package each one is imported from. */
export function readConfig(source, packages) {
  if (source.length > maxConfig) return { calls: [], isFree: false, doubts: ["it has more than " + maxConfig + " characters"] }
  const { text, code, isWhole } = lex(source)
  const calls = [] // { package, options }
  const doubts = []
  if (!isWhole) doubts.push("its text could not be read to the end")
  const known = new Set() // names that hold a known engine
  for (const { package: name, export: exported } of packages) {
    const quoted = "[\"']" + name.replace(/[/.]/g, "\\$&") + "[\"']"
    const names = new Set()
    let isImported = false
    // With limits: a file written to be slow must not be. What does not fit ends as a doubt.
    const patterns = [
      new RegExp("\\bimport\\s{1,20}(type\\s{1,20})?([\\w$*{][\\w$*{},\\s]{0,400}?)\\s{0,20}from\\s{0,20}" + quoted, "g"),
      new RegExp("\\b(?:const|let|var)\\s{1,20}()([\\w${][\\w${},:\\s]{0,400}?)\\s{0,20}=\\s{0,20}(?:await\\s{1,20}import|require)\\s{0,20}\\(\\s{0,20}" + quoted, "g"),
    ]
    for (const pattern of patterns) for (const match of text.matchAll(pattern)) {
      if (code[match.index] === " " || match[1]) continue // inside a string, or only a type
      isImported = true
      const braces = match[2].match(/\{([^}]*)\}/)?.[1]
      for (const item of (braces ?? "").split(",")) {
        const m = item.trim().match(/^([\w$]+)(?:\s*(?:\bas\b|:)\s*([\w$]+))?$/)
        if (m && m[1] === exported) names.add(plain(m[2] ?? m[1]))
      }
      const whole = match[2].replace(/\{[^}]*\}/, "").match(/(?:\*\s*as\s+)?([\w$]+)/)?.[1]
      if (whole) names.add(plain(whole) + "\\s*\\.\\s*" + exported)
    }
    let count = 0
    for (const local of names) for (const match of code.matchAll(new RegExp("(?<![\\w$.])" + local + "\\s*\\(", "g"))) {
      const open = match.index + match[0].length - 1
      const end = closes(code, open)
      if (end < 0) { doubts.push("a call of " + exported + "() does not end"); break }
      if (++count > maxCalls) { doubts.push("it calls " + exported + "() too many times"); break }
      const inside = code.slice(open + 1, end)
      const at = inside.search(/\bplatform\s*:/)
      const platform = at < 0 ? undefined : text.slice(open + 1 + at, end).match(/^platform\s*:\s*(["'])(\w+)\1\s*(?=[,}]|$)/)?.[2]
      calls.push({ package: name, platform })
      const holder = code.slice(Math.max(0, match.index - 200), match.index).match(/\b(?:const|let|var)\s+([\w$]+)\s*(?::[^=;\n]*)?=\s*$/)?.[1]
      if (holder) known.add(holder)
    }
    if (isImported && !count) doubts.push(name + " is imported, and no call of " + exported + "() was found")
    for (const local of names) known.add(local)
  }
  for (const match of code.matchAll(/\bengine\b\s*(:\s*([\w$]+(?:\s*\.\s*[\w$]+)?)?|(?=[,}]))/g)) {
    const value = match[2] ?? (match[1] ? "" : "engine")
    if (![...known].some((name) => new RegExp("^" + name + "$").test(value))) { doubts.push("it has an engine this check does not know"); break }
  }
  return { calls, isFree: hasFreeTarget(code, doubts), doubts }
}

/** Whether a target is written without an engine: only the request fixture drives it. */
function hasFreeTarget(code, doubts) {
  const start = code.match(/\btargets\b\s*(?::\s*(?!\s))?/)
  let from = start ? start.index + start[0].length : -1
  if (from >= 0 && code[from] !== "[") {
    // The list may have a name of its own in this file.
    const name = code.slice(from, from + 100).match(/^[\w$]+(?=\s*[,}\n])/)?.[0] ?? "targets"
    const list = code.match(new RegExp("\\b(?:const|let|var)\\s+" + plain(name) + "\\s*(?::[^=;\\n]{0,200})?=\\s*(?=\\[)"))
    from = list ? list.index + list[0].length : -1
  }
  const end = code[from] === "[" ? closes(code, from) : -1
  if (end < 0) {
    doubts.push(start ? "its targets are not written as a list" : "it has no list of targets")
    return false
  }
  let isFree = false
  for (let i = from + 1; i < end; i++) {
    if (/[\s,]/.test(code[i])) continue
    if (code[i] !== "{") { doubts.push("one of its targets is not written in the list"); return isFree }
    const to = closes(code, i)
    let own = ""
    for (let j = i + 1; j < to; j++) {
      if ("([{".includes(code[j])) { j = closes(code, j); own += " " } else own += code[j]
    }
    if (own.includes("...")) doubts.push("one of its targets takes fields from another place")
    else if (own.trim() && !/\bengine\b/.test(own)) isFree = true
    i = to
  }
  return isFree
}
