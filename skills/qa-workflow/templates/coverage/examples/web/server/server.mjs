import { appendFileSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { buildCounted } from "../web/build.mjs"

const web = (name) => readFileSync(new URL(`../web/${name}`, import.meta.url))
const measured = process.env.COVERAGE_DIR

const routes = {
  "GET /api/notes": ({ notes }) => [200, notes],
  "POST /api/notes": ({ notes }, { body }) => {
    if (!body.trim()) return [400, "a note needs a text"]
    notes.push(body.trim())
    return [201, notes]
  },
  "DELETE /api/notes/{id}": ({ notes }, { id, role }) => {
    if (role !== "admin") return [403, "only an admin removes a note"]
    if (notes[id] === undefined) return [404, "no such note"]
    notes.splice(id, 1)
    return [200, notes]
  },
}

function find(method, path) {
  for (const [route, handler] of Object.entries(routes)) {
    const m = new RegExp(`^${route.replace("{id}", "(\\d+)")}$`).exec(`${method} ${path}`)
    if (m) return { handler, id: Number(m[1]) }
  }
  return null
}

/** Starts the server on a free port. */
export function startServer() {
  if (measured) buildCounted()
  const state = { notes: [] }
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost")
    if (!pathname.startsWith("/api/")) {
      const script = pathname === "/page.js"
      response.setHeader("content-type", script ? "text/javascript" : "text/html")
      // The measured run serves the page with counters.
      response.end(web(script ? (measured ? "built/page.js" : "page.js") : "index.html"))
      return
    }
    let body = ""
    for await (const part of request) body += part
    const route = find(request.method, pathname)
    const [status, answer] = route ? route.handler(state, { body, id: route.id, role: request.headers["x-role"] }) : [404, "no such operation"]
    if (measured) appendFileSync(join(measured, "access.log"), `${request.method} ${pathname} ${status}\n`)
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer))
  })
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${server.address().port}`, stop: () => new Promise((stopped) => { server.close(stopped); server.closeAllConnections() }) })))
}
