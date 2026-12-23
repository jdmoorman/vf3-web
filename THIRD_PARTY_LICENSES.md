# Third-Party Licenses

The `vf3-web` frontend application source code is licensed under the MIT License (see `LICENSE`).

## VF3 WebAssembly Runtime (`public/wasm/vf3.wasm`, `public/wasm/vf3.mjs`)

- **Source:** https://github.com/jdmoorman/vf3lib (fork of https://github.com/MiviaLab/vf3lib)
- **License:** GNU Lesser General Public License v3.0 (LGPL-3.0)
- **Boundary:** The compiled WebAssembly binary (`vf3.wasm`) and its Emscripten loader (`vf3.mjs`) are loaded dynamically at runtime inside a Web Worker. Users may rebuild and substitute a modified `vf3.wasm` / `vf3.mjs` directly in `public/wasm/`.
