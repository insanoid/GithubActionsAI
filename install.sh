#!/usr/bin/env bash
set -euo pipefail

REPO="insanoid/cursor-github-actions-status"
TMPDIR="${TMPDIR:-/tmp}"
VSIX_PATH="$TMPDIR/github-ai-actions.vsix"

# Detect editor CLI
if command -v cursor &>/dev/null; then
  EDITOR_CLI="cursor"
elif command -v code &>/dev/null; then
  EDITOR_CLI="code"
else
  echo "Error: Neither 'cursor' nor 'code' CLI found in PATH."
  echo "Install the Cursor/VS Code CLI: open Cursor → Cmd+Shift+P → 'Install cursor command'"
  exit 1
fi

MODE="${1:-release}"

if [ "$MODE" = "release" ]; then
  echo "Fetching latest release from $REPO..."
  DOWNLOAD_URL=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
    | grep -o '"browser_download_url": *"[^"]*\.vsix"' \
    | head -1 \
    | cut -d'"' -f4)

  if [ -z "$DOWNLOAD_URL" ]; then
    echo "Error: No .vsix found in latest release."
    echo "Check https://github.com/$REPO/releases"
    exit 1
  fi

  echo "Downloading $DOWNLOAD_URL..."
  curl -fSL -o "$VSIX_PATH" "$DOWNLOAD_URL"

elif [ "$MODE" = "ci" ]; then
  if [ -z "${GITHUB_TOKEN:-}" ]; then
    echo "Error: GITHUB_TOKEN required for CI artifact downloads."
    echo "Usage: GITHUB_TOKEN=ghp_xxx bash install.sh ci"
    exit 1
  fi

  echo "Fetching latest CI artifact from $REPO..."
  RUN_ID=$(curl -fsSL -H "Authorization: Bearer $GITHUB_TOKEN" \
    "https://api.github.com/repos/$REPO/actions/workflows/ci.yml/runs?status=success&per_page=1" \
    | grep -o '"id": *[0-9]*' | head -1 | grep -o '[0-9]*')

  if [ -z "$RUN_ID" ]; then
    echo "Error: No successful CI run found."
    exit 1
  fi

  ARTIFACT_URL=$(curl -fsSL -H "Authorization: Bearer $GITHUB_TOKEN" \
    "https://api.github.com/repos/$REPO/actions/runs/$RUN_ID/artifacts" \
    | grep -o '"archive_download_url": *"[^"]*"' | head -1 | cut -d'"' -f4)

  if [ -z "$ARTIFACT_URL" ]; then
    echo "Error: No artifact found in CI run $RUN_ID."
    exit 1
  fi

  echo "Downloading CI artifact..."
  curl -fSL -H "Authorization: Bearer $GITHUB_TOKEN" -o "$TMPDIR/artifact.zip" "$ARTIFACT_URL"
  unzip -o "$TMPDIR/artifact.zip" -d "$TMPDIR/artifact" >/dev/null
  VSIX_PATH=$(find "$TMPDIR/artifact" -name "*.vsix" | head -1)

  if [ -z "$VSIX_PATH" ]; then
    echo "Error: No .vsix found in artifact."
    exit 1
  fi
else
  echo "Usage: bash install.sh [release|ci]"
  exit 1
fi

echo "Installing with $EDITOR_CLI..."
"$EDITOR_CLI" --install-extension "$VSIX_PATH"
echo "Done! Reload your editor to activate the extension."
