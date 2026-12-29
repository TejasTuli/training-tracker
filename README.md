# Training tracker

A personal training app that installs on iPhone from Safari ("Add to Home Screen"). It plans each lifting set from your last session, logs runs and classes, and exports everything as CSV. No server and no account: all data stays in the phone's browser storage, with JSON backup and restore.

- `logic.js`: progression rule, CSV export, Hevy import, backup format (no DOM)
- `app.js`: UI and IndexedDB storage
- `sw.js`: offline cache
- Test: `node tests/logic.test.mjs [hevy_export.csv]` and `node tests/sw.test.mjs`
