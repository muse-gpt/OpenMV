# @wae/open-mv

Song-first music-video authoring.

```bash
npm install @wae/open-mv
```

The flow is deliberate and reviewable at every step:

```text
song.wav → analyze (tempo, sections) → plan (shots, camera, lyric style) → render (MP4)
```

## CLI

```bash
open-mv analyze <song.wav> [--out profile.json] [--json]
open-mv plan    <song.wav> [--lines lines.txt] [--sections sections.json] [--media media.json] [--profile profile.json] [--out plan.json] [--json]
open-mv render  <film.ts> --out out.mp4 [--json]
open-mv render  --song <song.wav> --out out.mp4 [--lines lines.txt] [--media media.json] [--transition 0.5] [--json]
open-mv render  --plan <plan.json> --out out.mp4 [--media media.json] [--song-volume 1] [--song-offset 0] [--mute-original] [--json]
open-mv verify  [--song <song.wav> | --plan <plan.json>] [--json]
open-mv listen review.html a.wav b.wav [more.wav ...]
open-mv presets [--json]
open-mv version
```

- `analyze` prints BPM, beat offset and the detected sections. `--out` stores the
  same profile JSON so a reviewed tempo and section list can be reused.
  The estimate assumes a steady tempo and four beats per bar. Check the pulse
  against the recording before fixing the cuts. Keep pickups and tails in the
  outer sections when editing the profile.
- `planGrid(plan)` applies the reviewed beat offset to cues and phrases.
  Duration conversions stay relative. Imported songs play without guide hits
  by default. Pass `{ hits: true }` to `compileSongMv` to audition the grid.
- `plan` prints the storyboard without rendering. `--profile` reads a stored
  analyse profile instead of re-reading the WAV, and `--sections` overrides the
  detected sections with a hand-corrected list. `--out` writes the plan that
  `render --plan` later consumes.
- `render` accepts a film module, a song, or a reviewed plan. The song mode
  analyses, plans and renders in one pass.
- `listen` embeds the takes in a single offline file. Export matching ranges
  with `film.renderAudio()` and switch takes at the same playback position.
  Use `film.monitorTracks()` to list sources and groups for solo or mute.
- Analysed profiles and plans retain the song path. Rendering imports that WAV
  as the lead audio track at full level by default and suppresses the unrelated
  synthetic pad. Use `--song-volume 0.5`, `--song-offset 12`, `--song-src` or
  `--mute-original` to override that choice. `--bgm` remains available through the
  programmatic `compileSongMv` API when a synthetic bed is explicitly wanted.
- `--transition` overlaps shots without moving later section starts. Lyric
  lines wait until their authored downbeat, and gaps between corrected
  sections are held by the outgoing shot instead of being deleted.
- `--lines lyrics.txt` keeps the original plain-text behavior: non-empty,
  non-comment lines are distributed across section durations. The same option
  accepts `.lrc` files for exact vocal timing:

  ```lrc
  [ti:song title]
  [00:00.50]first line
  [00:02.25][00:18.00]repeated line
  ```

  LRC timestamps are absolute song-clock seconds, metadata tags and repeated
  timestamps are handled, and repeated line timestamps create separate lines.
  Enhanced-LRC word tags such as `<00:01.20>` additionally drive progressive
  karaoke highlighting: each timed word/character range lights up in the
  palette's `hot` color while the line remains visible. Every word tag must
  cover the complete line, including spaces; plain LRC keeps the normal lyric
  style. Each line stays until the next timestamp (or its explicit `end` in a
  reviewed plan). Timed lines are assigned to the section containing their
  start, and a long line continues across a section cut. Invalid ordering,
  out-of-section times and mixed timed/untimed input fail explicitly. The saved
  `plan.json` preserves `at`/`end`/`words`, so rendering from a reviewed plan
  does not redistribute or discard the timing.
- `--media media.json` binds real video or images by section id or shot index:

  ```json
  {
    "verse": "footage/verse.mp4",
    "chorus": { "src": "footage/chorus.mp4", "srcIn": 12.5, "speed": 0.5, "fit": "cover", "crop": { "x": 0.1, "y": 0, "w": 0.8, "h": 1 }, "opacity": 0.9, "audio": { "volume": 0.35, "fadeIn": 0.2, "fadeOut": 0.4 } },
    "2": { "src": "images/outro.png", "fit": "contain" }
  }
  ```

  Relative source paths resolve from the map file. `srcIn` and audio fades are
  seconds, `speed` is a positive playback multiplier, `fit` defaults to
  `cover`, and `crop` selects a normalized source rectangle before fitting.
  The footage sits behind the lyric text. `audio` is opt-in: omit it to keep
  footage silent under the song bed. Speed and embedded audio are video-only
  and share the same source clock. Embedded audio follows the shot's global
  timeline and stops at the scene edge; still images cannot carry video
  playback controls.
- `verify` renders to a temporary file and runs the film delivery checks:
  frame count, duration, audio level, clipping and scene spans.

Only PCM WAV is accepted as a song; convert other containers first instead of
decoding implicitly. Native analysis and rendering currently ship for Windows
x64.

## License

Apache-2.0.
