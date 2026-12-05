import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { compileSongMv, lyricMv, planSongMv } from '../dist/index.js';
import { readProfile } from '../dist/cli/sections.js';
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
    assert.equal(project.scenes[1]?.start, 30);
    assert.equal(project.scenes[1]?.items?.[0]?.at, 0);
    assert.deepEqual(project.audio?.sfx?.map((sfx) => sfx.at), [0, 30, 90]);
});

test('stored analysis profiles preserve the original song path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'open-mv-profile-'));
    const path = join(dir, 'profile.json');
    writeFileSync(path, `${JSON.stringify(profile('absolute-song.wav'))}\n`);

    const loaded = readProfile(path);
    assert.equal(loaded.src, 'absolute-song.wav');
    assert.equal(loaded.sections.length, 3);
});
