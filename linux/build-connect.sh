#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
src=$(cd "${1:?Pass the Orca repository path}" && pwd -P)
"$src/node_modules/.bin/esbuild" linux/connect.mjs --platform=node --format=cjs --target=node24 --bundle \
  "--alias:orca-src=$src/src" "--alias:#shared=$src/src/shared" --outfile="${2:?Pass the output .cjs path}"
