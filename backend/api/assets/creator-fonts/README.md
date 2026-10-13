# Creator font assets

These unmodified public font files match the mobile editor's bundled faces. The API image and video text rasterizers use an allowlist of these exact filenames and never accept arbitrary file paths from a document.

`provenance.json` records each installed @expo-google-fonts package version, original font identifier, SHA-256 and the accompanying original font license text. All original SIL Open Font License notices are retained. These assets are independent of reference-app artifacts; no competitor font or protected asset is included.

When changing a face, update the mobile asset registry and API allowlist together, preserve its original license text, and replay glyph/line-wrap/scale/export regressions. The runtime Docker image copies this directory to `/app/assets/creator-fonts`; source and compiled renderers resolve the same directory relative to their module.
