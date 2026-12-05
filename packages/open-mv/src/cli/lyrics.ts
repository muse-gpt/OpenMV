import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { SongLineInput } from '../plan.js';

const LINE_TIMESTAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TIMESTAMP = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const METADATA = /^\[(?:ar|al|ti|by|length|re|ve|offset):[^\]]*\]\s*$/i;

/**
 * Reads plain lyrics or LRC.
 *
 * Plain text keeps the historical even distribution across sections. Any LRC
 * timestamp produces an absolute song-clock `at`; a line with several
 * timestamps is repeated once per timestamp. Common metadata tags are ignored.
 * Enhanced-LRC word tags are removed while the words themselves stay visible.
 */
export function parseLyrics(source: string): SongLineInput[] {
    const lines: SongLineInput[] = [];
    let sawTimestamp = false;
    for (const rawLine of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line.length === 0 || line.startsWith('#') || METADATA.test(line)) {
            continue;
        }
        const stamps = [...line.matchAll(LINE_TIMESTAMP)];
        const words = [...line.matchAll(WORD_TIMESTAMP)].map((match) => ({
            at: timestamp(Number(match[1]), Number(match[2]), match[3]),
        }));
        const text = line.replace(LINE_TIMESTAMP, '').replace(WORD_TIMESTAMP, '').trim();
        if (words.length > 0) {
            // The first word tag precedes its word. Recover each word from the
            // text between tags in the original enhanced-LRC line.
            const withoutLineStamps = line.replace(LINE_TIMESTAMP, '');
            const pieces = [...withoutLineStamps.matchAll(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>([^<]*)/g)].map((match) => match[1] ?? '');
            const timedWords = words.map((word, index) => ({ ...word, text: pieces[index] ?? '' }));
            if (timedWords.some((word) => word.text.trim().length === 0)) {
                throw new Error(`invalid enhanced-LRC word timing in "${line}"`);
            }
            if (stamps.length > 1) {
                throw new Error('a line with multiple LRC timestamps cannot also contain word timestamps');
            }
            lines.push({ text, at: stamps.length > 0 ? timestamp(Number(stamps[0]![1]), Number(stamps[0]![2]), stamps[0]![3]) : timedWords[0]!.at, words: timedWords });
            continue;
        }
        if (stamps.length > 0) {
            sawTimestamp = true;
            if (text.length === 0) {
                continue;
            }
            for (const stamp of stamps) {
                const minutes = Number(stamp[1]);
                const seconds = Number(stamp[2]);
                const at = timestamp(minutes, seconds, stamp[3]);
                lines.push({ text, at });
            }
        }
        else if (text.length > 0) {
            lines.push({ text });
        }
    }
    if (sawTimestamp && lines.some((line) => line.at === undefined)) {
        throw new Error('LRC and untimed lyric lines cannot be mixed; add timestamps to every line');
    }
    lines.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    return lines;
}

/** Resolves a lyric file relative to the process working directory. */
export function readLyrics(path: string): SongLineInput[] {
    return parseLyrics(readFileSync(resolve(path), 'utf8'));
}

function timestamp(minutes: number, seconds: number, fractionDigits: string | undefined): number {
    const fraction = fractionDigits ? Number(`0.${fractionDigits}`) : 0;
    if (seconds >= 60 || !Number.isFinite(fraction)) {
        throw new Error(`invalid LRC timestamp "${minutes}:${seconds}${fractionDigits ? `.${fractionDigits}` : ''}"`);
    }
    return minutes * 60 + seconds + fraction;
}
