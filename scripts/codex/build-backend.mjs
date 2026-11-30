import { build } from 'esbuild';

// The npm package's bin/esbuild may be native on Linux and a JS launcher on
// Windows. Its supported JS API avoids platform-dependent executable handling.
await build({
  entryPoints: ['server/index.ts'], platform: 'node', packages: 'external',
  bundle: true, format: 'esm', outdir: 'dist', logLevel: 'info',
});
