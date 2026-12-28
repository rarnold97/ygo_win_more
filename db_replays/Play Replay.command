#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [[ $# -eq 0 ]]; then
  exec ./winmore_cli export --play
fi
exec ./winmore_cli convert --play "$@"
