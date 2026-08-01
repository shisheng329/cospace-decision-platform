# Proposal: Stabilize P1 product UI, spatial analysis, and 3D views

## Why

The P1 Studio workflows are functional but still expose engineering terminology, treat static placement restrictions as analysis geometry, retain competing canvas states, and do not provide a true axonometric camera. This change makes the existing P1 workflow coherent and explainable without adding P2–P4 product capabilities.

## What Changes

- Productize user-facing copy and preserve only usable product entry points.
- Add explicit static grid surface semantics, distinct from dynamic SpaceUnit occupancy and visibility obstruction.
- Keep analysis values evidence-based for every eligible in-site cell and allow roads to participate without becoming visual blockers.
- Consolidate canvas interaction ownership, improve analysis overlays, and complete per-operation candidate rejection.
- Add true orthographic axonometric rendering, calibrated lighting/material handling, and project-scoped view preferences.

## Boundaries

- No AI/OpenAI, collaboration, Supabase, P3 workflows, P4 viewpoint camera, Raycaster, or first-person interaction.
- No framework or dependency upgrade, arbitrary SpaceUnit rotation, heavy post-processing, HDRI, or GLB asset replacement.
- Do not modify P0 persistence, version semantics, or DesignVersion data with view preferences.
