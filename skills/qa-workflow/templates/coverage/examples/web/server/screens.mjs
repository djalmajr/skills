// The screens of the page, and who may open each one. `list` of the
// configuration runs this file.
export const screens = [
  { id: "/", files: ["web/page.js", "web/index.html"] },
  { id: "/admin", files: ["web/page.js", "web/index.html"], roles: ["admin"] },
]

console.log(JSON.stringify(screens))
