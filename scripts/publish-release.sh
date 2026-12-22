#!/usr/bin/env bash
# Puts the files built for one system on the version's release, as soon as they're there: the first system to finish
# makes the release (with its notes), the others add theirs. Used by the release workflow, on every system:
#   bash scripts/publish-release.sh v0.2.0 file...      (needs gh with GH_TOKEN and GH_REPO, and the full git history)
set -euo pipefail
tag="$1"
shift
notes="$(mktemp)"
node scripts/release-notes.mjs "$tag" > "$notes"
for try in 1 2 3 4; do
  if gh release view "$tag" > /dev/null 2>&1; then
    gh release upload "$tag" "$@" --clobber && exit 0
  else
    # (gh publishes it only once these files are on it. Fails when another system made it meanwhile: then once more.)
    gh release create "$tag" "$@" --verify-tag --title "$tag" --notes-file "$notes" && exit 0
  fi
  echo "Try $try didn't work"
  sleep "${WAIT:-15}"
done
exit 1
