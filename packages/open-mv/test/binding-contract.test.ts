import test from 'node:test';
import assert from 'node:assert/strict';

import { ABI_REVISION, formatDiagnostic, inspectBinding } from '../dist/film/contract.js';

const EXPECTED_BRAND = 'open-mv';

/** A conforming stub: every required entry is present and reports truth. */
function conformingStub(overrides: Record<string, unknown> = {}) {
    const { build: buildOverride, ...rest } = overrides;
    const build = {
        version: '0.0.1',
        brand: EXPECTED_BRAND,
        sourceRev: '773e4f0',
        dirty: false,
        mediaRev: 'c51ebcd1',
        mediaSource: 'git',
        profile: 'release',
        abiRevision: ABI_REVISION,
        ...(buildOverride as Record<string, unknown>),
    };
    return {
        version: () => build.version,
        brand: () => build.brand,
        entries: () => ({ brand: build.brand, abiRevision: build.abiRevision, entries: [], localEntries: [] }),
        build: () => build,
        capabilities: () => ({
            version: build.version,
            brand: build.brand,
            sourceRev: build.sourceRev,
            dirty: build.dirty,
            mediaRev: build.mediaRev,
            profile: build.profile,
            abiRevision: build.abiRevision,
            codec: { imageDecode: true, videoDecode: true, audioDecode: true, h264Encode: true, aacEncode: true, portableEncode: true },
            gpu: { status: 'available', preferred: 'gpu', adapterName: 'x', backend: 'D3D12' },
            gui: false,
            fonts: 'system',
            features: {},
        }),
        analyzeWav: () => ({ bpm: 120, sections: [] }),
        ...rest,
    };
}

test('a conforming stub passes the contract check', () => {
    const { ok, report } = inspectBinding({
        binding: conformingStub(),
        resolvedPath: 'C:\\node\\open-mv.win32-x64.node',
        specifier: '@wae/open-mv-win32-x64',
        expectedBrand: EXPECTED_BRAND,
        expectedEntries: ['version', 'brand', 'entries', 'build', 'capabilities', 'analyzeWav'],
    });
    assert.equal(ok, true);
    assert.deepEqual(report.problems, []);
    assert.equal(report.identity.brand, EXPECTED_BRAND);
    assert.equal(report.identity.profile, 'release');
});

test('missing capabilities and other entries are listed with version and path', () => {
    const stub = conformingStub();
    delete (stub as Record<string, unknown>).capabilities;
    const { ok, report } = inspectBinding({
        binding: stub,
        resolvedPath: 'C:\\node\\sidecar.node',
        specifier: '@wae/open-mv-win32-x64',
        expectedBrand: EXPECTED_BRAND,
        expectedEntries: ['version', 'brand', 'entries', 'build', 'capabilities'],
    });
    assert.equal(ok, false);
    assert.ok(report.problems.some((p) => p.includes('missing entry `capabilities`')));
    const diagnostic = formatDiagnostic(report);
    assert.match(diagnostic, /resolved: C:\\node\\sidecar\.node/);
}

);

test('a wrong-brand sidecar (the other product) is rejected', () => {
    const stub = conformingStub({ brand: () => 'open-cut' });
    const { ok, report } = inspectBinding({
        binding: stub,
        resolvedPath: 'C:\\node\\cut.node',
        specifier: '@wae/open-mv-win32-x64',
        expectedBrand: EXPECTED_BRAND,
        expectedEntries: ['version', 'brand', 'build'],
    });
    assert.equal(ok, false);
    assert.ok(report.problems.some((p) => p.includes('brand mismatch: loaded `open-cut`')));
});

test('an ABI mismatch is rejected with both revisions', () => {
    const stub = conformingStub({ build: { abiRevision: ABI_REVISION + 1, profile: 'release' } });
    const { ok, report } = inspectBinding({
        binding: stub,
        resolvedPath: 'C:\\node\\stale.node',
        specifier: '@wae/open-mv-win32-x64',
        expectedBrand: EXPECTED_BRAND,
        expectedEntries: ['version', 'brand', 'build'],
    });
    assert.equal(ok, false);
    assert.ok(report.problems.some((p) => p.includes(`ABI revision mismatch: loaded ${ABI_REVISION + 1}, expected ${ABI_REVISION}`)));
});

test('a debug build reports its real profile instead of masquerading as release', () => {
    const stub = conformingStub({ build: { profile: 'debug', dirty: true } });
    const { ok, report } = inspectBinding({
        binding: stub,
        resolvedPath: 'C:\\node\\debug.node',
        specifier: '@wae/open-mv-win32-x64',
        expectedBrand: EXPECTED_BRAND,
        expectedEntries: ['version', 'brand', 'build'],
    });
    assert.equal(ok, true);
    assert.equal(report.identity.profile, 'debug');
    assert.equal(report.identity.dirty, true);
});
