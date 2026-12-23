import { build } from 'esbuild'
await build({ entryPoints: ['mcp/host.ts', 'mcp/stdio-cli.ts'], bundle: true, platform: 'node', target: 'node22', format: 'cjs', outdir: 'mcp-dist', outExtension: { '.js': '.cjs' } })
