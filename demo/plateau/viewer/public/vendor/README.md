# Vendored MapLibre GL JS preview build

These files are copied unchanged from the
[Immersive 3D Maps for MapLibre community preview](https://immersive-demo-rus-g4btb3bfc6e9ctcz.a01.azurefd.net/demo/immersive-map-preview/)
by Rohde & Schwarz, downloaded on 2026-12-10. They are a build of MapLibre GL JS 6.14.0 with proposals that are not
merged yet: the `mesh` layer for MLT v2 Meshes, sun shadows, ambient light and flat-map fog. No source branch holds
them all together, so the viewer uses the build itself instead of an npm release.

| File | SHA256 |
| --- | --- |
| `maplibre-gl.mjs` (the build with backface culling) | `7f695533d5da86dcc1d17816e06742ed099563f70afdad98ce04ead1b98ed1b5` |
| `maplibre-gl-worker.mjs` | `545e5423f37830def1096ed06aebccfb5d8ad3bc600ad6a50fafdb7b24ee0492` |
| `maplibre-gl.css` | `bacba6a85a867fcf602f2ff88331b8acf7edf3fbd063a519888cfbff39970193` |

`maplibre-gl.mjs` loads `maplibre-gl-worker.mjs` from beside itself, so the two must stay in one folder.

Its worker decodes the MLT v2 wire format of
[thurnbauermatthi/maplibre-tile-spec `ts-decoder-optimized`](https://github.com/thurnbauermatthi/maplibre-tile-spec/tree/ts-decoder-optimized),
whose converter this branch is built on. Tiles from upstream `main` fail in it with `v2 xyz`.

The proposals it carries, as the preview lists them:

- Meshes: [maplibre-tile-spec #2026](https://github.com/maplibre/maplibre-tile-spec/pull/2026),
  [mactrem/maplibre-gl-js `landmark-buildings-pr`](https://github.com/mactrem/maplibre-gl-js/tree/landmark-buildings-pr)
- Shadows: [maplibre-style-spec #1870](https://github.com/maplibre/maplibre-style-spec/pull/1870),
  [maplibre-gl-js #9276](https://github.com/maplibre/maplibre-gl-js/pull/9276)
- Ambient light: [Raphy177/maplibre-style-spec #1](https://github.com/Raphy177/maplibre-style-spec/pull/1),
  [Raphy177/maplibre-gl-js #4](https://github.com/Raphy177/maplibre-gl-js/pull/4)
- Flat-map fog: [Raphy177/maplibre-gl-js #3](https://github.com/Raphy177/maplibre-gl-js/pull/3)

MapLibre GL JS is licensed under the BSD-3-Clause licence in [`LICENSE.txt`](LICENSE.txt), taken from
[v6.14.0](https://github.com/maplibre/maplibre-gl-js/blob/v6.14.0/LICENSE.txt). The preview's full
[Open Source Acknowledgment](https://immersive-demo-rus-g4btb3bfc6e9ctcz.a01.azurefd.net/demo/immersive-map-preview/Immersive-3D-Map-View-OSA.pdf)
lists the components the build includes.
