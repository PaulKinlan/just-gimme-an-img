import { basename, extname } from "../utils.js";
import { applyTemplate } from "./applyTemplate.js";
import {
  getConversionStrategyForInput,
  getMimeTypeFromStrategy,
  getExtensionFromMimeType,
  getCodecFromMimeType,
  getCLIOptionsFromMimeType,
} from "./mime-utils.js";
import { App, ImageTask } from "./app.js";

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".avif",
  ".gif",
  ".svg",
  ".bmp",
  ".ico",
]);

/**
 * Determine whether a File-like object represents an image by MIME type or extension.
 */
export function isImageFile(file) {
  if (!file) {
    return false;
  }
  if (typeof file.type === "string" && file.type.toLowerCase().startsWith("image/")) {
    return true;
  }
  if (typeof file.name === "string") {
    return IMAGE_EXTENSIONS.has(extname(file.name).toLowerCase());
  }
  return false;
}

/**
 * Extract the first File from either an `<input>` change event or a `filedrop`/drop event.
 */
export function extractFileFromEvent(event) {
  if (!event) {
    return undefined;
  }
  const files =
    event.target?.files ??
    event.files ??
    (event.file ? [event.file] : undefined) ??
    event.dataTransfer?.files;
  return files?.[0];
}

/**
 * Wire UI event handlers and rendering for the image optimizer application.
 */
export function initApp({
  app = new App(),
  doc = document,
  win = typeof window !== "undefined" ? window : globalThis,
  Prism = null,
} = {}) {
  const fileSelect = doc.getElementById("fileSelect");
  const imageDrop = doc.getElementById("imageDrop");
  const goButton = doc.getElementById("goButton");
  const saveAllButton = doc.getElementById("saveAllButton");
  const fileNameInput = doc.getElementById("fileName");
  const filePathInput = doc.getElementById("filePath");
  const selectedFileName = doc.getElementById("selectedFileName");
  const code = doc.getElementById("code");
  const cli = doc.getElementById("cli");
  const rootOutputElement = doc.getElementById("image-output");
  const previewListItemTemplate = doc.getElementById("previewListItemTemplate");
  const codecOutputTemplate = doc.getElementById("codecOutputTemplate");

  let originalPreviewUrl = null;
  let originalPreviewFile = null;
  let loadSequence = 0;

  const revokeOriginalPreviewUrl = () => {
    if (originalPreviewUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(originalPreviewUrl);
    }
    originalPreviewUrl = null;
    originalPreviewFile = null;
  };

  const syncFileInput = (file) => {
    if (!fileSelect || typeof win.DataTransfer !== "function") {
      return;
    }
    try {
      const dt = new win.DataTransfer();
      dt.items.add(file);
      fileSelect.files = dt.files;
    } catch {
      // Ignore browsers that disallow assigning FileList on file inputs
    }
  };

  const updateHTML = (sourceElementMimeType, imgElementMimeType) => {
    const sizes = app.optimizer.optimalSizes;
    const { naturalHeight, naturalWidth } = app.optimizer.metadata;
    const name = app.state.fileName;
    const extension = extname(name);
    const nameNoExtension = basename(name, extension);

    const sourceExtension = getExtensionFromMimeType(sourceElementMimeType);
    const imgExtension = getExtensionFromMimeType(imgElementMimeType);

    const sources = `<source 
    type="${sourceElementMimeType}"
    sizes="100vw"
    srcset="${sizes
      .map(
        ([width]) =>
          `${encodeURIComponent(nameNoExtension)}-${width}.${sourceExtension} ${width}w`
      )
      .join(", \n\t\t")}">`;

    code.textContent = `<picture>
  ${sources}
  <img 
    alt="The author should add a description of what appears in the image."
    src="${encodeURIComponent(nameNoExtension)}.${imgExtension}" 
    srcset="${sizes
      .map(
        ([width]) =>
          `${encodeURIComponent(nameNoExtension)}-${width}.${imgExtension} ${width}w`
      )
      .join(", \n\t\t")}"
    sizes="100vw"
    loading="lazy"
    decoding="async"
    height="${naturalHeight}"
    width="${naturalWidth}"
    style="content-visibility: auto; max-width: 100%; height: auto;">
</picture>`;
  };

  const updateCLI = (targetBaseCodec, targetSourceCodec) => {
    const sizes = app.optimizer.optimalSizes;
    const name = app.optimizer.metadata.name;

    const cliCommands = sizes.map(
      ([width, height]) =>
        `npx @squoosh/cli --resize "{width: ${width}, height: ${height}}" --${targetSourceCodec} auto -s -${width} ${name
          .split(" ")
          .join("\\ ")}`
    );

    cliCommands.push(
      ...sizes.map(
        ([width, height]) =>
          `npx @squoosh/cli --resize "{width: ${width}, height: ${height}}" --${targetBaseCodec} auto -s -${width} ${name
            .split(" ")
            .join("\\ ")}`
      )
    );
    cli.textContent = cliCommands.join(" && \\ \n  ");
  };

  const renderOriginal = (rootElement) => {
    const { file, metadata } = app.optimizer;
    const { name } = file;

    if (originalPreviewFile !== file) {
      revokeOriginalPreviewUrl();
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        originalPreviewUrl = URL.createObjectURL(file);
        originalPreviewFile = file;
      }
    }

    rootElement.appendChild(
      applyTemplate(codecOutputTemplate, {
        codec: "original",
        id: "original-output",
      })
    );

    const outputElement = doc.getElementById("original-output");

    outputElement.appendChild(
      applyTemplate(previewListItemTemplate, {
        name: `${name}`,
        url: originalPreviewUrl || "",
        width: metadata.naturalWidth,
        height: metadata.naturalHeight,
        status: "original",
        size: `${(file.size / 1024).toFixed(2)} KB`,
      })
    );
  };

  const updateWorklistUI = (rootElement, mimeType) => {
    const { fileName, images } = app.state;
    const extension = getExtensionFromMimeType(mimeType);
    const codec = getCodecFromMimeType(mimeType);

    rootElement.appendChild(
      applyTemplate(codecOutputTemplate, {
        codec,
        id: `${codec}-output`,
      })
    );

    const outputElement = doc.getElementById(`${codec}-output`);

    for (const image of images) {
      const { width, height, url, size } = image;
      outputElement.appendChild(
        applyTemplate(previewListItemTemplate, {
          name: `${basename(fileName, extname(fileName))}-${width}.${extension}`,
          width,
          height,
          url,
          status: url ? "done" : "not-started",
          size: size == 0 ? "Unknown Size" : `${(size / 1024).toFixed(2)} KB`,
        })
      );
    }
  };

  const render = () => {
    const { state, optimizer } = app;
    if (!optimizer.metadata || !optimizer.file) {
      return;
    }

    const { type } = optimizer.metadata;
    const [sourceElementStrategy, imgElementStrategy] =
      getConversionStrategyForInput(type, state.fileName || optimizer.metadata.name);

    const sourceElementMimeType = getMimeTypeFromStrategy(sourceElementStrategy);
    const imgElementMimeType = getMimeTypeFromStrategy(imgElementStrategy);

    updateCLI(sourceElementStrategy, imgElementStrategy);
    updateHTML(sourceElementMimeType, imgElementMimeType);

    if (Prism && typeof Prism.highlightAll === "function") {
      Prism.highlightAll();
    }

    rootOutputElement.innerHTML = "";

    renderOriginal(rootOutputElement);
    updateWorklistUI(rootOutputElement, sourceElementMimeType);
    updateWorklistUI(rootOutputElement, imgElementMimeType);
  };

  const compressAndOutputImages = async (mimeType) => {
    const {
      optimizer,
      state: { images, fileName },
    } = app;
    const extension = getExtensionFromMimeType(mimeType);

    for (const image of images) {
      const cliOptions = getCLIOptionsFromMimeType(mimeType);
      cliOptions.resize = { width: image.width, height: image.height };

      const elementToUpdate = doc.getElementById(
        `${basename(fileName, extname(fileName))}-${image.width}.${extension}`
      );
      elementToUpdate?.classList.add("working");

      const results = await optimizer.optimize(cliOptions);

      for (const file of results.values()) {
        const outputFile = file.outputs[0];
        const newName = `${basename(fileName, extname(fileName))}-${image.width}.${extension}`;
        const output = new win.File([outputFile.out.buffer], newName, {
          type: mimeType,
        });

        image.compressedImage = output;
        image.size = outputFile.outputSize;

        render();
      }
    }
  };

  const onSaveAll = async () => {
    const readyImages = app.state.images.filter((image) => image.compressedImage);
    if (readyImages.length === 0) {
      win.alert("Please encode some images");
      return;
    }

    if ("showDirectoryPicker" in win === false) {
      win.alert(
        "This feature only works in a browser that supports the File System API."
      );
      return;
    }

    try {
      const directoryHandle = await win.showDirectoryPicker();
      if (directoryHandle !== undefined) {
        for (const image of readyImages) {
          const fileHandle = await directoryHandle.getFileHandle(
            image.compressedImage.name,
            { create: true }
          );
          const writable = await fileHandle.createWritable();
          await image.compressedImage.stream().pipeTo(writable);
        }
      }
    } catch (err) {
      console.log(err);
    }
  };

  const onFile = async (e) => {
    const file = extractFileFromEvent(e);
    if (!file || !isImageFile(file)) {
      return;
    }

    const seq = ++loadSequence;
    const { state, optimizer } = app;

    state.fileName = file.name;
    state.images.length = 0;
    state.running = false;
    goButton.disabled = true;

    if (fileNameInput) {
      fileNameInput.value = file.name;
    }
    if (selectedFileName) {
      selectedFileName.textContent = file.name;
    }
    if (e.target !== fileSelect) {
      syncFileInput(file);
    }

    try {
      await optimizer.load(file);
      if (seq !== loadSequence) {
        return;
      }

      state.images.length = 0;
      for (const [width, height] of optimizer.optimalSizes) {
        state.images.push(new ImageTask(width, height));
      }

      goButton.disabled = false;
      render();
    } catch (err) {
      if (seq !== loadSequence) {
        return;
      }
      goButton.disabled = true;
      rootOutputElement.textContent = "Failed to load selected image.";
      console.error("Failed to load image:", err);
    }
  };

  const onGoClicked = async () => {
    const {
      optimizer,
      optimizer: { file },
      state,
    } = app;

    if (!file || state.running) {
      return;
    }

    state.running = true;
    goButton.disabled = true;

    try {
      const [sourceElementStrategy, imgElementStrategy] =
        getConversionStrategyForInput(file.type, state.fileName || file.name);

      const sourceElementMimeType = getMimeTypeFromStrategy(sourceElementStrategy);
      const imgElementMimeType = getMimeTypeFromStrategy(imgElementStrategy);

      await compressAndOutputImages(sourceElementMimeType);
      await compressAndOutputImages(imgElementMimeType);
    } finally {
      state.running = false;
      goButton.disabled = false;
    }
  };

  const onFileNameChanged = (e) => {
    app.state.fileName = e.target.value;
    render();
  };

  const onBasePathChanged = (e) => {
    app.state.basePath = e.target.value;
    render();
  };

  let handledByFileDrop = false;
  fileSelect?.addEventListener("change", onFile);
  imageDrop?.addEventListener("filedrop", (e) => {
    handledByFileDrop = true;
    queueMicrotask(() => {
      handledByFileDrop = false;
    });
    onFile(e);
  });
  imageDrop?.addEventListener("dragover", (e) => {
    e.preventDefault();
  });
  imageDrop?.addEventListener("drop", (e) => {
    e.preventDefault();
    if (handledByFileDrop) {
      handledByFileDrop = false;
      return;
    }
    const file = extractFileFromEvent(e);
    if (file && isImageFile(file)) {
      onFile({ files: [file] });
    }
  });

  goButton?.addEventListener("click", onGoClicked);
  saveAllButton?.addEventListener("click", onSaveAll);
  fileNameInput?.addEventListener("change", onFileNameChanged);
  filePathInput?.addEventListener("change", onBasePathChanged);

  return {
    app,
    onFile,
    onGoClicked,
    onSaveAll,
    render,
  };
}
