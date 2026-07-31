# Design

## Preview capture

Use the existing renderer and model cache. Capture at 384px with a `#e2e8f0` background, retain original materials, and enforce the existing 250 KiB limit. A shared client hook waits up to five seconds for the capture function. Existing previews change only after a user requests regeneration from the management detail dialog.

## Deletion safety

Only `source: custom` units receive management-page delete actions. Before deletion, query saved layouts for project/unit references. Referenced units are blocked with design and instance counts; unreferenced units require confirmation and are removed only from the user SpaceUnit repository.

## Scoring compatibility

Keep the rule-set ID and project version stable. Replace dimension and indicator IDs, labels, descriptions, and weights from `07_scoring`; keep `mock: true` and the shared placeholder formula template.

## Rectangular grid

Generate explicit X/Z boundary line segments at cell-size intervals. Ground stays at Y=-0.02, lines at Y=-0.01, and model origins remain at Y=0.
