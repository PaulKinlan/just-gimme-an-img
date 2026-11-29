# just-gimme-an-img

Client-side responsive image optimizer built with Vite and WebAssembly Squoosh codecs. It resizes and encodes an image across responsive breakpoints in the browser—without uploading files to a server—and outputs copyable `<picture>` HTML and `@squoosh/cli` commands.

- **Live site:** [https://just-gimme-an-img.vercel.app](https://just-gimme-an-img.vercel.app)

## Features

- **100% client-side encoding:** Images are processed locally via bundled Squoosh WebAssembly codecs (`avif`, `mozjpeg`, `oxipng`, `webp`) in `squoosh/` and `public/squoosh/`.
- **Drag-and-drop or file picker:** Drop an image onto `<file-drop>` or pick one via `#fileSelect` (`.png`, `.jpg`, `.jpeg`, `.webp`, `.avif`, `.gif`, `.svg`, `.bmp`, `.ico`).
- **Automatic responsive sizing:** `ImageOptimizer.optimalSizes` divides the natural dimensions down to widths `> 320px` (stopping once width reaches `<= 320px`).
- **Format pairing strategy:** Automatically selects a modern `<source>` format (`avif`) paired with a compatible `<img>` fallback (`png`, `mozjpeg`, or `webp`).
- **HTML & CLI generation:** Emits a responsive `<picture>` element (highlighted with PrismJS) and equivalent `npx @squoosh/cli` shell commands.
- **Individual & batch export:** Preview or download each variant individually, or use **Save All** with the File System Access API (`window.showDirectoryPicker()`).
- **Offline-ready PWA:** Configured with `vite-plugin-pwa` and Web Vitals telemetry (`web-vitals`).

## Requirements

- Node.js and npm

## Quick Start

```sh
npm install
npm run dev
```

### Scripts

- `npm run dev` — Start the Vite development server
- `npm run build` — Build the production bundle into `dist/`
- `npm run serve` — Preview the production build locally (`vite preview`)
- `npm test` — Run the Node + `jsdom` test suite (`node --test tests/*.test.js`)

## Project Layout & Architecture

```mermaid
flowchart LR
  Input["File Input / file-drop"] --> Controller["lib/controller.js (initApp)"]
  Controller --> AppState["lib/app.js (App & ImageTask)"]
  Controller --> Optimizer["lib/ImageOptimizer.js"]
  Optimizer --> Squoosh["squoosh/index.js + public/squoosh/*.wasm"]
  Controller --> Mime["lib/mime-utils.js"]
  Controller --> Output["<picture> HTML + @squoosh/cli + Blobs"]
```

- `index.html`, `main.js`, `style.css`, `utils.js` — App shell, PrismJS/PWA/Web Vitals setup, and path helpers (`basename`, `extname`)
- `lib/controller.js`, `lib/app.js`, `lib/ImageOptimizer.js`, `lib/mime-utils.js`, `lib/applyTemplate.js` — UI wiring, sizing logic, codec strategy, and DOM template binding
- `squoosh/`, `public/squoosh/` — Bundled Squoosh WebAssembly codecs and worker assets
- `wrangler.jsonc` — Cloudflare Workers Static Assets configuration (serves `./dist`)
- `vercel.json` — Legacy Vercel configuration (optimization runs client-side)
- `tests/app.test.js` — Unit and DOM integration tests using `node:test` and `jsdom`

## Deployment (Cloudflare Workers)

The built `dist/` bundle is served using [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) configured in [`wrangler.jsonc`](wrangler.jsonc):

```sh
# Build the production bundle
npm run build

# Preview locally with Wrangler
npx wrangler dev --compatibility-date 2026-11-11

# Validate deployment bundle without uploading
npx wrangler deploy --dry-run

# Deploy to Cloudflare Workers
npx wrangler deploy
```

## License

Licensed under the [Apache License 2.0](LICENSE).
