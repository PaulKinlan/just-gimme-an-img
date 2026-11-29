import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

import { basename, extname } from "../utils.js";
import { applyTemplate } from "../lib/applyTemplate.js";
import {
  getCLIOptionsFromMimeType,
  getCodecFromMimeType,
  getConversionStrategyForInput,
  getExtensionFromMimeType,
  getMimeTypeFromStrategy,
} from "../lib/mime-utils.js";
import { App, ImageTask } from "../lib/app.js";
import { ImageOptimizer } from "../lib/ImageOptimizer.js";
import { extractFileFromEvent, initApp, isImageFile } from "../lib/controller.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const indexHtml = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
const styleCss = fs.readFileSync(path.join(repoRoot, "style.css"), "utf8");

function setupDomEnv() {
  const dom = new JSDOM(indexHtml, {
    url: "http://localhost:3000/",
  });

  const globals = [
    "window",
    "document",
    "HTMLElement",
    "Element",
    "Node",
    "NodeFilter",
    "Event",
  ];
  const prev = {};
  for (const key of globals) {
    prev[key] = globalThis[key];
    globalThis[key] = dom.window[key];
  }

  // Track created/revoked blob URLs cleanly in Node
  const origCreate = globalThis.URL.createObjectURL;
  const origRevoke = globalThis.URL.revokeObjectURL;
  const createdUrls = [];
  const revokedUrls = [];
  let urlSeq = 0;

  globalThis.URL.createObjectURL = () => {
    const u = `blob:http://localhost:3000/mock-${++urlSeq}`;
    createdUrls.push(u);
    return u;
  };
  globalThis.URL.revokeObjectURL = (u) => {
    revokedUrls.push(u);
  };

  return {
    dom,
    createdUrls,
    revokedUrls,
    cleanup() {
      globalThis.URL.createObjectURL = origCreate;
      globalThis.URL.revokeObjectURL = origRevoke;
      for (const key of globals) {
        if (prev[key] === undefined) {
          delete globalThis[key];
        } else {
          globalThis[key] = prev[key];
        }
      }
      dom.window.close();
    },
  };
}

describe("style.css & index.html regression checks (issue #5)", () => {
  it("keeps #fileSelect visible and interactive across browsers without ::before/visibility:collapse", () => {
    const fileSelectBlock = styleCss.match(/#fileSelect\s*\{[^}]*\}/);
    assert.ok(fileSelectBlock, "#fileSelect rule should exist in style.css");
    assert.equal(
      /visibility\s*:\s*collapse/i.test(fileSelectBlock[0]),
      false,
      "#fileSelect must not use visibility: collapse"
    );
    assert.equal(
      /pointer-events\s*:\s*none/i.test(fileSelectBlock[0]),
      false,
      "#fileSelect must not disable pointer-events"
    );
    assert.equal(
      /#fileSelect::before\b/.test(styleCss),
      false,
      "#fileSelect::before hack does not work on replaced <input> in Firefox"
    );
    assert.ok(indexHtml.includes('id="fileSelect"'));
    assert.ok(indexHtml.includes('id="goButton" disabled'));
  });
});

describe("utils & mime-utils", () => {
  it("extracts extensions and basenames cleanly", () => {
    assert.equal(extname("photo.png"), ".png");
    assert.equal(extname("dir/my.pic.jpeg"), ".jpeg");
    assert.equal(basename("photo.png", ".png"), "photo");
    assert.equal(basename("dir/my.pic.jpeg", ".jpeg"), "my.pic");
  });

  it("maps known MIME types and falls back cleanly for empty or other image/* types", () => {
    assert.deepEqual(getConversionStrategyForInput("image/png"), ["avif", "png"]);
    assert.deepEqual(getConversionStrategyForInput("image/jpeg"), ["avif", "mozjpeg"]);
    assert.deepEqual(getConversionStrategyForInput("image/webp"), ["avif", "webp"]);
    assert.deepEqual(getConversionStrategyForInput("", "photo.jpg"), ["avif", "mozjpeg"]);
    assert.deepEqual(getConversionStrategyForInput("image/gif", "anim.gif"), ["avif", "png"]);
    assert.throws(() => getConversionStrategyForInput("text/plain", "notes.txt"));
  });

  it("returns fresh CLI option objects per call", () => {
    const opts1 = getCLIOptionsFromMimeType("image/png");
    opts1.resize = { width: 100, height: 100 };
    const opts2 = getCLIOptionsFromMimeType("image/png");
    assert.equal(opts2.resize, undefined);
    assert.equal(getExtensionFromMimeType("image/avif"), "avif");
    assert.equal(getCodecFromMimeType("image/jpeg"), "mozjpeg");
    assert.equal(getMimeTypeFromStrategy("mozjpeg"), "image/jpeg");
  });
});

describe("applyTemplate & ImageOptimizer", () => {
  let env;

  beforeEach(() => {
    env = setupDomEnv();
  });

  afterEach(() => {
    env.cleanup();
  });

  it("binds template attributes and respects pipe fallbacks", () => {
    const tpl = env.dom.window.document.createElement("template");
    tpl.innerHTML = `<li data-bind_id="name" data-bind_title="empty|fallback"></li>`;
    const frag = applyTemplate(tpl, { name: "item-1", empty: "", fallback: "ok" });
    const li = frag.querySelector("li");
    assert.equal(li.id, "item-1");
    assert.equal(li.title, "ok");
  });

  it("ImageOptimizer.load revokes temporary object URLs and computes optimalSizes", async () => {
    const origImage = globalThis.Image;
    globalThis.Image = class MockImage {
      set src(value) {
        this._src = value;
        queueMicrotask(() => {
          this.naturalWidth = 1000;
          this.naturalHeight = 500;
          this.onload?.();
        });
      }
    };

    try {
      const optimizer = new ImageOptimizer();
      const file = new File([new Uint8Array([1, 2, 3])], "hero.png", {
        type: "image/png",
      });
      const metadata = await optimizer.load(file);
      assert.equal(metadata.naturalWidth, 1000);
      assert.equal(metadata.naturalHeight, 500);
      assert.equal(env.revokedUrls.length, 1);
      assert.deepEqual(optimizer.optimalSizes, [
        [1000, 500],
        [500, 250],
        [334, 167],
        [250, 125],
      ]);
    } finally {
      globalThis.Image = origImage;
    }
  });
});

describe("controller UI flow (issue #5 & Save All)", () => {
  let env;
  let origImage;

  beforeEach(() => {
    env = setupDomEnv();
    origImage = globalThis.Image;
  });

  afterEach(() => {
    globalThis.Image = origImage;
    env.cleanup();
  });

  it("enables Optimize Images button when a file is chosen via #fileSelect", async () => {
    globalThis.Image = class MockImage {
      set src(val) {
        this._src = val;
        queueMicrotask(() => {
          this.naturalWidth = 640;
          this.naturalHeight = 480;
          this.onload?.();
        });
      }
    };

    const app = new App();
    const controller = initApp({
      app,
      doc: env.dom.window.document,
      win: env.dom.window,
    });

    const goButton = env.dom.window.document.getElementById("goButton");
    const fileSelect = env.dom.window.document.getElementById("fileSelect");
    const fileNameInput = env.dom.window.document.getElementById("fileName");
    const selectedFileName = env.dom.window.document.getElementById("selectedFileName");
    const code = env.dom.window.document.getElementById("code");
    const cli = env.dom.window.document.getElementById("cli");

    assert.equal(goButton.disabled, true);

    const file = new File([new Uint8Array([1, 2, 3, 4])], "banner.png", {
      type: "image/png",
    });
    await controller.onFile({ target: { files: [file] } });

    assert.equal(goButton.disabled, false);
    assert.equal(fileNameInput.value, "banner.png");
    assert.equal(selectedFileName.textContent, "banner.png");
    assert.ok(code.textContent.includes("banner-640.avif"));
    assert.ok(cli.textContent.includes("banner.png"));
    assert.ok(fileSelect);
  });

  it("enables Optimize Images button on filedrop (both e.files and e.file) and fallback drop with empty MIME", async () => {
    globalThis.Image = class MockImage {
      set src(val) {
        this._src = val;
        queueMicrotask(() => {
          this.naturalWidth = 300;
          this.naturalHeight = 200;
          this.onload?.();
        });
      }
    };

    const app = new App();
    const controller = initApp({
      app,
      doc: env.dom.window.document,
      win: env.dom.window,
    });

    const goButton = env.dom.window.document.getElementById("goButton");
    const imageDrop = env.dom.window.document.getElementById("imageDrop");

    // 1. Standard filedrop event with empty MIME type but .webp extension
    const webpFile = new File([new Uint8Array([1, 2])], "dropped.webp", { type: "" });
    assert.equal(isImageFile(webpFile), true);
    assert.equal(extractFileFromEvent({ file: webpFile }), webpFile);

    const dropEvent = new env.dom.window.Event("drop", { bubbles: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { files: [webpFile] },
    });
    imageDrop.dispatchEvent(dropEvent);

    // Wait for async Image.onload microtask
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(goButton.disabled, false);

    // 2. Canceling file selection is a safe no-op
    await controller.onFile({ target: { files: [] } });
    assert.equal(goButton.disabled, false);
  });

  it("keeps Optimize Images disabled if image fails to load", async () => {
    globalThis.Image = class FailingImage {
      set src(val) {
        this._src = val;
        queueMicrotask(() => {
          this.onerror?.(new Error("decode error"));
        });
      }
    };

    const app = new App();
    const controller = initApp({
      app,
      doc: env.dom.window.document,
      win: env.dom.window,
    });
    const goButton = env.dom.window.document.getElementById("goButton");
    const badFile = new File([new Uint8Array([0])], "corrupt.png", {
      type: "image/png",
    });

    await controller.onFile({ target: { files: [badFile] } });
    assert.equal(goButton.disabled, true);
    assert.ok(
      env.dom.window.document
        .getElementById("image-output")
        .textContent.includes("Failed to load")
    );
  });

  it("runs optimization and saves compressed images via onSaveAll without allImages ReferenceError", async () => {
    globalThis.Image = class MockImage {
      set src(val) {
        this._src = val;
        queueMicrotask(() => {
          this.naturalWidth = 300;
          this.naturalHeight = 200;
          this.onload?.();
        });
      }
    };

    const written = [];
    env.dom.window.File = File;
    env.dom.window.showDirectoryPicker = async () => ({
      async getFileHandle(name) {
        return {
          async createWritable() {
            return new WritableStream({
              write(chunk) {
                written.push({ name, bytes: chunk.byteLength });
              },
            });
          },
        };
      },
    });

    const app = new App();
    app.optimizer._runner = async () => {
      const m = new Map();
      m.set("pic.png", {
        outputs: [
          {
            outputSize: 4,
            out: new Uint8Array([10, 20, 30, 40]),
          },
        ],
      });
      return m;
    };

    const controller = initApp({
      app,
      doc: env.dom.window.document,
      win: env.dom.window,
    });

    const file = new File([new Uint8Array([1, 2, 3, 4])], "pic.png", {
      type: "image/png",
    });
    await controller.onFile({ target: { files: [file] } });
    await controller.onGoClicked();

    const goButton = env.dom.window.document.getElementById("goButton");
    assert.equal(goButton.disabled, false);
    assert.equal(app.state.images.length, 1);
    assert.ok(app.state.images[0] instanceof ImageTask);
    assert.ok(app.state.images[0].compressedImage);

    await controller.onSaveAll();
    assert.equal(written.length, 1);
    assert.equal(written[0].bytes, 4);
  });
});
