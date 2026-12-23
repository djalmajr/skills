const role = new URLSearchParams(location.search).get("as") ?? "reader"
const isAdmin = location.pathname === "/admin"
const element = (id) => document.getElementById(id)

async function call(method, path, body) {
  const response = await fetch(path, { method, body, headers: { "x-role": role } })
  const answer = await response.json()
  if (response.ok) show(answer)
  element("message").textContent = response.ok ? `${answer.length} note(s)` : answer
}

function show(notes) {
  element("notes").replaceChildren(...notes.map((text, id) => {
    const item = document.createElement("li")
    item.textContent = text
    if (isAdmin) item.append(removeButton(id))
    return item
  }))
}

function removeButton(id) {
  const button = document.createElement("button")
  button.textContent = "Remove"
  button.onclick = () => call("DELETE", `/api/notes/${id}`)
  return button
}

element("add").onclick = () => call("POST", "/api/notes", element("text").value)
call("GET", "/api/notes")
