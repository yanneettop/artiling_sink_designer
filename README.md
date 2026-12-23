# Artiling Sink Designer

Internal sales, design and pricing tool for bespoke Artiling porcelain sinks.

## Features

- Guided configuration: dimensions → construction → vanity & extras → material → site & service → pricing controls
- Live estimate using the Artiling Portfolio / Standard pricing framework, with review levels
  (high confidence / review recommended / Artan confirmation required)
- Quote review: itemised breakdown, margin floor, readiness checklist, exclusions, copyable client summary
- Parametric geometry: rims, single front-to-back fall, drains, tap holes, multiple basins, drawers, upstand
- 3D, top, section, front and axonometric views; client presentation sheet
- PNG, SVG and PDF export
- Client sheet: a clean A4 drawing insert with enlarged top, section, front elevation and axonometric views. Only drawing information is included; slab thickness is shown after **Slab specification confirmed** is enabled under **Material**.
- Designs saved in the browser; the working design autosaves and survives a refresh
- Wall-to-wall installation with full-depth left/right upstands. Enable **Wall to wall** in **Vanity & extras** to add the rear and side upstands and fit the realistic/photo room to the sink width. Side returns share the rear height; their fabrication allowance is confirmed manually without changing the upstand rate. Existing designs retain their original open room until enabled.

## Pricing

All rates live in `src/pricing/rates.ts` and the calculation in `src/pricing/engine.ts`.
Source: `Artiling_Sink_Pricing.pdf` and the "Pricing Rules" / "Developer Spec" sheets of
`Artiling_Sink_Pricing_Calculator.xlsx`. Values marked `CONFIRM` are interpretations awaiting sign-off.
Do not change a rate without confirmation from Ioannis / Artan.

## Development

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev
```

```bash
npm test          # pricing, geometry, validation and storage tests
npm run lint
npm run typecheck
npm run build
```

## Data storage

Saved designs and the working draft are stored in the browser's `localStorage`. There is no server,
database or authentication. Clearing site data removes them.

## Windows application

```bash
npm ci
npm run desktop          # build and open the desktop app
npm run desktop:test     # isolated desktop smoke test, including exports and persistence
npm run desktop:pack     # unpacked application in release/win-unpacked
npm run desktop:build    # Windows x64 installer in release/
```

The installer creates desktop and Start menu shortcuts. All fonts, slab textures and application
assets are bundled; normal use needs no web server or internet connection. Exports open a native
Save As dialog. Only one app instance runs at a time.

Desktop designs and drafts use a separate, persistent application profile under
`%APPDATA%/artiling-sink-designer`. Existing browser designs are not automatically imported.
Uninstalling keeps the profile; deleting this folder removes desktop designs.

Distribution builds need a Windows code-signing certificate to identify the publisher. Without
one, the generated installer is unsigned and Windows may show a SmartScreen warning.
Set electron-builder's `CSC_LINK` and `CSC_KEY_PASSWORD` when a certificate is available.
Builds never publish or upload artifacts automatically.

## MCP for Codex and Claude Desktop

Version 1.1 adds seven tools connected to the **live Windows app**:

- `sink_get_current`: current design, revision, geometry checks, price and client summary
- `sink_list_saved`: saved project IDs, references and dimensions
- `sink_evaluate`: preview dimensions, options and pricing without changing the design
- `sink_create`, `sink_update`, `sink_open`, `sink_save`: edit the live working design and save projects

The `sink://design-fields` resource describes editable fields and enum values. Dimensions are mm;
costs and estimates are GBP. The MCP uses the existing pricing engine and cannot change rates.
Prices remain preliminary and preserve the app's review and approval flags.

Keep the Windows app open while using the tools. Open **MCP → Connection details → Copy configuration**
and merge the copied `mcpServers.artiling_sink_designer` entry into Claude Desktop's
`%APPDATA%/Claude/claude_desktop_config.json`. Restart Claude Desktop after changing its configuration.

The same command, arguments and environment work in Codex:

```toml
[mcp_servers.artiling_sink_designer]
command = 'C:\path\to\Artiling Sink Designer.exe'
args = ['C:\path\to\resources\mcp\stdio-cli.cjs', 'C:\path\to\profile\mcp-connection.json']

[mcp_servers.artiling_sink_designer.env]
ELECTRON_RUN_AS_NODE = '1'
```

Use the exact paths from the copied configuration. The connector uses the app's bundled Node
runtime; no separate Node installation or cloud account is required. Reopen Codex after changing
its configuration. If you move or reinstall the app, copy the configuration again.

The desktop app runs an authenticated Streamable HTTP endpoint on `127.0.0.1` with a random port.
The stdio connector discovers the current endpoint from its profile and reconnects on each tool call,
so restarting the app does not require updating the assistant's configuration. Tokens stay in the
Windows application profile and are not included in copied client configuration. Browser-origin
requests are denied. Closing the app stops its endpoint.

All changes require the latest revision from `sink_get_current`; stale changes are rejected.
Creating or opening a design protects unsaved work unless `discardUnsaved` is explicitly supplied.
Updates persist the working draft; `sink_save` adds or updates a saved project. There is no MCP
delete tool. Exporting drawings continues through the app's export controls.

```bash
npm run mcp:test       # isolated HTTP + stdio integration, auth and live UI operations
```
