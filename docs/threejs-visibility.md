# Studio Three.js rendering and visibility boundary

## Rendering baseline

The Studio keeps one Three.js scene, renderer, OrbitControls instance, GLB cache, and model-record lifecycle while switching between ordinary 3D and axonometric projection. A view switch changes the active camera and refits it to the project grid; it does not create another renderer or reload cached GLB assets.

- **3D** uses `PerspectiveCamera` with a site-centred overview and OrbitControls.
- **Axonometric** uses `OrthographicCamera`, a 45° azimuth and approximately 35.264° elevation, targeting the site centre.
- The selected 2D, 3D, or axonometric view is saved in `cospace.studio.layout.<projectId>`. Invalid values fall back to 2D. The preference is workspace-only and is never included in a DesignVersion.
- If WebGL cannot be initialized, Studio returns to 2D and displays a normal user-facing recovery message.

The renderer uses sRGB output, GLB texture sRGB configuration where applicable, ACES filmic tone mapping, a calibrated exposure, one hemisphere light, one shadow-casting directional key light, and one weak fill light. Major meshes cast controlled soft shadows and the site ground receives them. Existing valid GLB materials and colors are retained; fallback blocks use restrained building, landscape, and facility colors.

## Resource lifecycle

Resize uses the current active camera and recomputes its fit. Controls are retargeted when the projection changes. On unmount the canvas disconnects observers, cancels animation frames, disposes controls, releases per-instance proxy/fallback geometry, disposes ground/grid resources and the renderer, and removes the canvas. The shared GLB promise cache prevents repeat loads of the same source URL during a session.

## Visibility boundary

The current user-created 2D VisibilityProbe uses deterministic grid/envelope analysis from `engines/visibility-analysis-engine`. It is separate from the Platform v2 site-level visibility score.

This release does **not** introduce a Three.js visibility camera, first-person navigation, mesh-triangle raycasting, or P4 interaction. Dynamic placement occupancy and blocking remain the shared model boundary for later 3D work. The 2D visibility result is simplified envelope analysis, not survey, regulatory, or GLB-triangle-level analysis.