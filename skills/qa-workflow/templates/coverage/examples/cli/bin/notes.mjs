#!/usr/bin/env node
import { addNote, listNotes } from "../src/store.mjs"
import { update } from "../src/update.mjs"

const file = process.env.NOTES_FILE ?? "notes.json"
const [command, ...words] = process.argv.slice(2)

if (command === "add" && words.length > 0) {
  console.log(`added note ${addNote(file, words.join(" "))}`)
} else if (command === "list") {
  for (const note of listNotes(file)) console.log(note)
} else if (command === "update") {
  await update()
} else {
  console.error("usage: notes add <text> | list | update")
  process.exitCode = 2
}
