/**
 * AFTERIMAGE • eight bars for a record, an eye and a vibrating string.
 * node films/afterimage.ts [output.mp4] [--original | --arrangement | --dry | --mix] [--stems]
 * Original instrumental and animated print. No input assets.
 */
import { pathToFileURL } from 'node:url';
import { Film, grain, path, shape } from '@wae/open-cut';
import type { ItemInput, NoteInput, InstrumentName, SfxInput } from '@wae/open-cut';
import { beatGrid } from '@wae/open-mv';

const grid = beatGrid(120, 24);
const film = new Film({ width: 1600, height: 900, fps: grid.fps });
const ink = '#180c2c', milk = '#fff2d6', acid = '#deff39', pink = '#ff416c', violet = '#7b47ea';
const { PI, sin, cos, exp } = Math;
const tau = 2 * PI;
type Point = [number, number];
const seq = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const xy = ([x, y]: Point): Point => [x / 1600, y / 900];
const fixed = { dur: 20, fadeIn: 0, fadeOut: 0 };
function polygon(color: string, points: Point[]) {
    return path({ ...fixed, points: points.map(xy), fill: color, color, closed: true, stroke: 0 });
}
function line(color: string, width: number, points: Point[]) {
    return path({ ...fixed, points: points.map(xy), stroke: width, color });
}
function disc(x: number, y: number, r: number, color: string, h = r) {
    return shape({ ...fixed, shape: 'circle', color, x: x / 1600, y: y / 900, w: r / 800, h: h / 450 });
}
function ring(x: number, y: number, r: number, color: string, width: number) {
    return shape({ ...fixed, shape: 'ring', color, x: x / 1600, y: y / 900, w: r / 800, h: r / 450, stroke: width });
}
function star(x: number, y: number, r: number, color: string, a = 0) {
    return polygon(color, seq(8, i => [x + cos(a + i * PI / 4) * r * (i % 2 ? 0.21 : 1),
        y + sin(a + i * PI / 4) * r * (i % 2 ? 0.26 : 1.28)]));
}
function flare(x: number, y: number, n: number, angle: number, inner: number, outer: number, color: string) {
    return polygon(color, seq(n * 2, i => {
        const a = angle + PI * i / n, r = i % 2 ? inner : outer * (0.84 + 0.16 * cos(i * 1.7));
        return [x + r * cos(a), y + r * sin(a)];
    }));
}

// Instrument placements and visual attacks are derived from the same score.
const notes: NoteInput[] = [];
const kicks: number[] = [], claps: number[] = [];
function play(beat: number, instrument: InstrumentName, note: number, length: number, velocity: number, pan = 0) {
    const cue = grid.cue(beat, { tail: length });
    notes.push({ at: cue.hit, instrument, note, duration: cue.dur, velocity, pan, seed: cue.hitFrame + note });
    if (instrument === 'kick') kicks.push(beat);
    if (instrument === 'clap') claps.push(beat);
}
const roots = [38, 38, 34, 36, 38, 41, 34, 33];
for (let bar = 0; bar < 8; bar++) {
    const b = bar * 4, root = roots[bar]!;
    const kick = bar === 7 ? [0, 1.5, 2] : bar === 3 ? [0, 0.75, 1.5] : bar % 2 ? [0, 1.5, 2.75, 3.5] : [0, 1.75, 2.5];
    for (const k of kick) {
        play(b + k, 'kick', 36, 0.6, 0.82);
        play(b + k, 'bass', root + (k >= 2.5 ? 12 : 0), k === 0 ? 1.36 : 0.43, 0.49);
    }
    for (const k of bar === 7 || bar === 3 ? [1] : [1, 3]) {
        play(b + k, 'clap', 60, 0.4, 0.46);
        play(b + k, 'snare', 53, 0.32, 0.28);
    }
    if (bar !== 0) for (let j = 0; j < 8; j++) {
        if ((bar === 3 || bar === 7) && j >= 4) break;
        play(b + j / 2, j === 7 ? 'hat-open' : 'hat-closed', 64, 0.2, j % 2 ? 0.28 : 0.13, j % 2 ? 0.35 : -0.35);
    }
    const melody = bar % 2 ? [12, 19, 15, 12, 22] : [24, 19, 15, 19, 12];
    [0.25, 0.75, 1.5, 2.25, 3.5].forEach((k, i) => {
        if ((bar === 3 || bar === 7) && i >= 3) return;
        play(b + k, 'pluck', root + melody[i]! + 12, 0.44, 0.31, i % 2 ? -0.23 : 0.23);
    });
    if (bar >= 4 && bar < 7) for (const k of [0.5, 2, 3.25]) {
        play(b + k, 'keys', root + 19, 0.42, 0.2);
        play(b + k, 'keys', root + 27, 0.42, 0.18);
    }
}
play(16, 'crash', 60, 1.5, 0.32);
play(30, 'bell', 74, 1.9, 0.32);

// Anticipation on the last two frames, sharp attack, long recoil.
const attacks = (beats: number[]) => beats.map(b => grid.cue(b, { lead: 1 / 6, tail: 0.75 }));
const bass = attacks(kicks), snare = attacks(claps);
function pulse(frame: number, cues: typeof bass) {
    const c = cues.findLast(q => q.startFrame <= frame && frame < q.endFrame);
    if (!c) return 0;
    const d = frame - c.hitFrame;
    return d < 0 ? -0.22 * (1 + d / 3) : exp(-d * 0.41);
}

function record(x: number, y: number, r: number, angle: number, label: string) {
    const band = (a: number, width: number, color: string) => {
        const point = (t: number, s: number): Point => [x + r * s * cos(t), y + r * s * sin(t)];
        return polygon(color, [...seq(18, i => point(a + i * width / 17, 0.95)), ...seq(18, i => point(a + (17 - i) * width / 17, 0.47))]);
    };
    return [
        disc(x, y, r, ink), band(angle, 0.48, '#46266f'), band(angle + PI, 0.48, '#46266f'),
        ...seq(10, i => ring(x, y, r * (0.46 + i * 0.054), i % 3 ? '#53397c' : '#8f64bd', 2.4)),
        disc(x, y, r * 0.42, label), ring(x, y, r * 0.36, ink, 3),
        star(x + cos(angle) * r * 0.24, y + sin(angle) * r * 0.24, r * 0.076, ink, angle),
        disc(x, y, r * 0.057, ink), disc(x, y, r * 0.032, milk),
    ];
}

function eye(x: number, y: number, w: number, open: number, glance: number, angle: number, hit: number, color: string) {
    const h = w * 0.49 * open;
    const lid = (side: number, pad: number) => seq<Point>(49, i => {
        const t = i / 24 - 1;
        return [x + t * (w + pad), y + side * (h + pad) * (1 - t * t) - t * w * 0.075];
    });
    const items = [polygon(ink, [...lid(1, 23), ...lid(-1, 23).reverse()])];
    for (let i = -4; i <= 4; i++) {
        const t = i / 5, left = x + w * t, top = y - h * (1 - t * t) - t * w * 0.075;
        items.push(polygon(ink, [[left - w * 0.036, top], [left + t * w * 0.22, top - w * (0.09 + 0.17 * open)], [left + w * 0.036, top]]));
    }
    if (open <= 0.035) return items;
    items.push(polygon(milk, [...lid(1, 0), ...lid(-1, 0).reverse()]));
    const cx = x + glance * w, cy = y - glance * w * 0.075;
    const r = w * 0.4 * Math.min(1, open);
    items.push(disc(cx, cy, r, ink), disc(cx, cy, r * 0.92, color));
    items.push(flare(cx, cy, 29, angle, r * 0.53, r * 0.89, ink));
    items.push(disc(cx, cy, r * (0.48 + 0.11 * hit), ink));
    items.push(star(cx - r * 0.28, cy - r * 0.27, r * 0.21, milk, -0.18), disc(cx + r * 0.22, cy + r * 0.24, r * 0.08, milk));
    return items;
}

// Four exposed plates share one absolute score. The drawings themselves are
// scene-local. Every pose is made of editable native paths and shapes.
function plate(id: string, firstBeat: number, bg: string, art: (b: number, k: number, s: number) => ItemInput[]) {
    const window = grid.cue(firstBeat, { tail: 8 });
    film.scene({
        id, duration: window.dur, background: { kind: 'solid', color: bg },
        items: [
            ...film.cels({ dur: window.dur }, ({ frame, seconds }) => {
                const absolute = window.hitFrame + frame;
                return art(seconds / grid.beatSeconds, pulse(absolute, bass), pulse(absolute, snare));
            }),
            grain({ ...fixed, strength: 0.115, density: 42000 }),
        ],
    });
}
plate('drop-the-needle', 0, acid, (b, k, s) => {
    const change = ease((b - 6.75) / 1.25);
    const x = 800 + 130 * sin(b * 0.82) * (1 - ease((b - 5) / 2));
    const r = 317 + 44 * k + 540 * (1 - ease(b / 2)) - 88 * change;
    const a = b * 1.63;
    const dots = seq(17, i => {
        const t = tau * i / 17 + b * 0.12, rad = r * 1.42 + 41 * s;
        return disc(x + rad * cos(t), 450 + rad * sin(t), (i % 3 ? 7 : 16) * (1 + 0.45 * s), ink);
    });
    return [
        ...dots, flare(x, 450, 16, -b * 0.29, r * 1.06, r * (1.49 + 0.17 * k + change * 6), pink),
        ...(change ? eye(x, 450, 567 * change, change, 0, 0, 0, acid) : []),
        ...record(x, 450, r, a, milk),
        ...[-1, 1].map(side => star(x + side * (r + 151), 450 + side * 113, 78 + 51 * s, ink, b * 0.5)),
    ];
});
plate('blink', 8, pink, (b, k, s) => {
    const close = ease((b - 6.28) / 1.18);
    const w = 567 + 41 * k + 300 * close, h = (1 - close) * (1 - 0.94 * s);
    return [
        ...seq(12, i => {
            const a = i * PI / 6 + b * 0.073;
            return polygon(violet, [[800 + 40 * cos(a), 450 + 40 * sin(a)],
                [800 + 1160 * cos(a), 450 + 1160 * sin(a)], [800 + 1160 * cos(a + 0.18), 450 + 1160 * sin(a + 0.18)]]);
        }),
        ...eye(800, 450, w, h, 0.25 * sin(b * 1.43), b * 0.47, k, acid),
        ...(b < 0.75 ? record(800 + w * 0.25 * sin(b * 1.43), 450, 229 * (1 - ease(b / 0.75)), 8 * 1.63 + b * 3, milk) : []),
        star(181, 215, 87 + k * 40, milk, -0.23), star(1427, 671, 74 + k * 40, acid, -0.23),
        ...(b > 7 ? [
            disc(800, 450, 1080 * ease(b - 7), ink),
            line(acid, 8, [[-20, 512], [1620, 388]]),
        ] : []),
    ];
});
plate('feedback', 16, ink, (b, k, s) => {
    const spread = ease(b / 0.46) * (1 - ease((b - 7.1) / 0.9));
    const amplitude = (178 + k * 169 + s * 83) * spread;
    const wave = (layer: number) => seq<Point>(121, i => {
        const t = i / 120;
        const phase = t * (2.1 + 0.45 * sin(b)) * tau - b * 2.18 + layer * 0.205;
        return [t * 1660 - 30, 450 + amplitude * sin(phase) * (0.63 + 0.37 * cos(PI * t + b))
            + layer * 16 * spread + (0.5 - t) * 124 * (1 - spread)];
    });
    const center = wave(0);
    return [
        ...seq(15, i => line([pink, violet, milk, acid][Math.floor(i / 4)]!, i === 7 ? 22 : 6, wave(i - 7))),
        ...[17, 60, 103].flatMap((index, i) => {
            const [x, y] = center[index]!;
            const size = i === 1 ? ease(b / 0.42) * (1 + 1.45 * ease(b - 7)) : spread;
            if (size < 0.04) return [];
            return [disc(x, y, (103 + k * 33) * size, ink), ring(x, y, (93 + k * 33) * size, milk, 6),
                star(x, y, (62 + k * 19) * size, i === 1 ? pink : acid, i + b * 1.4)];
        }),
    ];
});
plate('afterimage', 24, violet, (b, k, s) => {
    const closing = ease((b - 5.45) / 0.55), final = ease((b - 6) / 1.92);
    const w = 473 + 47 * k + 121 * closing;
    const x = 800 + sin(b * 1.3) * 132 * (1 - closing);
    const items = [
        flare(x, 450, 32, b * 0.24, 406 + k * 31, 1080, ink),
        flare(x, 450, 24, -b * 0.31, 255, 692 + 100 * s, pink),
        ...eye(x, 450, w, (1 - closing) * (1 - 0.9 * s), 0.23 * cos(b * 2) * ease(b), -b, k, acid),
    ];
    if (b < 0.5) {
        const size = 1 - ease(b * 2);
        items.push(disc(x, 450, 252 * size, ink), ring(x, 450, 228 * size, milk, 6), star(x, 450, 152 * size, pink, 12.2 + b));
    }
    if (b >= 6) {
        const r = 1080 * (1 - final) + 2;
        return [disc(800, 450, 1200, ink), disc(800, 450, r, acid), ...record(800, 450, r * 0.64, 1.27 + 5 * final, pink)];
    }
    return items;
});
// Keep the print's original kick and clap marks fixed while auditioning a new take.
function needleDrop() {
    const notes: NoteInput[] = [];
    function hit(track: string, beat: number, instrument: InstrumentName, note: number, length: number,
        velocity: number, pan = 0, tone = 0.42) {
        notes.push({ track, instrument, note, at: grid.secondsOf(beat), duration: grid.secondsOf(length),
            velocity, pan, tone, seed: Math.round(beat * 48) + note });
    }
    // A short question. Its answer arrives late, with a different last interval each time.
    const line: [number, number, number, number][] = [
        [0.5, 69, 0.35, 0.43], [0.875, 72, 0.2, 0.29], [1.75, 74, 0.82, 0.48],
        [3.25, 65, 0.3, 0.33], [3.5, 69, 0.45, 0.34], [4.5, 72, 0.67, 0.43], [5.75, 69, 0.33, 0.31],
    ];
    for (let phrase = 0; phrase < 4; phrase++) {
        const t = phrase * 8;
        for (const [beat, key, len, strength] of line) {
            if (phrase === 3 && beat > 3.5) continue;
            const pitch = phrase === 2 && beat >= 3 ? key + 5 : key;
            hit('lead', t + beat, 'pluck', pitch, len, strength, -0.13, 0.6);
            if (beat === 1.75 || beat === 4.5) hit('chords', t + beat + 0.375, 'keys', pitch, 0.67, 0.14, 0.65);
        }
        if (phrase !== 1) hit('lead', t + 6, 'keys', [65, 62, 72, 62][phrase]!, 1.46, 0.39, 0.12);
    }
    for (let bar = 0; bar < 8; bar++) {
        const b = bar * 4;
        const root = roots[bar]!;
        const short = bar === 3 || bar === 7;
        for (const beat of kicks.filter(k => k >= b && k < b + 4)) {
            hit('drums', beat, 'kick', 36, 0.51, beat === b ? 0.82 : 0.63);
        }
        for (const beat of claps.filter(k => k >= b && k < b + 4)) {
            hit('drums', beat, 'clap', 60, 0.37, 0.36, 0.18);
            hit('drums', beat, 'rim', 54, 0.21, 0.24, -0.26);
        }
        for (const step of (short ? [2, 5] : bar === 0 ? [6, 14] : [2, 5, 6, 10, 14, 15])) {
            hit('drums', b + step / 4, step === 14 ? 'hat-open' : 'hat-closed', 62,
                step === 14 ? 0.36 : 0.16, step % 2 ? 0.09 : 0.2, step % 2 ? -0.58 : 0.47);
        }
        if (bar !== 0) hit('bass', b + 0.25, 'bass', root, short ? 0.42 : 0.81, 0.53, 0, 0.21);
        hit('bass', b + (bar % 2 ? 1.75 : 1.25), 'bass', short ? root : root + 12, short ? 0.23 : 0.39, 0.39);
        if (!short) {
            hit('bass', b + (bar % 2 ? 3 : 2.75), 'bass', root, bar % 2 ? 0.37 : 0.94, 0.51);
            const chord = [[53, 60], [52, 57], [53, 62], [], [53, 64], [57, 64], [53, 60]][bar]!;
            chord.forEach((key, i) => hit('chords', b + 1.25 + i / 8, 'keys', key, 1.35, 0.24, i ? 0.61 : -0.55));
        }
    }
    hit('lead', 28.25, 'marimba', 69, 0.62, 0.47, -0.19);
    hit('lead', 29, 'marimba', 65, 0.66, 0.37, 0.23);
    const sfx: SfxInput[] = [
        { track: 'needle', at: 0, kind: 'tick', pitch: 0.64, duration: 0.14, volume: 0.32, pan: -0.32 },
        { track: 'needle', at: 0.08, kind: 'glitch', duration: 0.12, brightness: 0.2, volume: 0.09, pan: 0.46 },
        { track: 'needle', at: 6.78, kind: 'tick', volume: 0.12, duration: 0.13, pitch: 0.7, pan: 0.36 },
        { track: 'needle', at: 15.42, kind: 'glitch', duration: 0.2, volume: 0.085, brightness: 0.17, pan: -0.35 },
        { track: 'needle', at: 15.63, kind: 'tick', pitch: 0.64, duration: 0.12, volume: 0.27, pan: 0.26 },
    ];
    return { notes, sfx };
}

export const original = { notes, sfx: [
    { at: grid.cue(14).hit, kind: 'riser', duration: grid.secondsOf(2), volume: 0.16 },
    { at: grid.cue(16).hit, kind: 'sub', duration: 0.6, volume: 0.23 },
    { at: grid.cue(30).hit, kind: 'impact', duration: 0.8, volume: 0.24 },
] as SfxInput[] };
export const arrangement = needleDrop();
// Isolate timbre from arrangement. Keep every event, level and visual cue.
export const performance = {
    ...arrangement,
    notes: arrangement.notes.map((n): NoteInput => ({
        ...n,
        instrument: n.instrument === 'kick' ? 'membrane-kick' : n.instrument === 'bass' ? 'glide-bass'
            : n.instrument === 'pluck' ? 'finger-pluck' : n.instrument,
    })),
};
export const mix = {
    ...performance,
    mix: {
        size: 0.19, tail: 0.38,
        tracks: [
            { track: 'bass', gain: 0.87, duck: ['drums', 3.4] as [string, number] },
            { track: 'chords', gain: 1.13, send: 0.31 },
            { track: 'lead', gain: 1.25, send: 0.23 },
            { track: 'needle', send: 0.12 },
        ],
    },
};
// Keep the room, gain and score fixed for the Foley comparison.
export const foley = {
    ...mix,
    sfx: mix.sfx.map((event): SfxInput => {
        if (event.kind === 'tick') return { ...event, kind: 'stylus' };
        return event;
    }),
};
film.audio(foley);
export default film;
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const baseline = process.argv.includes('--original');
    if (baseline) film.audio(original);
    else if (process.argv.includes('--arrangement')) film.audio(arrangement);
    else if (process.argv.includes('--dry')) film.audio(performance);
    else if (process.argv.includes('--mix')) film.audio(mix);
    if (process.argv.includes('--stems')) {
        const base = process.argv[2] ?? 'afterimage.mp4';
        film.renderAudio(base + '.mix.wav');
        film.renderAudio(base + '.dry.wav', { dry: true });
        film.renderAudio(base + '.no-fx.wav', { mute: baseline ? ['sfx'] : ['needle'] });
        for (const track of baseline ? ['notes', 'sfx'] : ['drums', 'bass', 'lead', 'chords', 'needle']) {
            film.renderAudio(base + '.' + track + '.wav', { solo: [track], dry: true });
        }
        film.renderAudio(base + '.excerpt.wav', { startFrame: 96, endFrame: 288, loudnessTargetLufs: -16, limiterCeilingDb: -1.8 });
    } else {
        const result = film.render(process.argv[2] ?? 'afterimage.mp4', { audioCodec: 'aac', loudnessTargetLufs: -16, limiterCeilingDb: -1.8 });
        console.log(result.out, result.frames, result.seconds);
    }
}
