# Local native lesson validator prototype

The staged `tutorial-package/validate-lesson` accepts lesson JSON on stdin, no arguments, and returns one compact JSON result. It runs each variant through the actual `LessonDuel` and ocgcore, trying each native choice and retrying held choices. Input is limited to 1 MiB and execution to 2048 prompts per variant. The caller must impose a wall-clock timeout and process resource limits.

This is deliberately limited: Lucina's first search targeting Peacock, Ash/Droll hand effects, Herald's self-tribute negation with Veiler and Junk Forward as Synchro materials, and Nibiru's offered response or pass at the supported summon windows are mapped. Other effects, costs, materials, goals, ambiguous paths within one variant, variant setups, and several other fields are rejected. This native CLI does not enforce a banlist; a host must do so separately. It does not prove arbitrary card effects or lesson goal semantics. The native engine determines whether normal and special summons are legal, including additional summon grants. Keep the assembly, card database, scripts, and native library from the same build.

To stage the validator into an existing package, run from the repository root:

```sh
engine/mdpro3/validator/build.sh /path/to/package /path/to/build-fork /path/to/Unity.app
YGOTOOLS_MDPRO3_ROOT=/path/to/package uv run python engine/mdpro3/validator/test.py
```

The package must already contain the native MDPro3 app and its data. The build copies managed dependencies from the built Unity project into the package and records the Unity installation path. Rebuild the Unity project and restage the validator after applying or changing the lesson overlay; restage after changing or moving the Unity installation as well. Keep the package's native app and data compatible with that build.

The shim supplies the Unity logging entry point for standalone Mono; it does not implement Unity gameplay. The wrapper supplies trusted paths and uses descriptor 3 for the result, suppressing Mono diagnostics. The native plugin and Unity MonoPosixHelper must both be on `DYLD_LIBRARY_PATH`.
