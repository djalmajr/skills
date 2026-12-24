import { existsSync, readFileSync, writeFileSync } from "node:fs"

export function listNotes(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []
}

export function addNote(file, text) {
  const notes = [...listNotes(file), text]
  writeFileSync(file, JSON.stringify(notes))
  return notes.length
}

export function clearNotes(file) {
  writeFileSync(file, "[]")
}
