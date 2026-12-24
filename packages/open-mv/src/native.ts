/**
 * Native binding loader for `@wae/open-mv`.
 *
 * Song analysis and the film surface are implemented only in the neutral
 * native core. A missing, mismatched or wrong-brand binary produces an
 * actionable error instead of silently degrading to a JS implementation.
 *
 * The loader checks the real resolved path, brand, ABI revision and every
 * required entry at runtime. A TS type assertion alone cannot prove the
 * sidecar on disk belongs to this product.
 */
import { createRequire } from 'node:module';
import os from 'node:os';
import type { FilmBinding } from './film/native.js';
import {
    SHARED_ENTRY_NAMES,
    formatDiagnostic,
    inspectBinding,
    type BindingReport,
} from './film/contract.js';

export const compositorVariable = 'OPEN_MV_COMPOSITOR';

const require = createRequire(import.meta.url);

/** Product brand this binding is allowed to load. */
export const EXPECTED_BRAND = 'open-mv';

/** Product-specific entries the OpenMV addon must register. */
const LOCAL_ENTRIES = [
    'version',
    'brand',
    'entries',
    'build',
    'capabilities',
    'analyzeWav',
] as const;

const EXPECTED_ENTRIES: string[] = [...SHARED_ENTRY_NAMES, ...LOCAL_ENTRIES];

export interface NativeSongSection {
    id: string;
    kind: string;
    start: number;
    end: number;
    energy: number;
    bars: number;
}

export interface NativeSongProfile {
    bpm: number;
    beatsPerBar: number;
    durationSeconds: number;
    sampleRate: number;
    beatOffsetSeconds: number;
    sections: NativeSongSection[];
    /** Tempo confidence `0..=1`; absent on profiles from older analyzers. */
    confidence?: number;
    /** Analyzer version that produced the profile. */
    analyzer?: string;
    /** Content digest of the analysed WAV. */
    inputDigest?: string;
}

export interface BuildInfo {
    version: string;
    brand: string;
    sourceRev: string;
    dirty: boolean;
    mediaRev: string;
    mediaSource: string;
    profile: string;
    abiRevision: number;
}

export interface NativeBinding extends FilmBinding {
    version(): string;
    brand(): string;
    entries(): { brand: string; abiRevision: number; entries: string[]; localEntries: string[] };
    build(): BuildInfo;
    analyzeWav(options: { path: string }): NativeSongProfile;
}

const PLATFORM_PACKAGE = '@wae/open-mv-win32-x64';

/**
 * Specifiers to try: optional env override, then the platform package. The
 * platform package is resolved by the module loader, never guessed from the
 * checkout layout, so pnpm/npm hoisting stays free to change.
 */
export function nativeCandidates(): string[] {
    const override = process.env.OPEN_MV_NATIVE;
    const packages = [PLATFORM_PACKAGE];
    return override ? [override, ...packages] : packages;
}

/** Load one candidate and return the raw addon plus its real resolved path. */
function loadCandidate(specifier: string): { binding: unknown; resolvedPath: string } {
    const resolvedPath = require.resolve(specifier);
    const binding = require(specifier);
    return { binding, resolvedPath };
}

function load(): { native: NativeBinding; report: BindingReport } {
    const errors: string[] = [];
    for (const candidate of nativeCandidates()) {
        try {
            const { binding, resolvedPath } = loadCandidate(candidate);
            const { ok, report } = inspectBinding({
                binding,
                resolvedPath,
                specifier: candidate,
                expectedBrand: EXPECTED_BRAND,
                expectedEntries: EXPECTED_ENTRIES,
            });
            if (!ok) {
                throw new Error(formatDiagnostic(report));
            }
            return { native: binding as NativeBinding, report };
        } catch (error) {
            errors.push(`${candidate}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    throw new Error(
        `OpenMV native binding is not available for ${os.platform()}-${os.arch()}.\n` +
            `Set OPEN_MV_NATIVE to a built .node file, or install ${PLATFORM_PACKAGE}.\n` +
            `Tried:\n${errors.map((line) => `  - ${line}`).join('\n')}`,
    );
}

let cached: { native: NativeBinding; report: BindingReport } | undefined;

/** Loads the native binding on first use, so TS-only workflows never require it. */
function lazyLoad(): NativeBinding {
    return new Proxy({} as NativeBinding, {
        get(_target, property) {
            cached ??= load();
            const value = Reflect.get(cached.native, property);
            return typeof value === 'function' ? value.bind(cached.native) : value;
        },
    });
}

/** The loaded native binding; callers must not re-resolve it. */
export const native = lazyLoad();

/**
 * Runtime contract report for the actually loaded sidecar: real path, version,
 * provenance, profile, dirty and ABI. Render reports carry the same identity.
 */
export function inspectNative(): BindingReport {
    cached ??= load();
    return cached.report;
}
