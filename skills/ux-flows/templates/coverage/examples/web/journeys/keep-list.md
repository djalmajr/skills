---
id: keep-list
name: Keep the list of notes
persona: editor
personas: [visitor]
files: ["server/server.mjs", "web/**"]
surfaces:
  - screen:/
  - screen:/admin
  - operation:POST /api/notes
  - operation:DELETE /api/notes/{id}
---

## User goal

The list has only the notes that still matter.
