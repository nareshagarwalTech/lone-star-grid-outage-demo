// Puts the program that runs the neural model in the browser (onnxruntime-web, WebAssembly) where the site can serve it.
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/ort", { recursive: true });
for (const file of ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) copyFileSync(`node_modules/onnxruntime-web/dist/${file}`, `public/ort/${file}`);
