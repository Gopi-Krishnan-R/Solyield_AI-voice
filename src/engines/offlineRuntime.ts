import { env } from "@huggingface/transformers";

env.localModelPath = "/models/";
env.allowLocalModels = true;
env.allowRemoteModels = false;

const wasm = env.backends.onnx.wasm;

if (wasm) {
  wasm.wasmPaths = {
    wasm: "/onnxruntime/ort-wasm-simd-threaded.asyncify.wasm",
    mjs: "/onnxruntime/ort-wasm-simd-threaded.asyncify.mjs",
  };
}