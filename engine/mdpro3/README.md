# MDPro3 lesson overlay

This source overlay targets `afb3a4ac7a5b30d581eb60aec563179d60074361` of https://code.moenext.com/sherry_chaos/MDPro3.git. From this directory, run `./apply.sh /path/to/MDPro3` against a clean checkout at that commit. The script checks the revision and cleanliness, applies tracked changes, installs new source and metadata, and copies eight existing upstream HUD images into Resources. It does not modify the original images. Do not run against a checkout containing work to preserve.

Replay-enabled builds also accept [DuelingBook replay drafts](../../db_replays/README.md). Use the `duelingbook.ygolesson` fixture in `tests/fixtures/lessons` with the existing `--lesson` and `--lesson-data` arguments. `ReplayLine` validates and translates the linear graph into presentation packets. Authored practice continues to use `LessonDuel`.

The example `examples/herald-nibiru.ygolesson` requires compatible runtime data, card scripts and artwork; it is not a standalone game. No databases, artwork, runtime bundles or binaries are distributed here.

## Build and test

Use Unity 6000.0.24f1 with macOS build support and the upstream project's packages and native dependencies. The stock player and the lesson preview are separate builds. The final tested preview uses `MDPRO3_LESSON_PREVIEW`, IL2CPP and universal macOS architecture. Copy `build/PrivateRenderBuild.cs` to the checkout's `Assets/Editor/`, configure Active Input Handling to Both (`activeInputHandler: 2`) and the default window to 1280×800, then run:

```sh
MDPRO_IL2CPP=1 MDPRO_RENDER_OUT=/absolute/path/to/new/MDPro3.app \
  /path/to/Unity -batchmode -quit -projectPath /path/to/MDPro3 \
  -buildTarget StandaloneOSX -executeMethod PrivateRenderBuild.Build -logFile /path/to/build.log
```

The helper also supports Mono when `MDPRO_IL2CPP` is unset. A macOS build additionally needs an appropriate Xcode toolchain.

EditMode tests require `LESSON_FIXTURES` pointing to this repository's `tests/fixtures/lessons`, with `web/src/generated/lesson-schema.json` at the relative path expected by the tests; `LESSON_HERALD` can point to the included example. Set `LESSON_LUCINA_FIXTURES` to this repository’s absolute `data/practice` path for the Lucina fixtures. Integration tests require `LESSON_PREVIEW_ROOT` to contain the example and local `Data` and `Art` dependencies. Run Unity with `-batchmode -projectPath <checkout> -runTests -testPlatform EditMode -testFilter 'MDPro3.Lessons.Tests;PromptCodecTests;LessonPracticeTests' -testResults <results.xml> -logFile <log>`. Runtime dependencies must be supplied separately.

## Stage a private macOS preview

Create a new staging directory containing the built `MDPro3.app`, sibling `Data` and `Art` directories, the example lesson, `examples/Lesson.command` and `examples/Start Here.txt`. Make the command executable. Copy the sibling `Data`, `Art` and lesson into `MDPro3.app/Contents/Resources/Practice/` for the self-contained app launch. Copy the compatible runtime `Data` directory into `MDPro3.app/Contents/Data/`. Create empty `MDPro3.app/Contents/StandaloneOSX/MonsterCutin2` and `MDPro3.app/Contents/Replay` directories. Copy the compatible `MasterDuel` and `MonsterCutin` bundles and the generated `<checkout>/Platforms/StandaloneOSX/MDPro3` bundle into `MDPro3.app/Contents/StandaloneOSX/`. Finally run `codesign --force --sign - <stage>/MDPro3.app` followed by `codesign --verify --deep --strict <stage>/MDPro3.app`. Bundle modifications invalidate an earlier signature.

The prior private macOS staging obtained `MasterDuel` and `MonsterCutin` from a local asset-bundle checkout at historical commit `55b3d167207d927517be37e2a544629a3c005999` using `git -C <asset-checkout> --no-lazy-fetch archive 55b3d167207d927517be37e2a544629a3c005999 StandaloneOSX/MasterDuel StandaloneOSX/MonsterCutin | tar -xf - -C <private-app>/Contents`. This historical candidate is not an established official release mapping and does not replace the generated `StandaloneOSX/MDPro3` bundle.

The final stage-6 preview passed 39 EditMode tests and was manually checked on the native 3D arena with keyboard and mouse. The earlier black-screen stock observation came from a stale app; a later stock check succeeded. The verified local preview covers the Herald/Nibiru routes, not broader lesson support; other display sizes and automated HUD behavior were not checked.

The interruption-lessons branch passed 47/47 EditMode tests; the prior stage-6 preview above passed 39. Local native readiness requires the lesson SHA and each variant’s passed outcome to match `data/practice/validation/<id>/<revision>.json`. The package needs sibling `Data/script.zip`, `Data/locales/en-US/cards.cdb`, and `Art/<passcode>.jpg` for every setup card. After staging and verifying a compatible runtime, create sibling `lesson-runtime-v2.txt` containing exactly `lesson-runtime-v2` followed by a newline. The marker identifies compatibility; do not add it to an older preview.

### Two-seat card data and artwork

The lesson and hand-test renderer reads the active package through `ILessonCardAssets`. The English catalog used by the duel supplies names, descriptions and activation labels even when a returning player's private cache is older. Other languages retain translated entries with English fallback for absent cards or descriptions. Exact-passcode JPG and PNG files in the package take priority over the regular MDPro3 image lookup. The player reads the package directly, so it does not need a cache reset.

For a stopped, writable package, run this from the repository root to export missing local Omega artwork and check both decks, including Extra and Side cards.

```sh
uv run python -m yugioh_tools.prepare_hand_cards "$PLAYER" engine/mdpro3/examples/hand-test/*.ydk
```

Append `--source mdpro3` or `--source omega` to fill missing catalog rows and incomplete descriptions from a normalized source. Set `OMEGA_CARD_DB` to a readable local Omega SQLite catalog if necessary. Only selected passcodes are imported. Existing stats and complete descriptions are preserved. Run this before packaging for embedded practice data. A missing script warning requires a compatible script in `Data/script.zip`. The updater never downloads executable Lua. Script presence alone cannot prove that an effect resolves correctly.

Set `LESSON_PREVIEW_ROOT` to a package containing `Hand Test Examples` to run the Unity regression that simulates an outdated cache and decodes each deck image.

To refresh every card in the English catalog, close the player and run
`uv run python -m yugioh_tools.refresh_card_art "$PLAYER"`.
This stages local Omega images before replacing matching JPG files in the package's Art directory. It prefers the highest numbered bundle, then the newest local revision. Missing prints can use the catalog's alias when the card names match. Existing local images survive when no exact replacement is available. The command lists unresolved IDs and exits with status 1 if any remain. Use the sibling package root passed to `--lesson-data` or run this before signing an embedded build. Catalog rows, deck IDs and game scripts stay unchanged.
