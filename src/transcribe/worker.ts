/// <reference lib="es2022" />
import { transcribe, type TranscribeInput, type TranscribeOptions } from "./pipeline";

/** Web Worker : l'analyse (quelques secondes) ne fige pas l'interface. */
const scope = self as unknown as {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<{ input: TranscribeInput; opts: TranscribeOptions }>) => void) | null;
};

scope.onmessage = (e) => {
  try {
    const result = transcribe(e.data.input, e.data.opts, (stage, p) => scope.postMessage({ type: "progress", stage, p }));
    scope.postMessage({ type: "done", result }, [result.contour.midi.buffer, result.contour.raw.buffer]);
  } catch (err) {
    scope.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
