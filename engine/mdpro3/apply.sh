#!/bin/bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
target="${1:?Usage: apply.sh /path/to/clean/MDPro3}"
target="$(cd "$target" && pwd)"
test "$(git -C "$target" rev-parse HEAD)" = afb3a4ac7a5b30d581eb60aec563179d60074361 || { echo 'Wrong MDPro3 revision' >&2; exit 1; }
test -z "$(git -C "$target" status --porcelain --untracked-files=all)" || { echo 'Checkout must be clean' >&2; exit 1; }
patches=("$here/changes.patch")
if test -f "$here/hand-test-core.patch"; then patches+=("$here/hand-test-core.patch"); fi
git -C "$target" apply --check "${patches[@]}"
while IFS= read -r -d '' file; do test ! -e "$target/${file#"$here/files/"}"; done < <(find "$here/files" -type f -print0)
for name in GUI_CommonButtonPager_Arrow GUI_CommonIcon_Arrow GUI_CommonIcon_Close GUI_CommonIcon_Hint GUI_Log_Return; do test -f "$target/Assets/Texture/GUI/$name.png"; done
for name in GUI_CommonButtonS GUI_CommonButtonS_Over GUI_CommonWindowDialog_TitleLine; do test -f "$target/Assets/Texture/GUI_Used/$name.png"; done
git -C "$target" apply "${patches[@]}"
cp -R "$here/files/." "$target/"
for name in GUI_CommonButtonPager_Arrow GUI_CommonIcon_Arrow GUI_CommonIcon_Close GUI_CommonIcon_Hint GUI_Log_Return; do cp "$target/Assets/Texture/GUI/$name.png" "$target/Assets/Resources/LessonHUD/"; done
for name in GUI_CommonButtonS GUI_CommonButtonS_Over GUI_CommonWindowDialog_TitleLine; do cp "$target/Assets/Texture/GUI_Used/$name.png" "$target/Assets/Resources/LessonHUD/"; done
