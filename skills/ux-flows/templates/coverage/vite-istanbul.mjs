// Vite plugin: counters of Istanbul over the original source, for a measured
// build of the page and for Vitest. Both use it, so both count the same items
// and add up. It needs istanbul-lib-instrument in the project. Use it only
// when COVERAGE_DIR is set: a production build has no counters.
//
//   import { countCoverage } from "./tools/coverage/vite-istanbul.mjs"
//   plugins: [...(process.env.COVERAGE_DIR ? [countCoverage()] : []), react()]
import { relative, sep } from "node:path"

/** `files` picks the source files by their path from `root`, with forward slashes. */
export function countCoverage({ root = process.cwd(), files = /^src\/.*\.[jt]sx?$/, ignore = /\.(?:test|spec)\.|\.d\.ts$/ } = {}) {
  let createInstrumenter
  return {
    name: "count-coverage",
    enforce: "pre",
    async buildStart() {
      ;({ createInstrumenter } = await import("istanbul-lib-instrument"))
    },
    async transform(code, id) {
      const file = id.replace(/\?.*$/, "")
      const path = relative(root, file).split(sep).join("/")
      if (!files.test(path) || ignore.test(path)) return null
      createInstrumenter ??= (await import("istanbul-lib-instrument")).createInstrumenter
      const instrumenter = createInstrumenter({
        esModules: true,
        compact: false,
        preserveComments: true,
        produceSourceMap: true,
        // The default finds the global object with new Function, which a content security policy refuses.
        coverageGlobalScope: "globalThis",
        coverageGlobalScopeFunc: false,
        parserPlugins: [...(/\.tsx?$/.test(path) ? ["typescript"] : []), ...(/x$|\.js$/.test(path) ? ["jsx"] : [])],
      })
      return { code: instrumenter.instrumentSync(code, file), map: instrumenter.lastSourceMap() }
    },
  }
}
