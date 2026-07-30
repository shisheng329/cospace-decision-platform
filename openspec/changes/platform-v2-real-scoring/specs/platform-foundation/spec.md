# Platform Foundation Delta

## Requirement: Authoritative platform v2 configuration

The runtime SHALL use generated configuration derived from the confirmed
2026-07-30 workbook. It SHALL expose five dimensions, twelve unique formula
identifiers, typed parameters, and an import manifest containing the source
hash. The browser SHALL NOT parse XLSX.

## Requirement: Complete and explainable evaluation

Each indicator SHALL return status, score or null, raw value/unit, weights,
inputs, breakdown, warnings, formula id, and `platform_v2` version. Overall
score SHALL be null unless every required indicator is complete or estimated.

## Requirement: Shared resolved layout

All calculators SHALL consume the same evaluation context. SpaceUnits SHALL be
expanded into individual BaseUnit instances with parent and local rotations.
Unique occupied cells SHALL determine occupied area; BaseUnit instances SHALL
determine floor, green, public, demand, service, form, and culture quantities.

## Requirement: Shared environmental values

Greenery, sunlight, wind, and visibility layers SHALL be derived from the same
values used by S41-S44. Public-space and circulation SHALL remain score-only.
Sunlight and wind SHALL be visibly marked as estimated.

## Requirement: Legacy safety

Legacy mock results SHALL be labelled legacy/mock and SHALL NOT be presented as
current official scores. Missing data SHALL NOT be replaced by placeholder
scores or normalized away.
