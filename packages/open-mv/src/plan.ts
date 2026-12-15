/**
 * MV script layer: song structure → storyboard script → Film.
 *
 * This is where the MV flow diverges from a short film: a short film starts
 * from a script, an MV starts from the song. Only two checkable steps happen
 * here:
 * 1. {@link planSongMv} turns a `SongProfile` into a serializable, reviewable
 *    storyboard script;
 * 2. {@link compileSongMv} compiles that script into a Film.
 *
 * Script and compilation are separate so the script becomes a reviewable
 * artifact: reviewing it does not require re-listening to the song, and a song
 * structure change does not require rewriting picture code.
 */
import { Film, colorToken, glow, grain, image, text, video } from './film/index.js';
import type { ItemInput, PhraseInput } from './film/index.js';

import { cameraById, paletteBackground, paletteById, paletteDesign, textStyleById } from './presets.js';
import { beatGrid, drumSegments } from './mv.js';
import type { BeatGrid } from './mv.js';
import type { SongProfile, SongSection } from './song.js';
import type { LyricVoiceInput } from './mv.js';

export interface SongLineInput {
    text: string;
    /** Lyric-style id overriding this line. */
    style?: string;
    /** Absolute song-clock start in seconds (LRC or reviewed timing). */
    at?: number;
    /** Absolute song-clock end in seconds; otherwise the next line start or section end. */
    end?: number;
    /** Enhanced-LRC word timings, absolute song-clock seconds. */
    words?: Array<{ text: string; at: number }>;
}

/** Optional real footage behind one song section. */
export interface ShotMedia {
    /** Video or image path consumed by the renderer. */
    src: string;
    /** Source playback offset in seconds (video only). */
    srcIn?: number;
    /** Playback multiplier (video only); `0.5` is slow motion. */
    speed?: number;
    fit?: 'cover' | 'contain' | 'stretch';
    opacity?: number;
    radius?: number;
    /** Set false for a documented missing-slot instead of a render error. */
    required?: boolean;
    /** Normalized source rectangle applied before fitting. */
    crop?: { x: number; y: number; w: number; h: number };
    /** Opt into the video's first audio stream. Fades are seconds; omitted
     *  keeps footage silent so the imported song stays the only bed. */
    audio?: { volume?: number; fadeIn?: number; fadeOut?: number };
}

/** One shot: a song section plus the lyric lines it carries. */
export interface SongShot {
    index: number;
    section: SongSection;
    start: number;
    end: number;
    palette: string;
    camera: string;
    textStyle: string;
    lines: SongLineInput[];
    /** Footage assignment; absent keeps the generated palette background. */
    media?: ShotMedia;
}

/** A serializable storyboard script: reviewing this one object is enough. */
export interface SongMvPlan {
    song: SongProfile;
    fps: number;
    /** Exact rational frames per second `[numerator, denominator]` (NTSC: `[30000, 1001]`). */
    rationalFps?: [number, number];
    /** Whole-film compositing color space; passed straight to the shared Film. */
    compositing?: 'stored' | 'linear-srgb';
    /** Project-level key light for material shading. */
    light?: { azimuth?: number; elevation: number; intensity?: number };
    width: number;
    height: number;
    palette: string;
    /** `auto` selects a camera move from section kind and energy. */
    camera: string;
    textStyle: string;
    shots: SongShot[];
}

export interface SongMvOptions {
    song: SongProfile;
    /** Lyric lines, distributed across shots in proportion to duration. */
    lines?: Array<string | SongLineInput>;
    /** Shifts every line and word time in seconds; positive delays the lyrics. */
    lyricOffset?: number;
    palette?: string;
    /** Fixed camera-move id; defaults to `auto`. */
    camera?: string;
    textStyle?: string;
    /** Footage assignments keyed by section id or shot index. */
    media?: Record<string, ShotMedia>;
    fps?: number;
    /** Exact rational frame rate; `fps` must agree with it when both are given. */
    rationalFps?: [number, number];
    /** Whole-film compositing color space (default `stored`). */
    compositing?: 'stored' | 'linear-srgb';
    /** Project-level key light for material shading. */
    light?: { azimuth?: number; elevation: number; intensity?: number };
    width?: number;
    height?: number;
}

/** Arranges song structure into an MV storyboard script (no rendering). */
export function planSongMv(options: SongMvOptions): SongMvPlan {
    let rate = options.fps ?? 30;
    if (options.rationalFps) {
        const [numerator, denominator] = options.rationalFps;
        if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || numerator <= 0 || denominator <= 0) {
            throw new RangeError(`planSongMv: rationalFps needs positive integer parts, got [${numerator}, ${denominator}]`);
        }
        rate = numerator / denominator;
        if (options.fps !== undefined && Math.abs(options.fps - rate) > 0.5) {
            throw new RangeError(`planSongMv: fps ${options.fps} disagrees with the rational time base ${numerator}/${denominator}`);
        }
    }
    const fps = options.fps ?? Math.round(rate);
    const palette = paletteById(options.palette ?? 'neon-night');
    const textStyle = options.textStyle ?? 'lyric-clean';
    textStyleById(textStyle);
    if (options.song.sections.length === 0) {
        throw new Error('planSongMv: the song profile has no sections');
    }

    const lines: SongLineInput[] = offsetLines(
        (options.lines ?? []).map((line) =>
            typeof line === 'string' ? { text: line } : { text: line.text, style: line.style, at: line.at, end: line.end, words: line.words },
        ),
        options.lyricOffset ?? 0,
    );
    for (const [index, line] of lines.entries()) {
        if (line.at !== undefined && (!Number.isFinite(line.at) || line.at < 0)) {
            throw new Error(`planSongMv: lyric ${index + 1} start must be a non-negative finite number`);
        }
        if (line.end !== undefined && (!Number.isFinite(line.end) || line.end <= (line.at ?? 0))) {
            throw new Error(`planSongMv: lyric ${index + 1} end must be greater than its start`);
        }
    }
    const sections = options.song.sections;
    const timed = lines.filter((line): line is SongLineInput & { at: number } => line.at !== undefined);
    if (timed.length > 0 && timed.length !== lines.length) {
        throw new Error('planSongMv: either every lyric line needs an absolute `at`, or none should have one');
    }
    if (timed.length > 0) {
        for (let index = 1; index < timed.length; index++) {
            if (timed[index]!.at < timed[index - 1]!.at) {
                throw new Error('planSongMv: timed lyric lines must be in ascending order');
            }
        }
        const lastSection = sections[sections.length - 1]!;
        for (const line of timed) {
            if (line.at < sections[0]!.start || line.at >= lastSection.end) {
                throw new Error(`planSongMv: timed lyric at ${line.at}s is outside all song sections`);
            }
        }
    }
    const counts = allocate(lines.length, sections.map((section) => Math.max(0.5, section.end - section.start)));

    let cursor = 0;
    const timedIntervals = timed.map((line, lineIndex) => {
        const next = timed[lineIndex + 1];
        return {
            ...line,
            end: Math.min(line.end ?? next?.at ?? options.song.durationSeconds, options.song.durationSeconds),
        };
    });
    const shots: SongShot[] = sections.map((section, index) => {
        let assigned: SongLineInput[];
        if (timed.length > 0) {
            // A line can outlive the section where it started. Carry its
            // remaining interval into the next shot so a cut does not make the
            // lyric vanish before the next timestamp.
            assigned = timedIntervals.filter((line) => line.at < section.end && line.end > section.start);
        }
        else {
            const count = counts[index] ?? 0;
            assigned = lines.slice(cursor, cursor + count);
            cursor += count;
        }
        const style = textStyleFor(section, textStyle);
        const media = options.media?.[section.id] ?? options.media?.[String(index)];
        return {
            index,
            section,
            start: section.start,
            end: section.end,
            palette: palette.id,
            camera: options.camera ?? cameraFor(section, index),
            textStyle: style,
            lines: assigned,
            ...(media ? { media } : {}),
        };
    });

    return {
        song: options.song,
        fps,
        ...(options.rationalFps ? { rationalFps: options.rationalFps } : {}),
        ...(options.compositing ? { compositing: options.compositing } : {}),
        ...(options.light ? { light: options.light } : {}),
        width: options.width ?? 1920,
        height: options.height ?? 1080,
        palette: palette.id,
        camera: options.camera ?? 'auto',
        textStyle,
        shots,
    };
}

/** Shifts all absolute line and word times by `offset` seconds. */
export function offsetLines(lines: SongLineInput[], offset: number): SongLineInput[] {
    if (!Number.isFinite(offset)) {
        throw new Error(`lyric offset must be finite, got ${offset}`);
    }
    if (offset === 0) {
        return lines;
    }
    return lines.map((line) => ({
        ...line,
        ...(line.at === undefined ? {} : { at: line.at + offset }),
        ...(line.end === undefined ? {} : { end: line.end + offset }),
        ...(line.words === undefined
            ? {}
            : { words: line.words.map((word) => ({ ...word, at: word.at + offset })) }),
    }));
}

/**
 * Retimes a reviewed plan without losing its per-shot creative choices.
 *
 * Carried lyrics appear in multiple shots. Recover the distinct source lines
 * before replanning, materialize plain-text lines onto their current section
 * grid, then preserve each shot's camera, text style and media assignment over
 * the rebuilt timing. Reviewed shot ranges, rather than a possibly stale
 * analyse profile, define the sections used for reassignment.
 */
export function shiftSongPlan(plan: SongMvPlan, offset: number): SongMvPlan {
    const song: SongProfile = {
        ...plan.song,
        sections: plan.shots.map((shot) => ({
            ...shot.section,
            start: shot.start,
            end: shot.end,
        })),
    };
    const rebuilt = planSongMv({
        song,
        lines: offsetLines(reviewLines(plan), offset),
        palette: plan.palette,
        camera: plan.camera,
        textStyle: plan.textStyle,
        fps: plan.fps,
        ...(plan.rationalFps ? { rationalFps: plan.rationalFps } : {}),
        ...(plan.compositing ? { compositing: plan.compositing } : {}),
        ...(plan.light ? { light: plan.light } : {}),
        width: plan.width,
        height: plan.height,
    });
    rebuilt.shots = rebuilt.shots.map((shot, index) => {
        const reviewed = plan.shots[index];
        if (!reviewed) {
            return shot;
        }
        return {
            ...shot,
            camera: reviewed.camera,
            textStyle: reviewed.textStyle,
            media: reviewed.media,
        };
    });
    return rebuilt;
}

/** Recovers source lines, counting repeated identical lines independently. */
function reviewLines(plan: SongMvPlan): SongLineInput[] {
    const unique: SongLineInput[] = [];
    let previous = new Map<string, number>();
    for (const shot of plan.shots) {
        const sectionSeconds = Math.max(0, shot.end - shot.start);
        const lineSeconds = shot.lines.length > 0 ? sectionSeconds / shot.lines.length : 0;
        const current = new Map<string, number>();
        shot.lines.forEach((line, index) => {
            const timed = line.at === undefined
                ? { ...line, at: shot.start + index * lineSeconds, end: shot.start + (index + 1) * lineSeconds }
                : line;
            const key = reviewLineKey(timed);
            const carried = timed.at !== undefined
                && timed.at < shot.start
                && (previous.get(key) ?? 0) > 0;
            if (carried) {
                previous.set(key, previous.get(key)! - 1);
            }
            else {
                unique.push(timed);
            }
            current.set(key, (current.get(key) ?? 0) + 1);
        });
        previous = current;
    }
    return unique.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

/** `end` is deliberately excluded: a carried line owns one source interval. */
function reviewLineKey(line: SongLineInput): string {
    return JSON.stringify([
        line.text,
        line.style ?? null,
        line.at ?? null,
        line.words?.map((word) => [word.text, word.at]) ?? null,
    ]);
}

/** Overlays footage assignments on a reviewed plan without rewriting it. */
export function withShotMedia(plan: SongMvPlan, media: Record<string, ShotMedia>): SongMvPlan {
    return {
        ...plan,
        shots: plan.shots.map((shot, index) => ({
            ...shot,
            media: media[shot.section.id] ?? media[String(index)] ?? shot.media,
        })),
    };
}

export interface CompileOptions {
    /** Grain strength, 0 disables it (default 0.06). */
    grain?: number;
    /** Opt in to guide hits at bar starts and chorus entries. */
    hits?: boolean;
    /** BGM volume; `null` disables it (default 0.1). */
    bgm?: number | null;
    /** Fill the film with a drum-groove preset at the song BPM. */
    drums?: string | null;
    voice?: LyricVoiceInput | null;
    /** Performed instrumental phrases placed on the bed. */
    phrases?: PhraseInput[];
    /** Optional transition length in seconds; zero/undefined means hard cuts. */
    transitionSeconds?: number;
    /**
     * Imported original song level, 0..=1. When a plan carries `song.src`
     * the default is 1 and the synthetic BGM is suppressed; `null` disables
     * the imported song. Use `offset` when the plan starts later than the
     * audio file.
     */
    songVolume?: number | null;
    /** Source offset in seconds for the imported song (default 0). */
    songOffset?: number;
    /** Explicit source path, overriding `plan.song.src`. */
    songSrc?: string | null;
}

/** Compiles the script into a Film; picture, mixing and encoding belong to the shared renderer. */
export function compileSongMv(plan: SongMvPlan, options: CompileOptions = {}): Film {
    const palette = paletteById(plan.palette);
    const grid = planGrid(plan);
    const grainStrength = options.grain ?? 0.06;
    const film = new Film({
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        ...(plan.rationalFps ? { rationalFps: plan.rationalFps } : {}),
        ...(plan.compositing ? { compositing: plan.compositing } : {}),
        ...(plan.light ? { light: plan.light } : {}),
    }).design(paletteDesign(palette));

    // All seconds↔frame math runs on the exact rate, so an NTSC plan never
    // rounds a lyric or a beat onto the wrong frame.
    const fps = plan.rationalFps ? plan.rationalFps[0] / plan.rationalFps[1] : plan.fps;
    const songEndFrame = Math.max(1, Math.round(plan.song.durationSeconds * fps));
    const starts = plan.shots.map((shot) => Math.round(shot.start * fps));
    const ends = plan.shots.map((shot) => Math.round(shot.end * fps));
    for (const [index, shot] of plan.shots.entries()) {
        const start = starts[index]!;
        const end = ends[index]!;
        if (start < 0 || end <= start) {
            throw new Error(`compileSongMv: shot ${shot.section.id} has an invalid time range`);
        }
        if (index > 0 && start < ends[index - 1]!) {
            throw new Error(`compileSongMv: shot ${shot.section.id} starts before the previous section ends; correct the plan first`);
        }
        if (end > songEndFrame) {
            throw new Error(`compileSongMv: shot ${shot.section.id} exceeds the song duration`);
        }
    }

    // A transition overlaps the tail of the outgoing scene. Anchor each
    // outgoing scene's end at the next section's start so repeated transitions
    // do not pull every later line forward by another overlap. Gaps between
    // sections are held by the outgoing scene instead of being deleted.
    const heldEnds = ends.map((end, index) => Math.max(end, starts[index + 1] ?? songEndFrame));
    const sceneStarts: number[] = [];
    const sceneDurations: number[] = [];
    const leadFrames: number[] = [];
    let previousStart = 0;
    let previousDuration = 0;
    for (const [index, shot] of plan.shots.entries()) {
        const start = starts[index]!;
        const previousEnd = index === 0 ? 0 : previousStart + previousDuration;
        const requested = index > 0 && (options.transitionSeconds ?? 0) > 0 ? Math.round(options.transitionSeconds! * fps) : 0;
        const transitionFrames = Math.max(0, Math.min(requested, ends[index]! - start, previousDuration));
        const sceneStart = index === 0 ? 0 : previousEnd - transitionFrames;
        const sceneDuration = Math.max(1, heldEnds[index]! - sceneStart);
        sceneStarts.push(sceneStart);
        sceneDurations.push(sceneDuration);
        leadFrames.push(start - sceneStart);
        previousStart = sceneStart;
        previousDuration = sceneDuration;
    }

    for (const [shotIndex, shot] of plan.shots.entries()) {
        const start = starts[shotIndex]!;
        const end = ends[shotIndex]!;
        const sectionDuration = Math.max(1, end - start) / fps;
        const sceneDuration = sceneDurations[shotIndex]! / fps;
        const lead = leadFrames[shotIndex]! / fps;
        const style = textStyleById(shot.textStyle);
        const lineDuration = shot.lines.length > 0 ? (end - start) / shot.lines.length / fps : sectionDuration;
        const items: ItemInput[] = [];
        if (shot.media) {
            items.push(mediaItem(shot.media, lead, sceneDuration));
        }
        if (style.glow) {
            items.push(glow({ at: 0, dur: sceneDuration, x: 0.5, y: 0.5, radius: 0.36, color: colorToken('glow'), intensity: 0.4 }));
        }
        shot.lines.forEach((line, index) => {
            const styleOfLine = line.style ? textStyleById(line.style) : style;
            const karaoke = line.words && line.at !== undefined
                ? karaokeForWords(line.text, line.words, fps, colorToken('hot'))
                : undefined;
            // Timed lyrics use absolute song-clock positions. The scene lead
            // only compensates for a transition overlap; it must not move the
            // lyric away from its reviewed timestamp.
            const at = line.at === undefined ? lead + index * lineDuration : lead + Math.max(0, line.at - start / fps);
            const visibleStart = line.at === undefined ? start / fps : Math.max(line.at, start / fps);
            const dur = line.end === undefined || line.at === undefined ? lineDuration : line.end - visibleStart;
            items.push(
                text({
                    at,
                    dur: Math.max(1 / fps, dur),
                    content: line.text,
                    y: 0.5,
                    size: styleOfLine.size,
                    bold: styleOfLine.bold,
                    color: colorToken(styleOfLine.color),
                    align: styleOfLine.align ?? 'center',
                    rise: styleOfLine.rise ?? 0,
                    stagger: styleOfLine.stagger ?? 1,
                    glow: styleOfLine.glow ? colorToken('glow') : undefined,
                    karaoke,
                }),
            );
        });
        if (grainStrength > 0) {
            items.push(grain({ at: 0, dur: sceneDuration, strength: grainStrength, density: 14000 }));
        }
        const transitionFrames = shotIndex === 0 ? 0 : start - sceneStarts[shotIndex]!;
        film.scene({
            // The song section id is the stable handle a review note or a
            // partial re-render points at.
            id: shot.section.id,
            duration: sceneDuration,
            transition: transitionFrames > 0 ? { kind: 'crossfade', duration: transitionFrames / fps } : undefined,
            background: paletteBackground(palette),
            camera: cameraOf(shot.camera),
            items,
        });
    }

    const sfx: Array<{ at: number; onset?: number; kind: 'tick' | 'impact' | 'riser'; volume: number }> = [];
    if (options.hits) {
        const barSeconds = grid.barSeconds;
        const bars = Math.ceil((plan.song.durationSeconds - grid.phase) / barSeconds);
        for (let bar = 0; bar < bars; bar++) {
            const at = grid.phase + bar * barSeconds;
            if (Math.round(at * fps) < songEndFrame) sfx.push({ at, onset: at, kind: 'tick', volume: 0.1 });
        }
        for (const shot of plan.shots) {
            if (shot.section.kind === 'chorus') {
                sfx.push({ at: shot.section.start, kind: 'impact', volume: 0.3 });
                if (shot.section.start > barSeconds) {
                    sfx.push({ at: shot.section.start - barSeconds, kind: 'riser', volume: 0.2 });
                }
            }
        }
    }

    const voice = options.voice;
    const drums = options.drums;
    const songSrc = options.songSrc === undefined ? plan.song.src : options.songSrc;
    const songVolume = options.songVolume === undefined ? (songSrc ? 1 : null) : options.songVolume;
    const songOffset = options.songOffset ?? 0;
    if (songVolume !== null && (!Number.isFinite(songVolume) || songVolume < 0 || songVolume > 1)) {
        throw new Error(`compileSongMv: songVolume must be within 0..=1 or null, got ${songVolume}`);
    }
    if (!Number.isFinite(songOffset) || songOffset < 0) {
        throw new Error(`compileSongMv: songOffset must be a non-negative number, got ${songOffset}`);
    }
    const songRequested = options.songVolume === undefined ? typeof songSrc === 'string' && songSrc.length > 0 : songVolume !== null;
    const importSong = typeof songSrc === 'string' && songSrc.length > 0 && songVolume !== null && songVolume > 0;
    film.audio({
        // The imported original is the lead track. A synthetic pad is only
        // added when explicitly requested, so `--song` never covers the actual
        // recording with a second, unrelated chord bed. Explicitly setting the
        // song level (including zero) still counts as requesting that lead
        // track and suppresses the pad unless `bgm` was set separately.
        bgm: options.bgm === null || (options.bgm === undefined && songRequested) ? null : { volume: options.bgm ?? 0.1 },
        sfx,
        ...(importSong
            ? {
                  clips: [
                      {
                          src: songSrc,
                          at: 0,
                          offset: songOffset,
                          volume: songVolume,
                          required: true,
                      },
                  ],
              }
            : {}),
        ...(drums
            ? {
                  patterns: drumSegments(drums, plan.song.bpm, plan.song.durationSeconds, grid.barSeconds, 0.75, grid.phase),
              }
            : {}),
        ...(options.phrases?.length ? { phrases: options.phrases } : {}),
        ...(voice
            ? {
                  voice: [
                      {
                          at: voice.at ?? 0,
                          volume: voice.volume ?? 0.9,
                          song: {
                              tempoBpm: plan.song.bpm,
                              breath: voice.breath ?? 0.08,
                              seed: voice.seed ?? 1,
                              syllables: voice.syllables,
                          },
                      },
                  ],
              }
            : {}),
    });

    return film;
}

/** Lowers one reviewed footage assignment to a film image/video item. */
function mediaItem(media: ShotMedia, at: number, dur: number): ItemInput {
    if (!media || typeof media.src !== 'string' || media.src.length === 0) {
        throw new Error('compileSongMv: shot media requires a non-empty src');
    }
    if (media.opacity !== undefined && (!Number.isFinite(media.opacity) || media.opacity < 0 || media.opacity > 1)) {
        throw new Error(`compileSongMv: media opacity must be within 0..=1 for ${media.src}`);
    }
    if (media.srcIn !== undefined && (!Number.isFinite(media.srcIn) || media.srcIn < 0)) {
        throw new Error(`compileSongMv: media srcIn must be non-negative for ${media.src}`);
    }
    if (media.speed !== undefined && (!Number.isFinite(media.speed) || media.speed <= 0)) {
        throw new Error(`compileSongMv: media speed must be greater than zero for ${media.src}`);
    }
    if (media.fit !== undefined && !['cover', 'contain', 'stretch'].includes(media.fit)) {
        throw new Error(`compileSongMv: unsupported media fit ${media.fit} for ${media.src}`);
    }
    if (media.crop) {
        const { x, y, w, h } = media.crop;
        const values = [x, y, w, h];
        if (values.some((value) => !Number.isFinite(value)) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1 || y + h > 1) {
            throw new Error(`compileSongMv: media crop must be inside the source with positive w,h for ${media.src}`);
        }
    }
    if (media.audio) {
        const { volume, fadeIn, fadeOut } = media.audio;
        if (volume !== undefined && (!Number.isFinite(volume) || volume < 0 || volume > 1)) {
            throw new Error(`compileSongMv: media audio volume must be within 0..=1 for ${media.src}`);
        }
        for (const [name, value] of [['fadeIn', fadeIn], ['fadeOut', fadeOut]] as const) {
            if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
                throw new Error(`compileSongMv: media audio ${name} must be non-negative for ${media.src}`);
            }
        }
    }
    const common = {
        at,
        dur,
        x: 0.5,
        y: 0.5,
        w: 1,
        h: 1,
        fit: media.fit ?? 'cover',
        opacity: media.opacity ?? 1,
        radius: media.radius ?? 0,
        fadeIn: 0,
        fadeOut: 0,
        required: media.required ?? true,
        crop: media.crop,
    };
    // A still image must not receive a frame-offset field that only video
    // understands. Extension sniffing is limited to the two common cases;
    // explicit `.gif`/`.webp` still images are routed through the image path.
    if (/\.(png|jpe?g|webp|bmp|gif|tif?f)$/i.test(media.src)) {
        if (media.audio !== undefined || media.speed !== undefined) {
            throw new Error(`compileSongMv: still image media cannot carry video playback controls for ${media.src}`);
        }
        return image({ ...common, src: media.src });
    }
    return video({ ...common, src: media.src, srcIn: media.srcIn ?? 0, speed: media.speed, audio: media.audio });
}

/** Lowers enhanced-LRC word times to Unicode scalar ranges in global frames. */
function karaokeForWords(
    text: string,
    words: NonNullable<SongLineInput['words']>,
    fps: number,
    color: string,
): { color: string; segments: Array<{ start: number; end: number; atFrame: number }> } {
    const chars = [...text];
    let cursor = 0;
    const segments = words.map((word) => {
        const index = text.indexOf(word.text, cursor);
        if (index < 0) {
            throw new Error(`compileSongMv: karaoke word "${word.text}" does not occur in "${text}" after scalar ${cursor}`);
        }
        const start = [...text.slice(0, index)].length;
        const end = start + [...word.text].length;
        cursor = index + word.text.length;
        if (!Number.isFinite(word.at) || word.at < 0) {
            throw new Error(`compileSongMv: karaoke word "${word.text}" has an invalid timestamp`);
        }
        return { start, end, atFrame: Math.round(word.at * fps) };
    });
    if (segments.length === 0 || segments[0]!.start !== 0 || segments[segments.length - 1]!.end !== chars.length) {
        throw new Error('compileSongMv: karaoke words must cover the complete lyric, including spaces');
    }
    return { color, segments };
}

/** Distributes `total` lines across shots by weight (largest remainder, stable order). */
function allocate(total: number, weights: number[]): number[] {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (total === 0 || sum === 0) {
        return weights.map(() => 0);
    }
    const exact = weights.map((weight) => (total * weight) / sum);
    const counts = exact.map((value) => Math.floor(value));
    let remainder = total - counts.reduce((a, b) => a + b, 0);
    const order = exact
        .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
        .sort((a, b) => b.fraction - a.fraction);
    for (const entry of order) {
        if (remainder <= 0) {
            break;
        }
        counts[entry.index] = (counts[entry.index] ?? 0) + 1;
        remainder--;
    }
    return counts;
}

function cameraFor(section: SongSection, index: number): string {
    if (section.kind === 'chorus') {
        return section.energy >= 0.85 ? 'rise' : 'settle';
    }
    if (section.kind === 'intro' || section.kind === 'outro') {
        return 'pull-out';
    }
    return index % 2 === 0 ? 'push-in' : 'drift-left';
}

function textStyleFor(section: SongSection, fallback: string): string {
    if (section.kind === 'chorus') {
        return section.energy >= 0.85 ? 'lyric-big' : 'lyric-glow';
    }
    if (section.kind === 'intro' || section.kind === 'outro') {
        return 'caption';
    }
    return fallback;
}

function cameraOf(id: string) {
    const camera = cameraById(id);
    return {
        zoomFrom: camera.zoomFrom,
        zoomTo: camera.zoomTo,
        focusFrom: camera.focusFrom,
        focusTo: camera.focusTo,
        ease: camera.ease,
    };
}

/** For callers to verify: the beat grid the script actually uses.
 *
 *  The accent projection runs in the native core on an integer frame hint, so
 *  the grid keeps `plan.fps`; the rational base governs the picture and the
 *  encoded clock, not the beat-grid sampling the core expects. */
export function planGrid(plan: SongMvPlan): BeatGrid {
    return beatGrid(plan.song.bpm, plan.fps, plan.song.beatOffsetSeconds);
}
