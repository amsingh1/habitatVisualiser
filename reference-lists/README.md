# Reference lists

Lists behind the drop-down menus of the upload form, received from the customer
in December 2026 and converted from Excel to tab-separated text.

- `vegetation-types.tsv`: 1,841 classes, orders and alliances (EVC, version 2025-06-12)
- `species.tsv`: 52,887 plant names for Dominant species 1 and 2

This folder is outside `habitat-app/`, so it is not part of the app build or
the Docker image. The app reads the lists from the database; load them with
`habitat-app/scripts/import-vegetation-types.mjs` and
`habitat-app/scripts/import-species.mjs` (usage at the top of each script).
