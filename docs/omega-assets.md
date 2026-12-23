# Omega integration

The local `Bundles/db` is SQLite. English names/effects are in `texts`; `datas` supplies type bitmask, attribute, and packed level, joined on passcode `id`. Connections use SQLite URI `mode=ro`.

Artwork is not loose image files: `arts0`–`arts71` contain hashed directories with Unity `__data` and `__info`. UnityPy successfully read 515 objects in the inspected `arts0` bundle, including Texture2D objects named by passcode. The adapter scans metadata, decodes only requested numeric textures, and caches JPEGs in generated output. Nothing in the installation is modified. Rebuilds retain these local images.

The external probability calculator's MIT-licensed implementation uses lazy full-card thumbnails, a larger preview, exact passcode lookup, local search, and placeholders. This guide adopts those interaction ideas without copying its code or using its hosted artwork service. Its software license does not license card artwork. No external image fallback is used.

Use `config.local.json` copied from `config.example.json` for another installation. Catalog provenance records the database SHA-256. Generated images are for local preparation; review Konami/asset rights before public distribution. Missing art is reported, never silently fetched.

## Optional study-card presentation

After generating content, from the repository root run `node web/scripts/prepare-study-art.mjs --art web/public/generated/art`. To use illustrations in a shared directory instead, supply its explicit path, for example `--art /absolute/path/to/shared/art`. Add `--scans DIR` only for a user-provided local directory of full card portraits named by positive decimal passcode with a `.jpg`, `.jpeg`, `.png`, or `.webp` extension. The illustration directory must contain loose images named the same way; dimensions are not used to identify scans. Preparation is opt-in and requires no Omega extraction or network access. It matches the current catalog and leaves source images unchanged. Re-run it in each fresh worktree and after catalog changes.

Preparation stages a complete replacement outside the public tree in an ignored `web/.study-stage-*` directory and rolls back a failed publication. The staging and output directories must be on the same filesystem; otherwise preparation fails before publication. If rollback itself fails, the error identifies the retained staging directory containing recovery files; inspect it before retrying and keep it local. Abrupt termination or concurrent changes are not transaction-safe, so do not run preparation concurrently or interrupt it during publication.

The ignored `web/public/local-study/` directory is local-only. Vite copies public files into a clean build, so exclude prepared assets from distributable builds; do not share prepared trees, builds or screenshots containing protected artwork. Missing or failed artwork falls back to card text. Preparation does not establish rights to use or distribute images.
