# Omega integration

The local `Bundles/db` is SQLite. English names/effects are in `texts`; `datas` supplies type bitmask, attribute, and packed level, joined on passcode `id`. Connections use SQLite URI `mode=ro`.

Artwork is not loose image files: `arts0`–`arts71` contain hashed directories with Unity `__data` and `__info`. UnityPy successfully read 515 objects in the inspected `arts0` bundle, including Texture2D objects named by passcode. The adapter scans metadata, decodes only requested numeric textures, and caches JPEGs in generated output. Nothing in the installation is modified. Rebuilds retain these local images.

The external probability calculator's MIT-licensed implementation uses lazy full-card thumbnails, a larger preview, exact passcode lookup, local search, and placeholders. This guide adopts those interaction ideas without copying its code or using its hosted artwork service. Its software license does not license card artwork. No external image fallback is used.

Use `config.local.json` copied from `config.example.json` for another installation. Catalog provenance records the database SHA-256. Generated images are for local preparation; review Konami/asset rights before public distribution. Missing art is reported, never silently fetched.
