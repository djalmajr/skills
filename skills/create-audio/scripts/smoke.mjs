/**
 * Smoke for create-audio — no GPU weights.
 *
 *   node skills/create-audio/scripts/smoke.mjs
 */
import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const SKILL = join(__dirname, "..")
const REPO = join(SKILL, "..", "..")
const failed = []
const passed = []

function ok(name) {
  passed.push(name)
  console.log(`ok  ${name}`)
}

function fail(name, err) {
  failed.push(name)
  console.error(`FAIL  ${name}`)
  console.error(`      ${err instanceof Error ? err.message : err}`)
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", ...opts })
}

function checkPackage() {
  const skillMd = readFileSync(join(SKILL, "SKILL.md"), "utf8")
  if (!skillMd.startsWith("---\n")) throw new Error("SKILL.md missing YAML frontmatter")
  const end = skillMd.indexOf("\n---", 4)
  if (end < 0) throw new Error("SKILL.md frontmatter not closed")
  const fm = skillMd.slice(4, end)
  if (!/^name:\s*create-audio\s*$/m.test(fm)) throw new Error("frontmatter name must be create-audio")
  if (!/\/create-audio/.test(fm)) throw new Error("description must include /create-audio")
  ok("package: SKILL.md frontmatter")

  if (SKILL.split("/").pop() !== "create-audio") throw new Error("directory name")
  ok("package: directory name")

  const listed = JSON.parse(readFileSync(join(REPO, "skills.json"), "utf8")).skills?.[0]?.skills ?? []
  if (!listed.includes("create-audio")) throw new Error("skills.json missing create-audio")
  ok("package: skills.json")

  if (!existsSync(join(REPO, "docs/skills/create-audio.md"))) {
    throw new Error("missing docs/skills/create-audio.md")
  }
  ok("package: human doc")

  for (const rel of [
    "templates/generate-vo.py",
    "templates/assemble-audio.mjs",
    "templates/lines.json",
    "templates/DEFAULT.md",
    "templates/single-take/tts_gemini.py",
    "templates/single-take/tts_voxcpm2.py",
    "templates/single-take/align_whisperx.py",
    "templates/single-take/single_take.py",
    "templates/single-take/check_segments.py",
    "templates/single-take/music_lyria.py",
    "templates/single-take/replace_line.py",
    "references/engines.md",
    "references/gotchas.md",
    "references/gemini-tts.md",
  ]) {
    if (!existsSync(join(SKILL, rel))) throw new Error(`missing ${rel}`)
  }
  ok("package: templates + references")
}

function checkPrivacy() {
  const hits = []
  const re =
    /\/Users\/|\/home\/|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|Aurora@|marina\.duarte|studio-aurora/i

  function walk(dir, prefix = "") {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${name.name}` : name.name
      if (name.isDirectory()) {
        if (name.name === "node_modules" || name.name === "__pycache__") continue
        walk(join(dir, name.name), rel)
        continue
      }
      if (rel === "scripts/smoke.mjs" || name.name.endsWith(".pyc")) continue
      if (re.test(readFileSync(join(dir, name.name), "utf8"))) hits.push(rel)
    }
  }
  walk(SKILL)
  if (hits.length) throw new Error(`possible secrets in: ${hits.join(", ")}`)
  ok("privacy: no home paths or credentials")
}

const PYTHON_PROBE = String.raw`import math
import os
import shutil
import struct
import sys
import wave

sys.path.insert(0, sys.argv[1])
work = sys.argv[2]

import single_take as st
import tts_gemini as tg
import tts_voxcpm2 as vx
import align_whisperx as wx
import music_lyria as ml
import replace_line as rl

SR = 48000


def burst(seconds, amp=8000):
    return [int(amp * math.sin(2 * math.pi * 220 * i / SR)) for i in range(int(seconds * SR))]


def silence(seconds):
    return [0] * int(seconds * SR)


def build(path, parts):
    samples = []
    for part in parts:
        kind, seconds = part[0], part[1]
        amp = part[2] if len(part) > 2 else 8000
        samples.extend(burst(seconds, amp) if kind == "speech" else silence(seconds))
    with wave.open(path, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(SR)
        handle.writeframes(struct.pack("<%dh" % len(samples), *samples))
    return path


# Fixture A: three lines, two 0.5 s pauses. Spans must contain each burst.
three = build(os.path.join(work, "three.wav"), [
    ("speech", 0.8), ("silence", 0.5),
    ("speech", 0.8), ("silence", 0.5),
    ("speech", 0.8), ("silence", 0.2),
])
levels = st.frame_db(st.read_pcm(three))
speech_start, speech_end = st.speech_bounds(levels)
pauses = st.find_pauses(levels, start=speech_start, end=speech_end)
assert len(pauses) == 2, pauses
chosen = st.assign_boundaries([0.0, 1.3, 2.6], pauses, 3)
assert chosen == [0, 1], chosen
spans = st.segment_spans(pauses, chosen, speech_start, speech_end, len(levels))
bursts = [(0.0, 0.8), (1.3, 2.1), (2.6, 3.4)]
assert len(spans) == 3, spans
for (start, end), (burst_start, burst_end) in zip(spans, bursts):
    assert start <= burst_start + 1e-9, (spans, bursts)
    assert end >= burst_end - 1e-9, (spans, bursts)
padded = [round(spans[0][1], 2), round(spans[1][0], 2), round(spans[2][1], 2)]
assert padded == [0.84, 1.28, 3.44], padded

# Fixture B: pauses that make "nearest" disagree with "the N-1 longest".
disagree = build(os.path.join(work, "disagree.wav"), [
    ("speech", 0.8), ("silence", 0.2),
    ("speech", 0.8), ("silence", 0.05),
    ("speech", 0.75), ("silence", 0.5),
    ("speech", 5.9), ("silence", 2.0),
    ("speech", 1.0),
])
levels_b = st.frame_db(st.read_pcm(disagree))
a0, a1 = st.speech_bounds(levels_b)
pauses_b = st.find_pauses(levels_b, start=a0, end=a1)
centers = [round(st.pause_center_ms(pause) / 1000.0, 3) for pause in pauses_b]
assert centers == [0.9, 2.85, 10.0], centers
chosen = st.assign_boundaries([0.0, 1.0, 2.6], pauses_b, 3)
assert chosen == [0, 1], chosen
longest = sorted(range(len(pauses_b)), key=lambda i: pauses_b[i][1] - pauses_b[i][0], reverse=True)[:2]
assert sorted(longest) != [0, 1], longest
# Two targets whose nearest pause is the same: the DP must move the second forward.
chosen = st.assign_boundaries([0.0, 0.95, 0.99], pauses_b, 3)
assert chosen == [0, 1], chosen
try:
    st.assign_boundaries([0.0, 1.0, 2.6], pauses_b[:1], 3)
    raise AssertionError("missing pauses were accepted")
except ValueError:
    pass

lines = [{"id": "a", "text": "one"}, {"id": "b", "text": "two"}, {"id": "c", "text": "three"}]
report = st.split_take(three, lines, [0.0, 1.3, 2.6], os.path.join(work, "vo3"),
                       expected={"a": 0.8, "b": 0.8, "c": 0.8})
assert len(report["segments"]) == 3, report
assert [row["id"] for row in report["segments"]] == ["a", "b", "c"]
assert all(os.path.getsize(row["file"]) > 1000 for row in report["segments"])
assert report["suspects"] == [], report
bad = st.split_take(three, lines, [0.0, 1.3, 2.6], os.path.join(work, "vo3bad"),
                    expected={"a": 0.1, "b": 0.1, "c": 0.1})
assert len(bad["suspects"]) == 3, bad

payload = open(three, "rb").read()
out = os.path.join(work, "riff.wav")
kind = tg.write_audio_payload(payload, "audio/wav; codecs=audio/pcm; rate=24000", out)
written = open(out, "rb").read()
assert kind == "riff", kind
assert written == payload, "RIFF payload was reinterpreted"
assert written[:4] == b"RIFF" and written.count(b"RIFF") == 1

pcm = struct.pack("<4800h", *([1000] * 4800))
out_pcm = os.path.join(work, "pcm.wav")
kind = tg.write_audio_payload(pcm, "audio/L16;codec=pcm;rate=24000", out_pcm)
assert kind == "pcm", kind
with wave.open(out_pcm, "rb") as handle:
    duration = handle.getnframes() / handle.getframerate()
assert 0.18 < duration < 0.22, duration
assert os.path.getsize(out_pcm) > len(pcm)

assert ml.music_ext(b"RIFFxxxx") == ".wav"
assert ml.music_ext(b"ID3xxxxx") == ".mp3"
assert ml.music_ext(b"\xff\xfbxxxx") == ".mp3"
assert ml.music_ext(b"xxxx") == ".bin"
bed = ml.save_music(b"RIFFfake-audio", os.path.join(work, "bed"))
assert bed.endswith(".wav") and open(bed, "rb").read() == b"RIFFfake-audio"

# F2: real ffmpeg stderr continues after the loudnorm JSON block.
lufs = rl.measure_lufs(three)
assert math.isfinite(lufs) and -80.0 < lufs < 0.0, lufs

# F3/F4: mock TTS and the sentence-start request; no network.
current = {"path": "", "starts": []}
tg.synthesize = lambda script, path, *args, **kwargs: shutil.copyfile(current["path"], path)
st.request_starts = lambda take, texts, *args, **kwargs: list(current["starts"])

loud = build(os.path.join(work, "loud.wav"), [
    ("speech", 1.0), ("silence", 0.5), ("speech", 1.5),
])
current.update(path=loud, starts=[0.0, 1.5])
same = build(os.path.join(work, "same.wav"), [("speech", 1.5, 2000)])
before = rl.measure_lufs(same)
info = rl.regenerate_line("Context.", "New line.", same, ref=same)
assert abs(info["gain_db"]) > 1.0, info
assert abs(rl.measure_lufs(same) - before) < 0.5, (before, info)

internal = build(os.path.join(work, "internal.wav"), [
    ("speech", 0.8), ("silence", 0.5),
    ("speech", 0.7), ("silence", 0.2),
    ("speech", 0.6), ("silence", 0.2),
])
current.update(path=internal, starts=[0.0, 1.3])
ref = build(os.path.join(work, "ref.wav"), [("speech", 1.5)])
line = rl.regenerate_line(
    "Open the assistant.", "Ask for the report, then export it.",
    os.path.join(work, "line.wav"), ref=ref,
)
assert line["start"] <= 1.3 + 1e-9, line
assert line["end"] >= 2.8 - 1e-9, line
assert line["end"] - line["start"] >= 1.5, line
assert line["warning"] is None, line
short_ref = build(os.path.join(work, "ref-short.wav"), [("speech", 0.3)])
short = rl.regenerate_line(
    "Open the assistant.", "Ask for the report, then export it.",
    os.path.join(work, "line-short.wav"), ref=short_ref,
)
assert short["ratio"] > 1.6 and short["warning"], short

# VoxCPM2 whole-script take: one call, blank line between lines.
assert vx.join_script([" First line. ", "", "Second line. "]) == "First line.\n\nSecond line."
try:
    vx.join_script(["", "  "])
    raise AssertionError("empty script was accepted")
except SystemExit:
    pass

# whisperX payload: wordTimings is exactly {word,start,end}; lineStarts has
# one start per script line, from the words and not from the ASR segments.
aligned = [
    {"text": " Hello there. ", "start": 0.0, "end": 0.5, "words": [
        {"word": " Hello", "start": 0.0, "end": 0.2},
        {"word": "there.", "start": 0.2, "end": 0.5},
        {"word": "lost"},
    ]},
    {"text": "Second.", "start": 0.6, "end": 1.0, "words": [
        {"word": " Second", "start": 0.601, "end": 0.8},
        {"word": "  ", "start": 0.8, "end": 0.9},
    ]},
]
payload_w = wx.build_payload("take.wav", "large-v3-turbo", "en", 1.234, aligned)
assert payload_w["wordTimings"] == [
    {"word": "Hello", "start": 0.0, "end": 0.2},
    {"word": "there.", "start": 0.2, "end": 0.5},
    {"word": "Second", "start": 0.601, "end": 0.8},
], payload_w["wordTimings"]
assert payload_w["sentences"] == [
    {"text": "Hello there.", "start": 0.0, "end": 0.5},
    {"text": "Second.", "start": 0.6, "end": 1.0},
], payload_w["sentences"]
assert "lineStarts" not in payload_w, payload_w
assert payload_w["audioSeconds"] == 1.234, payload_w
assert payload_w["text"] == "Hello there. Second."


def line_payload(segments, texts, ids=None):
    rows = [{"id": (ids or [])[i] if ids else f"l{i}", "text": text}
            for i, text in enumerate(texts)]
    return wx.build_payload("take.wav", "fixture", "en", 3.0, segments, rows)


def words(*items):
    rows = [{"word": word, "start": start, "end": start + 0.05}
            for word, start in items]
    return {"start": rows[0]["start"], "end": rows[-1]["end"], "words": rows}


# Two script lines inside one ASR sentence: the second line starts at its word.
payload = line_payload(
    [{"text": "First idea. Second idea.", **words(
        ("First", 0.0), ("idea.", 0.4), ("Second", 1.2), ("idea.", 1.6))}],
    ["First idea.", "Second idea."],
)
assert payload["lineStarts"] == [0.0, 1.2], payload["lineStarts"]

# One script line spanning two ASR sentences, and equal counts with shifted
# boundaries: the second line starts at "First", not at the sentence start 1.4.
payload = line_payload(
    [{"text": "Intro. First idea.", **words(
        ("Intro.", 0.0), ("First", 0.5), ("idea.", 0.8))},
     {"text": "Second part.", **words(("Second", 1.4), ("part.", 1.7))},
     {"text": "End.", **words(("End.", 2.2))}],
    ["Intro.", "First idea. Second part.", "End."],
)
assert payload["lineStarts"] == [0.0, 0.5, 2.2], payload["lineStarts"]
assert [row["start"] for row in payload["sentences"]] == [0.0, 1.4, 2.2]
assert payload["lineStarts"] != [row["start"] for row in payload["sentences"]]
assert st.starts_from_payload(payload, 3) == [0.0, 0.5, 2.2]

payload = line_payload(
    [{"text": "First idea.", **words(("First", 0.0), ("idea.", 0.4))},
     {"text": "Second part.", **words(("Second", 1.4), ("part.", 1.7))}],
    ["First idea. Second part."],
)
assert payload["lineStarts"] == [0.0], payload["lineStarts"]

# Case, accents and punctuation do not affect the match.
payload = line_payload(
    [{"text": "Nao e facil", **words(
        ("Não", 0.2), ("é", 0.5), ("fácil!", 0.8))}],
    ["NÃO, é fácil."],
)
assert payload["lineStarts"] == [0.2], payload["lineStarts"]
payload = line_payload(
    [{"text": "Dont stop", **words(("Dont", 0.0), ("stop", 0.3))}],
    ["Don't stop."],
)
assert payload["lineStarts"] == [0.0], payload["lineStarts"]

# A repeated line that fits two places is ambiguous, not a guess.
try:
    line_payload(
        [{"text": "Yes. Yes. Yes.", **words(
            ("Yes.", 0.1), ("Yes.", 0.5), ("Yes.", 0.9))}],
        ["Yes.", "Yes."],
    )
    raise AssertionError("ambiguous line starts were accepted")
except SystemExit as err:
    assert "ambiguous" in str(err) and "Yes." in str(err), err

# A line with no recognized word fails by name.
try:
    line_payload(
        [{"text": "Hello world.", **words(("Hello", 0.0), ("world.", 0.5))}],
        ["Hello world.", "Goodbye moon."],
    )
    raise AssertionError("an unaligned line was accepted")
except SystemExit as err:
    assert "could not align" in str(err) and "Goodbye moon." in str(err), err

# A payload with ASR sentence starts is refused by the splitter.
try:
    st.starts_from_payload(payload_w, 2)
    raise AssertionError("ASR sentence starts were accepted as line starts")
except SystemExit as err:
    assert "align_whisperx.py" in str(err) and "--lines" in str(err), err


print("PROBE OK")
`

function checkContracts() {
  const align = readFileSync(join(SKILL, "templates/single-take/align_whisperx.py"), "utf8")
  if (!/"without_timestamps": False/.test(align)) {
    throw new Error("align_whisperx.py must pass without_timestamps=False")
  }
  if (/whisperx|torch/.test(align.split("\n").filter((line) => /^import |^from /.test(line)).join("\n"))) {
    throw new Error("align_whisperx.py must import whisperX lazily")
  }
  const vox = readFileSync(join(SKILL, "templates/single-take/tts_voxcpm2.py"), "utf8")
  if (!/reference_wav_path=ref/.test(vox)) {
    throw new Error("tts_voxcpm2.py must clone from the approved reference")
  }
  const engines = readFileSync(join(SKILL, "references/engines.md"), "utf8")
  if (!/VoxCPM2 is the recommended local engine/.test(engines)) {
    throw new Error("engines.md must recommend VoxCPM2 locally")
  }
  if (!/without_timestamps=False/.test(engines) || !/3× faster/.test(engines)) {
    throw new Error("engines.md must document the whisperX flag and speed")
  }
  ok("contracts: VoxCPM2 + whisperX flags")
}

function checkSyntax() {
  const cache = mkdtempSync(join(tmpdir(), "create-audio-pyc-"))
  try {
    const python = [
      "templates/generate-vo.py",
      "templates/single-take/tts_gemini.py",
      "templates/single-take/tts_voxcpm2.py",
      "templates/single-take/align_whisperx.py",
      "templates/single-take/single_take.py",
      "templates/single-take/check_segments.py",
      "templates/single-take/music_lyria.py",
      "templates/single-take/replace_line.py",
    ]
    for (const rel of python) {
      run("python3", ["-m", "py_compile", join(SKILL, rel)], {
        env: { ...process.env, PYTHONPYCACHEPREFIX: cache },
      })
    }
    run("node", ["--check", join(SKILL, "templates/assemble-audio.mjs")])
    JSON.parse(readFileSync(join(SKILL, "templates/lines.json"), "utf8"))
    ok("syntax: templates")
  } finally {
    rmSync(cache, { recursive: true, force: true })
  }
}

// ffmpeg reads the terminal for interactive keys unless told not to; in a
// background process group that read raises SIGTTIN and the pipeline freezes
// in state T. Every ffmpeg call the skills ship must pass -nostdin.
function checkFfmpegNostdin() {
  const roots = [
    join(REPO, "skills/create-video"),
    join(REPO, "skills/create-audio"),
  ]
  const missing = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "__pycache__") walk(path)
        continue
      }
      if (!/\.(mjs|js|py)$/.test(entry.name)) continue
      const text = readFileSync(path, "utf8")
      const calls = [
        ...text.matchAll(/\(\s*"ffmpeg"\s*,\s*\[([^\]]*)\]/g),
        ...text.matchAll(/\[\s*(?:ffmpeg|"ffmpeg")\s*,([^\]]*)\]/g),
      ]
      for (const call of calls) {
        if (call[1].includes("-nostdin")) continue
        const line = text.slice(0, call.index).split("\n").length
        missing.push(`${path.slice(REPO.length + 1)}:${line}`)
      }
    }
  }
  for (const root of roots) {
    if (existsSync(root)) walk(root)
  }
  if (missing.length) throw new Error(`ffmpeg call without -nostdin: ${missing.join(", ")}`)
  ok("invariant: every skill ffmpeg call uses -nostdin")
}

// Pure split/snap/padding and payload logic; synthetic audio, no network.
function checkSingleTakeLogic() {
  const work = mkdtempSync(join(tmpdir(), "create-audio-take-"))
  try {
    const probe = join(work, "probe.py")
    writeFileSync(probe, PYTHON_PROBE)
    run("python3", [probe, join(SKILL, "templates/single-take"), work], {
      stdio: "inherit",
      env: { ...process.env, PYTHONPYCACHEPREFIX: join(work, "pyc") },
    })
    ok("single-take: split + padding + LUFS + replace + payload")
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function checkAssemble() {
  const work = mkdtempSync(join(tmpdir(), "create-audio-"))
  try {
    copyFileSync(join(SKILL, "templates/assemble-audio.mjs"), join(work, "assemble-audio.mjs"))
    copyFileSync(join(SKILL, "templates/lines.json"), join(work, "lines.json"))
    const vo = join(work, "default-vo")
    mkdirSync(vo)
    const lines = JSON.parse(readFileSync(join(work, "lines.json"), "utf8")).lines
    for (const line of lines) {
      run("ffmpeg", [
        "-nostdin",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=1",
        "-ac",
        "1",
        join(vo, `${line.id}.wav`),
      ])
    }
    run("node", ["assemble-audio.mjs"], { cwd: work, stdio: "inherit" })
    if (!existsSync(join(work, "episode.wav"))) throw new Error("missing episode.wav")
    ok("assemble-audio: episode.wav")
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

for (const [name, fn] of [
  ["package", checkPackage],
  ["contracts", checkContracts],
  ["privacy", checkPrivacy],
  ["syntax", checkSyntax],
  ["nostdin", checkFfmpegNostdin],
  ["single-take", checkSingleTakeLogic],
  ["assemble", checkAssemble],
]) {
  try {
    fn()
  } catch (err) {
    fail(name, err)
  }
}

console.log(`\n${passed.length} passed, ${failed.length} failed`)
if (failed.length) process.exit(1)
