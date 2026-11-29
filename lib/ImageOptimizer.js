export class ImageOptimizer {
  constructor({ runner = null } = {}) {
    this._file = null;
    this._runner = runner;
  }

  // async, but returns a promise
  load(file) {
    if (!file) {
      return Promise.reject(new Error("No file provided"));
    }

    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        this._file = file;
        let { naturalHeight, naturalWidth } = img;
        const metadata = {
          naturalWidth,
          naturalHeight,
          type: file.type,
          name: file.name,
        };
        this._metadata = metadata;
        resolve(metadata);
      };
      img.onerror = (error) => {
        URL.revokeObjectURL(objectUrl);
        reject(error);
      };
      img.src = objectUrl;
    });
  }

  get optimalSizes() {
    const sizes = [];
    let counter = 1;
    let { naturalWidth, naturalHeight } = this._metadata;
    let scaledWidth = naturalWidth;
    let scaledHeight = naturalHeight;
    do {
      scaledWidth = naturalWidth / counter;
      scaledHeight = naturalHeight / counter;
      sizes.push([Math.ceil(scaledWidth), Math.ceil(scaledHeight)]);
      counter++;
    } while (scaledWidth > 320);
    return sizes;
  }

  async optimize(options) {
    let runFn = this._runner;
    if (!runFn) {
      ({ run: runFn } = await import("../squoosh/index.js"));
    }
    return await runFn({ files: [this._file], ...options });
  }

  get metadata() {
    return this._metadata;
  }

  get file() {
    return this._file;
  }
}
