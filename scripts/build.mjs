import { build, context } from 'esbuild';
const options = { entryPoints: ['src/extension.ts'], bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['vscode'], outfile: 'dist/extension.cjs', sourcemap: true };
if (process.argv.includes('--watch')) { const ctx = await context(options); await ctx.watch(); }
else await build(options);
