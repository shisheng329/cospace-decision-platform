# DTwin Optimized Base Unit Model Audit

- Excel: `<local-source>/20260714-DTwin-real-data.xlsx`
- Source root: `<local-source>/dtwin`
- Base units: 11; Space units: 11; Composition rows: 23; Shape cells: 23
- Missing composition base refs: none
- Missing composition space refs: none
- Duplicate composition instance ids: none
- Composition rotations: [0, 90, 180, 270]
- Composition scales: [1]

## Source GLB Stats

| file | size bytes | meshes | primitives | triangles | materials | textures | minY | maxY | sha256 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| archbase-a.glb | 125972 | 5 | 5 | 2056 | 5 | 0 | -0.000000 | 8.150000 | `6477b3c9019e6976b4d9f56f4dd51b1db833341eb1b3c1ac97d9078bfd76d218` |
| archbase-b.glb | 358640 | 4 | 4 | 7188 | 4 | 0 | 0.000000 | 38.100000 | `c4a31b0227e8e80259d774349bab522d79cd69f0a4d75c396004ce8ee5922f26` |
| archbase-c.glb | 40768 | 5 | 5 | 639 | 5 | 0 | -0.000000 | 12.080537 | `9f491cb36e0b6835803ff751b143912672f9291aa761fc06b771ddb51c65148b` |
| archbase-d.glb | 259164 | 7 | 7 | 4972 | 5 | 0 | 0.000000 | 30.300000 | `5b284d7e84c76905d4ed77466e8b6403ffb41e8d40cfd925e7e8e612f081c608` |
| archbase-e.glb | 116660 | 4 | 4 | 2224 | 4 | 0 | 0.000000 | 16.800000 | `22719e9f689491c3c5c3a759186aed92780f6ba67b8b19550f5a8aea5669eeaf` |
| archbase-f.glb | 30744 | 4 | 4 | 478 | 4 | 0 | 0.000000 | 11.600000 | `47544b333a0d68d36a15eea9298c5193a41aec91c764c44b5e3c88c20a8ca570` |
| landbase-a.glb | 442108 | 7 | 7 | 12258 | 7 | 0 | -0.350000 | 5.613269 | `c705de221474e7370c5caab58adfe7657aa98295eda90892b03608ee978bd214` |
| landbase-b.glb | 516368 | 8 | 8 | 14058 | 8 | 0 | -0.350000 | 4.655520 | `89173318e4f05f6e62c7f80d26b8391923244e20733a2c54c8ef007582921107` |
| landbase-c.glb | 591984 | 7 | 7 | 16216 | 7 | 0 | -0.350000 | 6.041701 | `009efeab8788082bf07596b82bdf51b1aa997e06d308ce4f0715b2510e42fa7b` |
| landbase-d.glb | 509588 | 6 | 6 | 14000 | 6 | 0 | -0.350000 | 5.304195 | `89645ef9b18c8c34ceb8a5ce1eae0ed8cbda3d7fd6e7243400bd39d1b3bdc3d1` |
| landbase-e.glb | 411616 | 6 | 6 | 10628 | 6 | 0 | -0.350000 | 4.735520 | `2dd72ee1d8110b372bd036817400bf8222d3c89f542742a0c0513dceec36dad9` |

Landscape Base Units intentionally keep origin Y=0 and minY about -0.35m. This is the buried slab and must not be normalized, lifted, or scaled by runtime code.

## Copy Mapping

| source | project target | web path |
| --- | --- | --- |
| `<local-source>/dtwin/base-units/models/archbase-a.glb` | `public/assets/dtwin/base-units/models/archbase-a.glb` | `/assets/dtwin/base-units/models/archbase-a.glb` |
| `<local-source>/dtwin/base-units/models/archbase-b.glb` | `public/assets/dtwin/base-units/models/archbase-b.glb` | `/assets/dtwin/base-units/models/archbase-b.glb` |
| `<local-source>/dtwin/base-units/models/archbase-c.glb` | `public/assets/dtwin/base-units/models/archbase-c.glb` | `/assets/dtwin/base-units/models/archbase-c.glb` |
| `<local-source>/dtwin/base-units/models/archbase-d.glb` | `public/assets/dtwin/base-units/models/archbase-d.glb` | `/assets/dtwin/base-units/models/archbase-d.glb` |
| `<local-source>/dtwin/base-units/models/archbase-e.glb` | `public/assets/dtwin/base-units/models/archbase-e.glb` | `/assets/dtwin/base-units/models/archbase-e.glb` |
| `<local-source>/dtwin/base-units/models/archbase-f.glb` | `public/assets/dtwin/base-units/models/archbase-f.glb` | `/assets/dtwin/base-units/models/archbase-f.glb` |
| `<local-source>/dtwin/base-units/models/landbase-a.glb` | `public/assets/dtwin/base-units/models/landbase-a.glb` | `/assets/dtwin/base-units/models/landbase-a.glb` |
| `<local-source>/dtwin/base-units/models/landbase-b.glb` | `public/assets/dtwin/base-units/models/landbase-b.glb` | `/assets/dtwin/base-units/models/landbase-b.glb` |
| `<local-source>/dtwin/base-units/models/landbase-c.glb` | `public/assets/dtwin/base-units/models/landbase-c.glb` | `/assets/dtwin/base-units/models/landbase-c.glb` |
| `<local-source>/dtwin/base-units/models/landbase-d.glb` | `public/assets/dtwin/base-units/models/landbase-d.glb` | `/assets/dtwin/base-units/models/landbase-d.glb` |
| `<local-source>/dtwin/base-units/models/landbase-e.glb` | `public/assets/dtwin/base-units/models/landbase-e.glb` | `/assets/dtwin/base-units/models/landbase-e.glb` |

## Implementation Result

- `ThreeModelCanvas.createRealObject` no longer fits GLB to footprint and no longer lifts by `-asset.box.min.y`.
- Runtime Space Unit 3D uses Base Unit composition instead of `/assets/dtwin/space-units/models/*.glb`.
- `SpaceUnitDetailDialog` expands composition to Base Unit GLBs.
- Asset tests require Base Unit GLBs and preview images, and explicitly reject Space Unit GLB runtime paths.
