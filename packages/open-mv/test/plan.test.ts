import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { Film, analyzeWav, beatGrid, compileSongMv, instance, lyricMv, offsetLines, planGrid, planSongMv, shape, shiftSongPlan, withShotMedia } from '../dist/index.js';

test('an artwork edit refreshes its shots and overlap but reuses the unrelated preview', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mv-preview-scope-'));
    const out = join(dir, 'preview.mp4');
    const previews = join(dir, 'previews');
    const fps = 24;
    const box = { x: 0.5, y: 0.5, w: 1, h: 1, fadeIn: 0, fadeOut: 0 };
    const place = () => instance({ ...box, component: 'art', projectOrigin: 0, dur: 4 / fps });
    const film = (color: string) => new Film({ width: 64, height: 64, fps })
        .component('art', [shape({ ...box, shape: 'rect', color, dur: 11 / fps })])
        .scene({ duration: 4 / fps, items: [place()] })
        .scene({ duration: 4 / fps, transition: { kind: 'crossfade', duration: 1 / fps }, items: [] })
        .scene({ duration: 4 / fps, items: [place()] });
    const ranges = [[0, 3], [3, 4], [4, 7], [7, 11]] as const;
    const render = (source: Film, [start, end]: readonly [number, number]) => {
        const stats = source.previewRange(start, end, out, { cacheDir: dir }) as ReturnType<Film['previewRange']> & {
            cached: boolean; requestProjectHash: string;
        };
        return { stats, bytes: readFileSync(out) };
    };
    try {
        const original = film('#ff0000');
        const revised = film('#0000ff');
        const before = ranges.map(range => render(original, range));
        const after = ranges.map(range => render(revised, range));
        assert.deepEqual(before.map(entry => entry.stats.cached), [false, false, false, false]);
        assert.deepEqual(after.map(entry => entry.stats.cached), [false, false, true, false]);
        for (const i of [0, 1, 3]) assert.notDeepEqual(after[i]!.bytes, before[i]!.bytes);
        const reused = after[2]!;
        assert.deepEqual(reused.bytes, before[2]!.bytes);
        assert.equal(reused.stats.projectHash, before[2]!.stats.projectHash);
        assert.notEqual(reused.stats.projectHash, reused.stats.requestProjectHash);
        assert.equal(reused.stats.requestProjectHash, after[0]!.stats.projectHash);
        assert.throws(() => render(film('invalid-color'), ranges[2]), /color/i);
    } finally {
        if (existsSync(previews)) {
            for (const file of readdirSync(previews)) rmSync(join(previews, file));
            rmdirSync(previews);
        }
        rmSync(out, { force: true });
        rmdirSync(dir);
    }
});

test('the MV package restores room state from a prepared audition index', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mv-seek-'));
    const out = join(dir, 'mix.wav');
    const film = new Film({ width: 320, height: 180, fps: 24 });
    film.scene({ duration: 2, items: [] });
    film.audio({ notes: [{ track: 'score', instrument: 'kick', at: 0.25, duration: 0.2 }],
        mix: { size: 0.5, tail: 1.4, tracks: [{ track: 'score', send: 0.6 }] } });
    try {
        film.renderAudio(out);
        const full = readFileSync(out);
        const session = film.openAudioAudition();
        try {
            const strideFrames = session.sampleRate / 2;
            const report = session.prepareSeekIndex({ strideFrames });
            assert.deepEqual(report, { checkpoints: 3, processedFrames: 3 * strideFrames, maxHistoryFrames: strideFrames - 1 });
            for (const startFrame of [36, 12]) {
                const read = session.read(out, { startFrame, endFrame: startFrame + 6 });
                assert.equal(read.processedStart, startFrame * session.sampleRate / 24);
                assert.deepEqual(readFileSync(out).subarray(44), full.subarray(44 + read.processedStart * 8, 44 + read.processedEnd * 8));
                if (startFrame === 12) assert.ok(read.preview.peaks.some(peak => peak > 0));
            }
        } finally {
            session.close();
        }
    } finally {
        rmSync(out, { force: true });
        rmdirSync(dir);
    }
});

test('a reviewed song renders and solos the backing track through the MV package', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mv-film-'));
    const wav = join(dir, 'phrase.wav');
    try {
        const film = compileSongMv(JSON.parse(JSON.stringify(planSongMv({ song: profile(), lines: ['One', 'Two'] }))));
        assert.ok(film instanceof Film);
        const notes = beatGrid(120, film.fps).phrase(0, [
            { beat: 0, beats: 1, instrument: 'pluck', note: 62, track: 'lead', group: 'score' },
        ]);
        film.audio({ notes });
        assert.deepEqual(film.monitorTracks(), [{ track: 'lead', group: 'score', placements: 1 }]);
        const endFrame = film.fps;
        assert.equal(film.renderAudio(wav, { endFrame, startFrame: 0, mute: ['lead'] }).peakSample, null);
        const mix = film.renderAudio(wav, { endFrame, startFrame: 0, solo: ['score'] });
        assert.equal(mix.samples, mix.sampleRate);
        assert.ok(readFileSync(wav).subarray(44).some(byte => byte !== 0));
    } finally {
        rmSync(wav, { force: true });
        rmdirSync(dir);
    }
});

test('an NTSC plan carries its exact clock and look through to the compiled film', () => {
    const plan = planSongMv({
        song: profile(), lines: ['One', 'Two'], fps: 30, rationalFps: [30000, 1001],
        compositing: 'linear-srgb', light: { elevation: 0.6, intensity: 0.9 },
    });
    assert.deepEqual(plan.rationalFps, [30000, 1001]);
    assert.equal(plan.fps, 30);
    const film = compileSongMv(JSON.parse(JSON.stringify(plan)));
    const project = film.toProject();
    assert.deepEqual(project.rationalFps, [30000, 1001]);
    assert.equal(project.compositing, 'linear-srgb');
    assert.deepEqual(project.light, { elevation: 0.6, intensity: 0.9 });
    assert.throws(() => planSongMv({ song: profile(), fps: 24, rationalFps: [30000, 1001] }), RangeError,
        '24 vs 29.97 must be refused before a film is built');
    assert.throws(() => planSongMv({ song: profile(), rationalFps: [30000, 0] }), RangeError);
});

test('an instrumental phrase compiles onto the bed with its anchor in frames', () => {
    const plan = planSongMv({ song: profile(), lines: ['One'] });
    const film = compileSongMv(JSON.parse(JSON.stringify(plan)), {
        phrases: [{ at: 1, instrument: 'bowed-section', notes: [{ at: 0, duration: 0.4, note: 57 }, { at: 0.4, duration: 0.4, note: 60, articulation: 'bow-change' }] }],
    });
    const phrase = film.toProject().audio?.phrases?.[0];
    assert.ok(phrase, 'the phrase reaches the compiled project');
    assert.ok(phrase.at > 0, 'the placement anchor is compiled from seconds to frames');
    assert.equal(phrase.notes[1].articulation, 'bow-change');
});

test('a nasal coda on a lyric voice syllable reaches the compiled song', () => {    const plan = planSongMv({ song: profile(), lines: ['One'] });
    const film = compileSongMv(JSON.parse(JSON.stringify(plan)), {
        voice: { syllables: [{ vowel: 'a', coda: 'ng', pitch: 220, beats: 1 }] },
    });
    const voice = film.toProject().audio?.voice;
    assert.equal(voice?.[0].song.syllables[0].coda, 'ng');
});

test('a lyric offset shifts every timed line and a retime preserves shot choices', () => {
    const plan = planSongMv({
        song: profile(),
        lines: [{ text: 'One', at: 1, end: 2, words: [{ text: 'One', at: 1 }] }, { text: 'Two', at: 5, end: 6 }],
    });
    const shifted = shiftSongPlan(plan, 0.5);
    const firstLine = shifted.shots.flatMap(s => s.lines).find(l => l.text === 'One');
    assert.equal(firstLine?.at, 1.5);
    assert.equal(firstLine?.words?.[0]?.at, 1.5);
    // Per-shot creative choices survive the retime.
    assert.equal(shifted.shots.length, plan.shots.length);
    assert.deepEqual(shifted.shots.map(s => s.camera), plan.shots.map(s => s.camera));
    assert.throws(() => offsetLines([{ text: 'x', at: 0 }], Number.NaN), /finite/);
});

test('a reused phrase spans a tempo change without moving the picture attack', () => {
    const grid = beatGrid(120, 24);
    const motif = [{ beat: 1, beats: 2, note: 64, instrument: 'keys', offsetMs: 12, attackMs: 25 }] as const;
    const [first] = grid.phrase(0, motif);
    const [answer] = grid.phrase(4, motif, { phase: 0.2, transpose: 5, changes: [{ beat: 6, bpm: 60 }] });
    assert.equal(first?.duration, 1);
    assert.equal(answer?.note, 69);
    assert.equal(answer?.at, 2.7);
    assert.ok(Math.abs(answer!.onset! - 2.687) < 1e-9);
    assert.equal(answer?.duration, 1.5);
    assert.throws(() => grid.phrase(0, motif, { transpose: 70 }), RangeError);
});

test('accent windows preserve song phase and meet at the same frame after hundreds of beats', () => {
    const grid = beatGrid(137, 30);
    const options = { phase: 0.21, lead: 0.25, tail: 0.75 };
    const a = grid.cue(512.5, options);
    const b = grid.cue(513.5, options);
    assert.equal(a.endFrame, b.startFrame);
    assert.equal(a.hitFrame, Math.round((0.21 + 512.5 * 60 / 137) * 30));
    assert.equal(Math.round(a.hit * 30), a.hitFrame);
    assert.equal(grid.cue(0, { lead: 1 }).startFrame, 0);
    assert.throws(() => grid.cue(0, { phase: -1 }), RangeError);
    assert.throws(() => grid.cue(1, { tail: 0.001 }), RangeError);
});

test('a declared rational rate projects beats onto the picture clock', () => {
    // 1200 beats at 120 BPM is 600 s; 30000/1001 lands on 17982, not 18000.
    const grid = beatGrid(120, 30, 0, [30000, 1001]);
    assert.equal(grid.framesOf(1200), 17982);
    assert.equal(grid.cue(1200).hitFrame, 17982);
    const song = {
        bpm: 120, beatsPerBar: 4, durationSeconds: 620, sampleRate: 48000, beatOffsetSeconds: 0,
        sections: [{ id: 'a', kind: 'verse', start: 0, end: 620, energy: 0.5, bars: 310 }],
    } as const;
    const plan = planSongMv({ song, lines: ['One'], fps: 30, rationalFps: [30000, 1001], width: 64, height: 36 });
    assert.equal(planGrid(plan).cue(1200).hitFrame, 17982);
    assert.throws(() => beatGrid(120, 24, 0, [30000, 1001]), /disagrees/);
});

test('the newest core instruments synthesize through the mv bed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mv-instruments-'));
    for (const instrument of ['brass-section', 'reed-pipe', 'fm-bell'] as const) {
        const film = new Film({ width: 64, height: 36, fps: 30 }).scene({ duration: 1, items: [] });
        film.audio({ notes: [{ at: 0, instrument, note: 84 }] });
        const out = join(dir, `${instrument}.wav`);
        film.renderAudio(out);
        assert.equal(readFileSync(out).subarray(0, 4).toString('latin1'), 'RIFF', `${instrument} wrote a WAV`);
    }
});
import { readProfile } from '../dist/cli/sections.js';
import { readMediaMap } from '../dist/cli/media-map.js';
import { parseLyrics } from '../dist/cli/lyrics.js';
import type { SongProfile, SongSection } from '../dist/index.js';

function profile(src?: string): SongProfile {
    return {
        bpm: 120,
        beatsPerBar: 4,
        durationSeconds: 12,
        sampleRate: 44_100,
        beatOffsetSeconds: 0,
        src,
        sections: [
            { id: 'a', kind: 'verse', start: 0, end: 4, energy: 0.5, bars: 8 },
            { id: 'b', kind: 'chorus', start: 4, end: 8, energy: 0.9, bars: 8 },
            { id: 'c', kind: 'outro', start: 8, end: 12, energy: 0.3, bars: 8 },
        ],
    };
}

function plan(song = profile()) {
    return planSongMv({ song, fps: 30, width: 320, height: 180, lines: ['one', 'two', 'three'] });
}

test('syncopated transitions do not become the tempo of the Afterimage score', async () => {
    const { default: film } = await import('../../../films/afterimage.ts');
    const dir = mkdtempSync(join(tmpdir(), 'mv-syncopation-'));
    const wav = join(dir, 'mix.wav');
    try {
        film.renderAudio(wav);
        const song = analyzeWav(wav);
        assert.ok(Math.abs(song.bpm - 120) <= 0.2);
        assert.ok(song.beatOffsetSeconds < 1 / 24);
        assert.equal(song.sections[0]?.start, 0);
        assert.equal(song.sections.at(-1)?.end, 16);
        const review = planSongMv({ song, lines: [{ at: 0, text: 'pickup' }, { at: 15.8, text: 'tail' }] });
        assert.equal(review.shots.at(-1)?.lines.at(-1)?.text, 'tail');
    } finally {
        rmSync(wav, { force: true });
        rmdirSync(dir);
    }
});

test('a reviewed beat offset moves optional guide hits, phrases and drums without shifting lyrics', () => {
    const song = { ...profile('song.wav'), beatOffsetSeconds: 0.173 };
    const reviewed = plan(song);
    const grid = planGrid(reviewed);
    assert.equal(grid.cue(0).hitFrame, 5);
    assert.equal(grid.cue(4).hitFrame, 65);
    assert.equal(grid.secondsOf(4), 2);
    assert.equal(grid.phrase(0, [{ beat: 0, beats: 1, instrument: 'keys' }])[0]?.onset, 0.173);
    const clean = compileSongMv(reviewed).toProject();
    assert.deepEqual(clean.audio?.sfx, []);
    const guide = compileSongMv(reviewed, { hits: true, drums: 'lofi' }).toProject();
    assert.equal(guide.audio?.patterns?.[0]?.at, 5);
    assert.equal(guide.audio?.sfx?.[0]?.onset, 0.173);
    assert.deepEqual(guide.scenes, clean.scenes);
    assert.deepEqual(guide.audio?.clips, clean.audio?.clips);
});

test('repeated transitions do not pull later song sections forward', () => {
    const film = compileSongMv(plan(profile('song.wav')), { transitionSeconds: 1, hits: false, drums: null });
    const project = film.toProject();

    assert.equal(project.durationFrames, 360);
    assert.deepEqual(project.scenes.map((scene) => scene.start), [0, 90, 210]);
    assert.deepEqual(project.scenes.map((scene) => scene.transition?.frames), [undefined, 30, 30]);
    // Each incoming scene starts before its song section; its lyric waits for
    // the actual downbeat instead of appearing during the overlap.
    assert.deepEqual(project.scenes.map((scene) => scene.items?.[0]?.at), [0, 30, 30]);
    assert.deepEqual(project.scenes.map((scene) => scene.items?.[0]?.dur), [120, 120, 120]);
});

test('a gap between song sections is held by the outgoing scene', () => {
    const song = profile();
    song.sections = [
        { id: 'a', kind: 'verse', start: 0, end: 3, energy: 0.5, bars: 6 },
        { id: 'b', kind: 'chorus', start: 5, end: 8, energy: 0.9, bars: 6 },
        { id: 'c', kind: 'outro', start: 8, end: 12, energy: 0.3, bars: 8 },
    ];
    const project = compileSongMv(plan(song), { transitionSeconds: 1, hits: false }).toProject();

    assert.equal(project.scenes[0]?.duration, 150);
    assert.equal(project.scenes[1]?.start, 120);
    assert.equal(project.scenes[1]?.items?.[0]?.at, 30);
    assert.equal(project.scenes[1]?.duration, 120);
    assert.equal(project.durationFrames, 360);
});

test('the original song is imported once and replaces the default synthetic pad', () => {
    const project = compileSongMv(plan(profile('song.wav')), { hits: false }).toProject();

    assert.equal(project.audio?.bgm, null);
    assert.equal(project.audio?.clips?.length, 1);
    assert.equal(project.audio?.clips?.[0]?.src, 'song.wav');
    assert.equal(project.audio?.clips?.[0]?.at, 0);
    assert.equal(project.audio?.clips?.[0]?.volume, 1);
    assert.equal(project.audio?.clips?.[0]?.required, true);
});

test('song source offset, explicit override and volume reach the audio clip', () => {
    const project = compileSongMv(plan(profile('song.wav')), {
        hits: false,
        songSrc: 'override.wav',
        songOffset: 2.5,
        songVolume: 0.65,
    }).toProject();
    const clip = project.audio?.clips?.[0];

    assert.equal(clip?.src, 'override.wav');
    assert.equal(clip?.offsetFrames, 75);
    assert.equal(clip?.volume, 0.65);
});

test('plans without a song source keep the synthetic bed', () => {
    const project = compileSongMv(plan(profile()), { hits: false }).toProject();

    assert.deepEqual(project.audio?.clips, []);
    assert.deepEqual(project.audio?.bgm, { volume: 0.1 });
});

test('invalid song levels and contradictory section ranges are rejected', () => {
    assert.throws(() => compileSongMv(plan(profile('song.wav')), { songVolume: 2 }), /songVolume/);
    assert.throws(() => compileSongMv(plan(profile('song.wav')), { songOffset: -1 }), /songOffset/);

    const overlapping = profile();
    overlapping.sections[1] = { ...(overlapping.sections[1] as SongSection), start: 3 };
    assert.throws(() => compileSongMv(plan(overlapping), {}), /starts before the previous section ends/);
});

test('lyric MV transitions keep line starts, hit sounds and total duration on the beat grid', () => {
    const film = lyricMv({
        lines: [{ text: 'one', beats: 4 }, { text: 'two', beats: 4 }, { text: 'three', beats: 4 }],
        tempoBpm: 120,
        fps: 30,
        width: 320,
        height: 180,
        transitionBeats: 1,
        grain: 0,
        hits: true,
    });
    const project = film.toProject();

    assert.equal(project.durationFrames, 180);
    assert.deepEqual(project.scenes.map((scene) => scene.start), [0, 45, 105]);
    assert.deepEqual(project.scenes.map((scene) => scene.items?.[0]?.at), [0, 15, 15]);
    assert.deepEqual(project.audio?.sfx?.map((sfx) => sfx.at), [0, 60, 120]);
});

test('a lyric title reserves its full duration before the first downbeat', () => {
    const project = lyricMv({
        title: 'title',
        titleBeats: 2,
        lines: [{ text: 'one', beats: 4 }, { text: 'two', beats: 4 }],
        tempoBpm: 120,
        fps: 30,
        width: 320,
        height: 180,
        transitionBeats: 1,
        grain: 0,
        hits: true,
    }).toProject();

    assert.equal(project.durationFrames, 150);
    assert.equal(project.scenes[0]?.id, 'title');
    assert.equal(project.scenes[1]?.start, 15);
    assert.equal(project.scenes[1]?.transition?.frames, 15);
    assert.equal(project.scenes[1]?.items?.[0]?.at, 15);
    assert.deepEqual(project.audio?.sfx?.map((sfx) => sfx.at), [0, 30, 90]);
});

test('shot media compiles to full-frame video behind lyrics with source and audio controls', () => {
    const planned = planSongMv({
        song: profile(),
        fps: 30,
        width: 320,
        height: 180,
        media: { b: { src: 'clip.mp4', srcIn: 3.5, speed: 0.5, fit: 'cover', opacity: 0.8, crop: { x: 0.2, y: 0.1, w: 0.6, h: 0.8 }, audio: { volume: 0.6, fadeIn: 0.5, fadeOut: 1 } } },
        lines: ['one', 'two', 'three'],
    });
    const project = compileSongMv(planned, { hits: false, grain: 0 }).toProject();
    const shot = project.scenes[1];
    const media = shot?.items?.[0];

    assert.equal(media?.kind, 'video');
    assert.equal(media?.src, 'clip.mp4');
    assert.equal(media?.srcIn, 105);
    assert.equal(media?.speed, 0.5);
    assert.deepEqual(media?.crop, { x: 0.2, y: 0.1, w: 0.6, h: 0.8 });
    assert.equal(media?.w, 1);
    assert.equal(media?.h, 1);
    assert.equal(media?.fit, 'cover');
    assert.equal(media?.opacity, 0.8);
    assert.equal(media?.at, 0);
    assert.deepEqual(media?.audio, { volume: 0.6, fadeIn: 15, fadeOut: 30 });
    assert.ok(shot?.items?.some((item) => item.kind === 'text'));
});

test('media maps resolve relative sources and overlay a reviewed plan', () => {
    const dir = mkdtempSync(join(tmpdir(), 'open-mv-media-'));
    const mapPath = join(dir, 'media.json');
    writeFileSync(mapPath, `${JSON.stringify({ b: 'footage/clip.mov', 2: { src: 'still.png', opacity: 0.5 } })}\n`);

    const map = readMediaMap(mapPath);
    assert.equal(map.b?.src, join(dir, 'footage/clip.mov'));
    const planned = plan(profile());
    const overlaid = withShotMedia(planned, map);
    assert.equal(overlaid.shots[1]?.media?.src, map.b?.src);
    assert.equal(overlaid.shots[2]?.media?.src, map['2']?.src);

    const imageProject = compileSongMv(overlaid, { hits: false }).toProject();
    assert.equal(imageProject.scenes[2]?.items?.[0]?.kind, 'image');
    assert.equal(imageProject.scenes[2]?.items?.[0]?.opacity, 0.5);
});

test('invalid media assignments fail before rendering', () => {
    const planned = plan(profile());
    const invalid = withShotMedia(planned, { a: { src: 'clip.mp4', opacity: 2 } });
    assert.throws(() => compileSongMv(invalid, {}), /media opacity/);

    const loud = withShotMedia(planned, { a: { src: 'clip.mp4', audio: { volume: 1.5 } } });
    assert.throws(() => compileSongMv(loud, {}), /media audio volume/);

    const reverse = withShotMedia(planned, { a: { src: 'clip.mp4', speed: -1 } });
    assert.throws(() => compileSongMv(reverse, {}), /media speed/);
});

test('timed lyrics keep their absolute song positions and durations', () => {
    const planned = planSongMv({
        song: profile(),
        fps: 30,
        width: 320,
        height: 180,
        lines: [
            { text: 'early', at: 0.5 },
            { text: 'verse two', at: 2.25, end: 3.0 },
            { text: 'chorus entry', at: 4.5 },
        ],
    });
    assert.deepEqual(planned.shots[0]?.lines.map((line) => line.text), ['early', 'verse two']);
    assert.deepEqual(planned.shots[1]?.lines.map((line) => line.text), ['chorus entry']);
    assert.equal(planned.shots[0]?.lines[0]?.end, 2.25, 'next timestamp ends the previous line');

    const project = compileSongMv(planned, { hits: false, grain: 0 }).toProject();
    const first = project.scenes[0]?.items?.find((item) => item.kind === 'text' && item.content === 'early');
    const second = project.scenes[0]?.items?.find((item) => item.kind === 'text' && item.content === 'verse two');
    const chorus = project.scenes[1]?.items?.find((item) => item.kind === 'text' && item.content === 'chorus entry');
    assert.equal(first?.at, 15);
    assert.equal(first?.dur, Math.round(1.75 * 30));
    assert.equal(second?.at, 68);
    assert.equal(second?.dur, 23);
    assert.equal(chorus?.at, 15, 'section-relative position plus transition lead lands at 4.5s globally');
});

test('a timed lyric remains visible across a section cut until its end', () => {
    const planned = planSongMv({
        song: profile(),
        fps: 30,
        width: 320,
        height: 180,
        lines: [{ text: 'held across the cut', at: 3.5, end: 5.0 }],
    });
    assert.deepEqual(planned.shots.map((shot) => shot.lines.map((line) => line.text)), [['held across the cut'], ['held across the cut'], []]);
    const project = compileSongMv(planned, { hits: false, grain: 0 }).toProject();
    const second = project.scenes[1]?.items?.find((item) => item.kind === 'text');
    assert.equal(second?.at, 0, 'the carried line is already visible at the incoming section start');
    assert.equal(second?.dur, 30, 'only the remaining one second belongs to this shot');
});

test('invalid or mixed timed lyric contracts fail explicitly', () => {
    const song = profile();
    assert.throws(
        () => planSongMv({ song, lines: [{ text: 'timed', at: 1 }, { text: 'plain' }] }),
        /every lyric line/,
    );
    assert.throws(
        () => planSongMv({ song, lines: [{ text: 'late', at: 13 }] }),
        /outside all song sections/,
    );
    assert.throws(
        () => planSongMv({ song, lines: [{ text: 'bad', at: 3, end: 2 }] }),
        /end must be greater/,
    );
});

test('LRC parsing supports metadata, fractions and repeated timestamps', () => {
    const lyrics = parseLyrics(`
[ti:test]
[ar:demo]
[00:01.25]first <00:01.50>words
[00:04]second
[00:08.50][00:12.20]repeat
# comment
`);
    assert.deepEqual(lyrics.map(({ text, at }) => ({ text, at })), [
        { text: 'first words', at: 1.25 },
        { text: 'second', at: 4 },
        { text: 'repeat', at: 8.5 },
        { text: 'repeat', at: 12.2 },
    ]);
    assert.deepEqual(parseLyrics('one\n two '), [{ text: 'one' }, { text: 'two' }]);
    assert.throws(() => parseLyrics('[00:61.00]bad'), /invalid LRC/);
});

test('enhanced LRC word times become karaoke character spans', () => {
    const lyrics = parseLyrics('[00:01.00]<00:01.00>one <00:01.50>two\n');
    assert.equal(lyrics[0]?.text, 'one two');
    assert.deepEqual(lyrics[0]?.words?.map((word) => [word.text, word.at]), [['one ', 1], ['two', 1.5]]);

    const planned = planSongMv({ song: profile(), fps: 30, lines: lyrics });
    const project = compileSongMv(planned, { hits: false, grain: 0 }).toProject();
    const textItem = project.scenes[0]?.items?.find((item) => item.kind === 'text' && item.content === 'one two');
    assert.deepEqual(textItem?.karaoke, {
        color: '$hot',
        segments: [
            { start: 0, end: 4, atFrame: 30 },
            { start: 4, end: 7, atFrame: 45 },
        ],
    });
});

test('karaoke segments stay on the global song clock across carried shots', () => {
    const planned = planSongMv({
        song: profile(),
        fps: 30,
        lines: [{
            text: 'held',
            at: 3.5,
            end: 5,
            words: [{ text: 'held', at: 4.25 }],
        }],
    });
    const project = compileSongMv(planned, { hits: false, grain: 0 }).toProject();
    const second = project.scenes[1]?.items?.find((item) => item.kind === 'text');
    assert.deepEqual(second?.karaoke?.segments, [{ start: 0, end: 4, atFrame: 128 }]);
});

test('a title transition does not delay or truncate the first lyric', () => {
    const project = lyricMv({
        title: 'opening',
        titleBeats: 1,
        lines: [{ text: 'one', beats: 4 }, { text: 'two', beats: 4 }],
        tempoBpm: 120,
        fps: 30,
        width: 320,
        height: 180,
        transitionBeats: 0.5,
        grain: 0,
    }).toProject();

    assert.equal(project.scenes[0]?.duration, 15);
    // Half-beat at 120 BPM is 0.25s = 7.5 frames; frame rounding owns the
    // actual overlap, and the lyric waits for the unrounded section start.
    assert.equal(project.scenes[1]?.start, 7);
    assert.equal(project.scenes[1]?.transition?.frames, 8);
    assert.equal(project.scenes[1]?.items?.[0]?.at, 8);
    assert.equal(project.durationFrames, 135);
});

test('stored analysis profiles preserve the original song path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'open-mv-profile-'));
    const path = join(dir, 'profile.json');
    writeFileSync(path, `${JSON.stringify(profile('absolute-song.wav'))}\n`);

    const loaded = readProfile(path);
    assert.equal(loaded.src, 'absolute-song.wav');
    assert.equal(loaded.sections.length, 3);
});

test('stored profiles keep tempo provenance and reject an out-of-range confidence', () => {
    const dir = mkdtempSync(join(tmpdir(), 'open-mv-provenance-'));
    const path = join(dir, 'profile.json');
    writeFileSync(path, `${JSON.stringify({ ...profile('song.wav'), confidence: 0.72, analyzer: 'media.audio/profile-v2', inputDigest: 'abc' })}\n`);
    const loaded = readProfile(path);
    assert.equal(loaded.confidence, 0.72);
    assert.equal(loaded.analyzer, 'media.audio/profile-v2');
    assert.equal(loaded.inputDigest, 'abc');
    writeFileSync(path, `${JSON.stringify({ ...profile('song.wav'), confidence: 1.5 })}\n`);
    assert.throws(() => readProfile(path), /confidence must be within 0\.\.1/);
});
