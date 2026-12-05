import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import type { ShotMedia } from '../plan.js';

/**
 * Reads reviewable footage assignments keyed by section id or shot index.
 *
 * Relative source paths resolve from the mapping file, not from the process
 * working directory, so a plan folder can be moved with its media. Entries can
 * be a path string or a full {@link ShotMedia} object.
 */
export function readMediaMap(path: string): Record<string, ShotMedia> {
    const absolute = resolve(path);
    const raw: unknown = JSON.parse(readFileSync(absolute, 'utf8'));
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        throw new Error(`media map ${path} must be a JSON object keyed by section id or shot index`);
    }
    const base = dirname(absolute);
    const output: Record<string, ShotMedia> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof value === 'string') {
            output[key] = { src: resolve(base, value) };
            continue;
        }
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
            throw new Error(`media map ${path}[${key}] must be a source path or an object`);
        }
        const entry = value as Record<string, unknown>;
        if (typeof entry.src !== 'string' || entry.src.length === 0) {
            throw new Error(`media map ${path}[${key}].src must be a non-empty string`);
        }
        output[key] = { ...(entry as unknown as ShotMedia), src: resolve(base, entry.src) };
    }
    return output;
}
