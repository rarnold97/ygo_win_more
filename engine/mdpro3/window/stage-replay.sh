#!/bin/bash
# Generate a package-local launcher for the trusted checkout's replay converter.
set -eu
if [ "$#" -ne 2 ]; then
  echo "Usage: $0 SOURCE_REPOSITORY PACKAGE_ROOT" >&2
  exit 2
fi
source_root=$(cd "$1" && pwd -P)
package_root=$(cd "$2" && pwd -P)
node_path=$(command -v node)
uv_path=$(command -v uv)
python_path=$(command -v python3)
test -f "$source_root/web/scripts/duel-lessons.mjs"
test -x "$node_path"
test -x "$uv_path"
cache_path=${LESSON_REPLAY_CACHE:-$source_root/data/cache/duelingbook}
case "$cache_path" in /*) ;; *) echo "LESSON_REPLAY_CACHE must be absolute" >&2; exit 2;; esac
printf "%s\n" "$cache_path" > "$package_root/replay-cache-path"
chmod 600 "$package_root/replay-cache-path"
node_dir=$(dirname "$node_path")
uv_dir=$(dirname "$uv_path")
# %q quotes trusted local paths as shell literals, including spaces and metacharacters.
{
  printf '#!/bin/bash\nset -eu\n'
  printf 'source_root=%q\n' "$source_root"
  printf 'export PATH=%q:%q:"$PATH"\n' "$node_dir" "$uv_dir"
  printf 'cache_path=%q\n' "$cache_path"
  printf 'python_path=%q\n' "$python_path"
  printf 'export REPLAY_CWD="$source_root"\n'
  printf 'cd "$source_root/web"\n'
  printf 'if [ "${1-}" = convert ]; then\n  shift\n  export WINMORE_NATIVE_IMPORT=1\n  exec "$python_path" -c '"'"'import os,sys; os.getpid() == os.getpgrp() or os.setsid(); os.execv(sys.argv[1], sys.argv[1:])'"'"' %q --experimental-strip-types scripts/duel-lessons.mjs convert --cache "${LESSON_REPLAY_CACHE:-$cache_path}" "$@"\nfi\n' "$node_path"
  printf 'exec %q --experimental-strip-types scripts/duel-lessons.mjs "$@"\n' "$node_path"
} > "$package_root/replay"
chmod 700 "$package_root/replay"
