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
import struct
import sys
import wave

sys.path.insert(0, sys.argv[1])
work = sys.argv[2]

import single_take as st
import tts_gemini as tg
import music_lyria as ml

SR = 48000


def burst(seconds, amp=8000):
    return [int(amp * math.sin(2 * math.pi * 220 * i / SR)) for i in range(int(seconds * SR))]


def silence(seconds):
    return [0] * int(seconds * SR)


def build(path, parts):
    samples = []
    for kind, seconds in parts:
        samples.extend(burst(seconds) if kind == "speech" else silence(seconds))
    with wave.open(path, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(SR)
        handle.writeframes(struct.pack("<%dh" % len(samples), *samples))
    return path


take = build(os.path.join(work, "take.wav"), [
    ("speech", 0.8), ("silence", 0.2),
    ("speech", 0.8), ("silence", 0.05),
    ("speech", 0.75), ("silence", 0.5),
    ("speech", 5.9), ("silence", 2.0),
    ("speech", 1.0),
])

levels = st.frame_db(st.read_pcm(take))
speech_start, speech_end = st.speech_bounds(levels)
pauses = st.find_pauses(levels, start=speech_start, end=speech_end)
centers = [round(st.pause_center_ms(pause) / 1000.0, 3) for pause in pauses]
assert centers == [0.9, 2.85, 10.0], centers

# Nearest pause per timestamp, monotonic: not the two longest pauses.
chosen = st.assign_boundaries([0.0, 1.0, 2.6], pauses, 3)
assert chosen == [0, 1], chosen
# Two targets whose nearest pause is the same: the DP must move the second forward.
chosen = st.assign_boundaries([0.0, 0.95, 0.99], pauses, 3)
assert chosen == [0, 1], chosen
try:
    st.assign_boundaries([0.0, 1.0, 2.6], pauses[:1], 3)
    raise AssertionError("missing pauses were accepted")
except ValueError:
    pass

spans = st.segment_spans(pauses, [0, 1], speech_start, speech_end, len(levels))
assert len(spans) == 3, spans
for left, right in zip(spans, spans[1:]):
    assert left[1] <= right[0], spans

lines = [{"id": "a", "text": "one"}, {"id": "b", "text": "two"}, {"id": "c", "text": "three"}]
report = st.split_take(take, lines, [0.0, 1.0, 2.6], work)
assert len(report["segments"]) == 3, report
assert [row["id"] for row in report["segments"]] == ["a", "b", "c"]
assert all(os.path.getsize(row["file"]) > 1000 for row in report["segments"])

payload = open(take, "rb").read()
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

print("PROBE OK")
`

function checkSyntax() {
  const cache = mkdtempSync(join(tmpdir(), "create-audio-pyc-"))
  try {
    const python = [
      "templates/generate-vo.py",
      "templates/single-take/tts_gemini.py",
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

// Pure split/snap and payload logic, synthetic audio, no network.
function checkSingleTakeLogic() {
  const work = mkdtempSync(join(tmpdir(), "create-audio-take-"))
  try {
    const probe = join(work, "probe.py")
    writeFileSync(probe, PYTHON_PROBE)
    run("python3", [probe, join(SKILL, "templates/single-take"), work], {
      stdio: "inherit",
      env: { ...process.env, PYTHONPYCACHEPREFIX: join(work, "pyc") },
    })
    ok("single-take: split + snap + RIFF/music detection")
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
  ["privacy", checkPrivacy],
  ["syntax", checkSyntax],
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
