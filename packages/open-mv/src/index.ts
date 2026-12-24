/**
 * `@wae/open-mv` — MV authoring layer: preset catalogue plus beat and lyric
 * builders.
 *
 * The shared film surface and the song analyser use one addon. This package adds
 * MV-domain pieces: palettes, camera moves, lyric styles, beat grids, lyric
 * compilers and authoring skills. Every export is an independent small function
 * or plain data; the CLI is a thin shell over them.
 */
export * from './film/index.js';
export {
    CAMERA_MOVES,
    PALETTES,
    TEXT_STYLES,
    cameraById,
    paletteBackground,
    paletteById,
    paletteColor,
    paletteDesign,
    textStyleById,
} from './presets.js';
export type { MvCamera, MvPalette, MvTextStyle } from './presets.js';

export { beatGrid, divider, lyricMv } from './mv.js';
export type { BeatGrid, LyricLineInput, LyricMvOptions, LyricVoiceInput } from './mv.js';

export { analyzeWav } from './song.js';
export type { SectionKind, SongProfile, SongSection } from './song.js';

export { compileSongMv, offsetLines, planGrid, planSongMv, shiftSongPlan, withShotMedia } from './plan.js';
export type { CompileOptions, ShotMedia, SongLineInput, SongMvOptions, SongMvPlan, SongShot } from './plan.js';

import { native, inspectNative } from './native.js';
import type { BindingReport } from './film/contract.js';
export type { BindingReport };
export { native };

/** Native analyser version reported by the binding. */
export function nativeVersion(): string {
    return native.version();
}

/** Runtime provenance and contract report for the loaded sidecar. */
export function nativeInspection(): BindingReport {
    return inspectNative();
}
