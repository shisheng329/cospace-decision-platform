# UI Interaction Spec

## Studio Defaults

- Studio opens in 2D grid mode.
- Users place `SpaceUnit` objects, not `BaseUnit` objects.
- 3D and axonometric modes use simplified block placeholders in Prototype 0.1.

## SpaceUnit Library

- Search by Chinese or English unit name.
- Filter by all, building, landscape, custom, recent, and favorite.
- Clicking a card enters pending placement mode.
- Hover tooltip shows name, type, footprint, area, greenery, public ratio, height, simulation layers, and composition.

## 2D Viewport

- Shows basemap placeholder, grid, blocked cells, placed SpaceUnits, and pending preview.
- Wheel zooms the canvas.
- Click a grid cell to place the selected SpaceUnit.
- Click an existing unit to select it.
- Delete removes the selected unit.
- `R` rotates the selected SpaceUnit.
- `Esc` cancels current selection or placement.

## Placement Validation

Placement checks:

- out of boundary
- blocked cell
- collision
- project max placed unit limit

The resulting status is shown in the viewport.

## Context Menu

Right-click on a placed SpaceUnit opens:

- View details
- Rotate SpaceUnit
- Copy
- Delete
- Lock / unlock placeholder

Right-click on empty grid opens:

- Cancel selection
- Reset view
- Paste placeholder

Right-click never directly rotates the viewport.

## Rotation Separation

- View rotation is controlled only by the Studio toolbar rotationMode and is disabled in 2D.
- SpaceUnit rotation is controlled by `R`, selection controls, or the context menu.
- rotationMode affects only the viewport area.

## Save Flow

- Saving requires nickname.
- Role is optional but recommended.
- Saved layouts are stored in localStorage through `LocalStorageDesignRepository`.
- Gallery reads saved layouts from localStorage.
