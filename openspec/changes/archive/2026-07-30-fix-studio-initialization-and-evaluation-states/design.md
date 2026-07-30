# Design

Studio receives an optional `layoutId` from the route. On mount it loads that exact browser-saved design or initializes an empty draft; it never searches for a fallback design. The existing reset action restores workspace geometry and explicitly loads a valid three-unit demo after confirmation.

The Studio store owns evaluation cancellation. Empty layouts invalidate pending runs and remain idle. Non-empty layouts clear stale results, debounce evaluation, and accept only the latest run.

EvaluationContext retains explicit public/path/courtyard classifications. The environment engine resolves typed outdoor cells from allowed boundary cells minus buildings and blocked cells, preserving landscape attributes and assigning neutral values to unoccupied cells. Visibility prefers classified viewpoints and otherwise uses all sorted outdoor cells deterministically.

Layer availability is a derived rule shared by the layer panel and viewport. Warning strings use stable codes internally and are localized at the UI boundary.

