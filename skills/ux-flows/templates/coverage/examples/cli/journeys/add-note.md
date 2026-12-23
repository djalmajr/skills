---
id: add-note
name: Keep a note
goal: keep a note and see it again
start: no note was kept
result: the list shows the note
files: [src/store.mjs]
surfaces:
  - command:add
  - command:list
---

1. Run `notes add <text>`: it prints the number of the note.
2. Run `notes list`: the note is there.
