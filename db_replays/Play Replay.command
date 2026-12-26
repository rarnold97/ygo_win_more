#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [[ $# -eq 0 ]]; then
  exec ./replay tui --play
fi
exec ./replay convert --play "$@"
