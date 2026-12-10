// OpenCV.js (WASM embedded) loaded once; everything after loadOpenCv() is synchronous.
let ready: any;
let loading: Promise<void> | undefined;

export function loadOpenCv(): Promise<void> {
  loading ??= (async () => {
    // The module object is itself a thenable: never await it or return it from an async function.
    const mod: any = (await import('@techstark/opencv-js')).default;
    await new Promise<void>((resolve) => {
      if (mod.Mat) resolve();
      else mod.onRuntimeInitialized = () => resolve();
    });
    ready = mod;
  })();
  return loading;
}

export function getCv(): any {
  if (!ready) throw new Error('OpenCV is not loaded yet');
  return ready;
}
