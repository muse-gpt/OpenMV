/**
 * MV builders: compile lyric lines and beats into a Film.
 *
 * Nothing is rendered here and the engine is not copied: picture, mixing and
 * encoding all belong to the shared renderer. This layer only lowers MV authoring intent
 * (lyrics, meter, palette, camera, lyric style) into scenes and tracks. Time in
 * the authoring layer is always seconds and beats; {@link beatGrid} owns the
 * frame conversion together with the engine.
 */
import { Film, colorToken, glow, grain, projectAccents, shape, text } from './film/index.js';
import type { Coda, NoteInput, Onset, PhraseInput, Vowel } from './film/index.js';

import { cameraById, paletteBackground, paletteById, paletteDesign, textStyleById } from './presets.js';
import type { MvCamera, MvPalette, MvTextStyle } from './presets.js';

/** Beat grid: the single owner of BPM-to-frame conversion. */
export interface BeatGrid {
    /** Film time of beat zero. Duration conversions never include this offset. */
    phase: number;
    fps: number;
    bpm: number;
    beatSeconds: number;
    beatFrames: number;
    barSeconds: number;
    barFrames: number;
    secondsOf(beats: number): number;
    framesOf(beats: number): number;
    /** Reuse a motif at an absolute beat. Tempo changes use project beats.
     *  The performed offset moves the sound without moving the image. */
    phrase(
        start: number,
        notes: readonly (Omit<NoteInput, 'at' | 'onset' | 'duration'> & {
            beat: number; beats: number; offsetMs?: number; attackMs?: number;
        })[],
        options?: { phase?: number; transpose?: number; changes?: readonly { beat: number; bpm: number }[] },
    ): NoteInput[];
    /** Snap an accent and its preparation/release to the same absolute grid.
     * Lead and tail are beats. Phase is the song's downbeat in film seconds. */
    cue(beat: number, options?: { lead?: number; tail?: number; phase?: number }): {
        startFrame: number;
        hitFrame: number;
        endFrame: number;
        at: number;
        hit: number;
        dur: number;
    };
}

/** Builds a beat grid from BPM and frame rate (4/4, four beats per bar).
 *
 *  `fps` is the integer display hint; a declared rational base governs every
 *  frame projection so beat cues land on the same clock as cues and narration. */
export function beatGrid(bpm: number, fps: number, origin = 0, rationalFps?: readonly [number, number]): BeatGrid {
    if (!Number.isFinite(origin) || origin < 0) throw new RangeError('beatGrid: expected a non-negative phase');
    if (!Number.isFinite(bpm) || bpm <= 0) {
        throw new Error(`beatGrid: bpm must be positive, got ${bpm}`);
    }
    if (!Number.isInteger(fps) || fps <= 0) {
        throw new Error(`beatGrid: fps must be a positive integer, got ${fps}`);
    }
    let rate = fps;
    if (rationalFps !== undefined) {
        const [numerator, denominator] = rationalFps;
        if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || numerator <= 0 || denominator <= 0) {
            throw new RangeError(`beatGrid: rationalFps needs positive integer parts, got [${numerator}, ${denominator}]`);
        }
        rate = numerator / denominator;
        if (Math.abs(fps - rate) > 0.5) {
            throw new RangeError(`beatGrid: fps ${fps} disagrees with the rational time base ${numerator}/${denominator}`);
        }
    }
    const beatSeconds = 60 / bpm;
    return {
        phase: origin,
        fps,
        bpm,
        beatSeconds,
        beatFrames: beatSeconds * rate,
        barSeconds: beatSeconds * 4,
        barFrames: beatSeconds * 4 * rate,
        secondsOf: (beats) => beats * beatSeconds,
        framesOf: (beats) => Math.round(beats * beatSeconds * rate),
        phrase(start, notes, { phase = origin, transpose = 0, changes = [] } = {}) {
            if (!Number.isInteger(transpose)) throw new RangeError('transpose must be an integer');
            const bounds = notes.flatMap(({ beat, beats, offsetMs, attackMs }) => {
                if (!(beats > 0)) throw new RangeError('phrase length must be positive');
                return [{ beat: start + beat, offsetMs, attackMs }, { beat: start + beat + beats }];
            });
            const times = projectAccents({ tempo: [{ beat: 0, bpm }, ...changes], fps, rationalFps, phase }, bounds);
            return notes.map(({ beat, beats, offsetMs, attackMs, ...voice }, i) => {
                const { contact, onset } = times[i * 2]!;
                const duration = times[i * 2 + 1]!.contact - contact;
                const note = voice.note === undefined ? undefined : voice.note + transpose;
                if (note !== undefined && (!Number.isInteger(note) || note < 0 || note > 127)) {
                    throw new RangeError('phrase pitch outside the MIDI range');
                }
                return { ...voice, note, at: Math.max(0, contact), onset, duration };
            });
        },
        cue(beat, { lead = 0, tail = 1, phase = origin } = {}) {
            if (![beat, lead, tail, phase].every(Number.isFinite) || lead < 0 || tail <= 0) {
                throw new RangeError('beatGrid.cue: expected finite times, non-negative lead and positive tail');
            }
            const frameAt = (b: number) => Math.round((phase + b * beatSeconds) * rate);
            const startFrame = Math.max(0, frameAt(beat - lead));
            const hitFrame = frameAt(beat);
            const endFrame = frameAt(beat + tail);
            if (![startFrame, hitFrame, endFrame].every(Number.isSafeInteger) || hitFrame < 0 || endFrame <= hitFrame) {
                throw new RangeError('beatGrid.cue: accent must be on the film timeline with at least one frame of release');
            }
            return { startFrame, hitFrame, endFrame, at: startFrame / rate, hit: hitFrame / rate, dur: (endFrame - startFrame) / rate };
        },
    };
}

/** One lyric line. */
export interface LyricLineInput {
    text: string;
    /** Beats this line occupies (default 4 = one bar). */
    beats?: number;
    /** Lyric-style id for this line (overrides the film default). */
    style?: string;
}

/** One synthesized vocal phrase (the `media.voice` contract: five vowels × seven onset classes × three nasal codas). */
export interface LyricVoiceInput {
    syllables: Array<{ onset?: Onset; vowel: Vowel; coda?: Coda; pitch: number; beats: number }>;
    /** Start time in seconds; defaults to the first lyric line. */
    at?: number;
    volume?: number;
    breath?: number;
    seed?: number;
}

/** MV builder options. */
export interface LyricMvOptions {
    lines: LyricLineInput[];
    /** Tempo, default 100 BPM. */
    tempoBpm?: number;
    fps?: number;
    /** Exact picture rate; beats and cues project through it, not the hint. */
    rationalFps?: [number, number];
    width?: number;
    height?: number;
    /** Palette id, default `neon-night`. */
    palette?: string;
    /** Camera-move id, default `push-in`. */
    camera?: string;
    /** Opening title (occupies `titleBeats` beats). */
    title?: string;
    titleBeats?: number;
    /** Film-wide default lyric style, default `lyric-clean`. */
    textStyle?: string;
    /** BGM volume; `null` disables it. */
    bgm?: number | null;
    /** Place one hit sound at the start of every lyric line. */
    hits?: boolean;
    /** Synthesized vocal; omitted means picture and BGM only. */
    voice?: LyricVoiceInput | null;
    /** Performed instrumental phrases placed on the bed. */
    phrases?: PhraseInput[];
    /** Fill the film with drum-groove segments at `tempoBpm`. */
    drums?: string | null;
    /** Optional transition into each lyric scene, in beats. */
    transitionBeats?: number;
    /** Grain strength, 0 disables it. */
    grain?: number;
}

/**
 * Compiles lyric lines into one MV.
 *
 * Every line becomes a scene whose duration comes from its beat count; style,
 * palette and camera come from the preset catalogue. Unknown preset ids, empty
 * lyrics or an invalid BPM throw explicitly instead of falling back silently.
 */
export function lyricMv(options: LyricMvOptions): Film {
    if (options.lines.length === 0) {
        throw new Error('lyricMv: at least one lyric line is required');
    }
    const fps = options.fps ?? 30;
    const bpm = options.tempoBpm ?? 100;
    const grid = beatGrid(bpm, fps, 0, options.rationalFps);
    const palette = paletteById(options.palette ?? 'neon-night');
    const camera = cameraById(options.camera ?? 'push-in');
    const defaultStyle = textStyleById(options.textStyle ?? 'lyric-clean');
    const grainStrength = options.grain ?? 0.06;
    if (options.transitionBeats !== undefined && (!Number.isFinite(options.transitionBeats) || options.transitionBeats < 0)) {
        throw new Error(`lyricMv: transitionBeats must be a non-negative finite number, got ${options.transitionBeats}`);
    }

    const film = new Film({
        width: options.width ?? 1920,
        height: options.height ?? 1080,
        fps,
        ...(options.rationalFps === undefined ? {} : { rationalFps: options.rationalFps }),
    }).design(paletteDesign(palette));
    let cursor = 0;
    const lineStarts: number[] = [];
    const titleDuration = options.title ? grid.secondsOf(options.titleBeats ?? 4) : 0;

    if (options.title) {
        film.scene({
            id: 'title',
            duration: titleDuration,
            background: paletteBackground(palette),
            camera: cameraOf(camera),
            items: [
                glow({ at: 0, dur: titleDuration, x: 0.5, y: 0.46, radius: 0.4, color: colorToken('glow'), intensity: 0.5 }),
                titleText(options.title, titleDuration, textStyleById('title-stack')),
                ...(grainStrength > 0 ? [grain({ at: 0, dur: titleDuration, strength: grainStrength, density: 14000 })] : []),
            ],
        });
        cursor = titleDuration;
    }

    const durations = options.lines.map((line) => Math.max(0.35, grid.secondsOf(line.beats ?? 4)));
    const sectionStarts = durations.map((duration) => {
        const start = cursor;
        cursor += duration;
        return start;
    });
    const totalDuration = cursor;
    let previousEnd = titleDuration;
    let previousDuration = titleDuration;

    for (const [index, line] of options.lines.entries()) {
        const style = line.style ? textStyleById(line.style) : defaultStyle;
        const start = sectionStarts[index]!;
        const duration = durations[index]!;
        const hasPredecessor = index > 0 || Boolean(options.title);
        const requested = hasPredecessor && options.transitionBeats !== undefined ? grid.secondsOf(options.transitionBeats) : 0;
        const transitionSeconds = Math.min(requested, duration, previousDuration);
        // The first compiled scene always starts at frame zero. Its lyric can
        // still wait for a detected intro/beat offset through `lead`.
        const sceneStart = previousEnd - transitionSeconds;
        const sceneEnd = index + 1 < durations.length ? sectionStarts[index + 1]! : totalDuration;
        const sceneDuration = Math.max(1 / fps, sceneEnd - sceneStart);
        const lead = start - sceneStart;
        lineStarts.push(start);
        film.scene({
            id: `line-${index}`,
            duration: sceneDuration,
            transition: transitionSeconds > 0 ? { kind: 'crossfade', duration: transitionSeconds } : undefined,
            background: paletteBackground(palette),
            camera: cameraOf(camera),
            items: [
                ...(style.glow
                    ? [glow({ at: 0, dur: sceneDuration, x: 0.5, y: 0.5, radius: 0.36, color: colorToken('glow'), intensity: 0.4 })]
                    : []),
                text({
                    at: lead,
                    dur: duration,
                    content: line.text,
                    y: 0.5,
                    size: style.size,
                    bold: style.bold,
                    color: colorToken(style.color),
                    align: style.align ?? 'center',
                    rise: style.rise ?? 0,
                    stagger: style.stagger ?? 1,
                    glow: style.glow ? colorToken('glow') : undefined,
                }),
                ...(grainStrength > 0 ? [grain({ at: 0, dur: sceneDuration, strength: grainStrength, density: 14000 })] : []),
            ],
        });
        previousEnd = sceneEnd;
        previousDuration = sceneDuration;
    }

    const sfx: Array<{ at: number; kind: 'tick' | 'impact'; volume: number }> = options.hits
        ? lineStarts.map((at) => ({ at, kind: 'tick' as const, volume: 0.16 }))
        : [];
    if (options.title && options.hits) {
        sfx.push({ at: 0, kind: 'impact' as const, volume: 0.4 });
    }
    // Title impact is appended after line hits above; keep the serialized
    // cue list in the same order a reviewer hears it.
    sfx.sort((a, b) => a.at - b.at);
    const voice = options.voice;
    const drums = options.drums;
    film.audio({
        bgm: options.bgm === null ? null : { volume: options.bgm ?? 0.12 },
        sfx,
        ...(options.phrases?.length ? { phrases: options.phrases } : {}),
        ...(drums
            ? {
                  patterns: [
                      ...drumSegments(drums, bpm, cursor, grid.barSeconds, 0.7),
                  ],
              }
            : {}),
        ...(voice
            ? {
                  voice: [
                      {
                          at: voice.at ?? lineStarts[0] ?? 0,
                          volume: voice.volume ?? 0.9,
                          song: {
                              tempoBpm: bpm,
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

/** Split a long song into contracted pattern placements of at most 32 bars. */
export function drumSegments(preset: string, bpm: number, duration: number, barSeconds: number, volume: number, phase = 0) {
    const totalBars = Math.ceil((duration - phase) / barSeconds);
    const segments = [];
    for (let first = 0; first < totalBars; first += 32) {
        const bars = Math.min(32, totalBars - first);
        segments.push({ at: phase + first * barSeconds, preset, bpm, bars, volume });
    }
    return segments;
}

function cameraOf(camera: MvCamera) {
    return {
        zoomFrom: camera.zoomFrom,
        zoomTo: camera.zoomTo,
        focusFrom: camera.focusFrom,
        focusTo: camera.focusTo,
        ease: camera.ease,
    };
}

function titleText(title: string, duration: number, style: MvTextStyle) {
    return text({
        at: 0,
        dur: duration,
        content: title,
        y: 0.46,
        size: style.size,
        bold: style.bold,
        color: colorToken(style.color),
        rise: style.rise ?? 0,
        stagger: style.stagger ?? 1,
        glow: style.glow ? colorToken('glow') : undefined,
    });
}

/** One horizontal divider line, used as breathing room between lyric sections. */
export function divider(options: { at: number; dur: number; y?: number; color: string; width?: number }) {
    return shape({
        at: options.at,
        dur: options.dur,
        shape: 'line',
        x: 0.5,
        y: options.y ?? 0.62,
        w: options.width ?? 0.28,
        h: 0.01,
        color: options.color,
        stroke: 2,
    });
}
