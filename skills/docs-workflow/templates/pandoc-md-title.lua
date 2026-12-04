-- pandoc-md-title.lua — the Markdown -> AsciiDoc title step of the conversion
-- recipe (references/convert.md), used as `--lua-filter` over the AST pandoc's
-- own GFM reader built.
--
-- Pandoc decides what is a document title, because pandoc is what reads the
-- file. When the FIRST block of the document is a level-1 Header and no OTHER
-- level-1 Header exists anywhere in the document, that header's inline content
-- becomes the metadata title (the AsciiDoc `= Title` doctitle, emphasis, code
-- and links preserved), the block leaves the body, and every other header
-- moves up one level, so no section can collapse to level 0. In every other
-- case — another H1 anywhere (a later `#`, a Setext heading, an ATX indented
-- 1-3 spaces), prose before the first heading, no heading — the filter changes
-- nothing and shifts nothing: every heading reaches AsciiDoc as a section at
-- its own level, exactly as an unfiltered `pandoc -f gfm -t asciidoc` emits
-- it. No heading syntax is parsed here: the reader that built this AST is the
-- only reader, and the counts below are pandoc's own walk over its own tree.
--
-- "First block" is the first block that is not a TRANSPARENT HTML PREFIX: raw
-- HTML that renders NO visible text. The recipe restores navigation
-- anchors as `<a id="x"></a>` above the heading they anchor, and a comment
-- `<!-- -->` can open the document; the GFM reader keeps those as raw HTML —
-- an anchor is a paragraph of raw-HTML inlines (an `<a>` is inline HTML), a
-- comment is a raw-HTML block — and neither carries prose or a heading, so
-- neither may block the promotion above. A raw HTML block that DOES render
-- visible text (`<div>Opening prose.</div>`) is prose by another spelling: it
-- blocks the promotion like any prose would. The prefix blocks stay exactly
-- where they are; the promotion decision is the one above, unchanged. Prose
-- before the first heading (a paragraph with text, a markdown `---` rule) is
-- NOT transparent: it still blocks the promotion, exactly as before.

-- A block is transparent when it is raw HTML that renders no visible text:
-- an HTML block whose text is only tags and comments (a comment, an empty
-- anchor `<a id="x"></a>`, a bare `<hr>`) or a paragraph whose every inline
-- is raw HTML (the anchor, which the reader keeps as inline HTML — any text
-- between the tags would arrive as a Str inline and fail the check). The
-- visible text of a raw block is what remains of it once comments and tags
-- are stripped; nothing else is parsed here.
local function renders_no_visible_text(s)
  s = s:gsub("<%!%-%-.-%->", "") -- comments carry no visible text
  s = s:gsub("<[^>]->", "") -- tags carry no visible text
  return not s:find("%S")
end

local function transparent(b)
  if b.t == "RawBlock" then
    return b.format == "html" and renders_no_visible_text(b.text)
  end
  if b.t == "Para" then
    if #b.content == 0 then
      return false
    end
    for _, el in ipairs(b.content) do
      if el.t ~= "RawInline" or el.format ~= "html" then
        return false
      end
    end
    return true
  end
  return false
end

function Pandoc(doc)
  -- The candidate: the first block that is not a transparent HTML prefix.
  local index = nil
  for i, b in ipairs(doc.blocks) do
    if not transparent(b) then
      index = i
      break
    end
  end
  local first = index and doc.blocks[index]
  -- The candidate must be a level-1 header with content.
  if not first or first.t ~= "Header" or first.level ~= 1 or #first.content == 0 then
    return doc
  end
  -- The whole-document check: pandoc's own walk counts every level-1 header
  -- in the tree, nested containers included. Any other H1 means the document
  -- holds more than one title-level section, and nothing is promoted.
  local h1 = 0
  doc:walk({
    Header = function(el)
      if el.level == 1 then h1 = h1 + 1 end
      return el
    end,
  })
  if h1 ~= 1 then return doc end
  -- Promote: the header's inlines become the metadata title, the block leaves
  -- the body (the transparent prefix blocks stay where they are), and every
  -- other header moves up one level, so the first section takes the level the
  -- title freed.
  doc.meta.title = pandoc.MetaInlines(first.content)
  table.remove(doc.blocks, index)
  return doc:walk({
    Header = function(el)
      el.level = el.level - 1
      return el
    end,
  })
end