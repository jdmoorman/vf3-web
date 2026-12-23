# VF3 Explorer (`vf3-web`)

Interactive browser-based subgraph isomorphism and monomorphism visualizer powered by **VF3 WebAssembly** ([`jdmoorman/vf3lib`](https://github.com/jdmoorman/vf3lib)), **Sigma.js v4** (WebGL 2), and **Graphology**.

## Features
- **Client-side VF3 WASM solver in a Web Worker:** Runs exact subgraph isomorphism (`Induced`) and monomorphism, optional symmetry breaking (`Unique` embeddings via $|\text{Aut}(G_1)|$), edge-label matching, self-loops, and undirected mode entirely in the browser.
- **Linked Pattern & Target visualization:** Native Sigma.js v4 curved bidirectional edges, self-loops, directed arrows, SDF node shapes (encoding label classes), and color-coded vertex correspondence (`P_i → T_j`).
- **Interactive inspection:** Step through matches (`←` / `→` keys), view the union of all participating signal nodes (`All Signal`), click matched target nodes to jump to their embedding, hover across panes, focus the camera (`F`), or drag nodes directly.

## Development

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
npm run preview
```

## License
The frontend application code in this repository is licensed under the **MIT License** (see [`LICENSE`](LICENSE)). The dynamically loaded VF3 WebAssembly runtime (`public/wasm/vf3.wasm`, `public/wasm/vf3.mjs`) is derived from `jdmoorman/vf3lib` and licensed under **LGPL-3.0** (see [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md)).
