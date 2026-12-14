// Resolve exactly the same film-host as the addon. No sibling checkout,
// registry package, or second revision for the TypeScript authoring surface.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const metadata = JSON.parse(execFileSync('cargo', [
    'metadata', '--format-version', '1', '--locked', '--manifest-path', join(root, 'Cargo.toml'),
], { cwd: dirname(root), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
const addon = metadata.packages.find(p => p.name === 'openmv-napi' && metadata.workspace_members.includes(p.id));
const dep = metadata.resolve.nodes.find(n => n.id === addon.id).deps.find(d => d.name === 'film_host');
const host = metadata.packages.find(p => p.id === dep.pkg);
if (!host.source?.startsWith('git+') || !/#[0-9a-f]{40}$/.test(host.source)) {
    throw new Error('Expected a locked film-host Git source');
}
await import(pathToFileURL(join(dirname(host.manifest_path), 'stage.mjs')).href);
