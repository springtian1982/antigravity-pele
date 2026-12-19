#!/bin/sh
# Optional Git pre-commit hook template for Pele Diagrams.
# Usage:
#   cp templates/pre-commit-pele-check.sh .git/hooks/pre-commit
#   chmod +x .git/hooks/pre-commit
set -eu

STAGED=$(git diff --cached --name-only --diff-filter=ACM | grep -E '\.(md|markdown|mmd|mermaid)$' || true)
if [ -z "$STAGED" ]; then
  exit 0
fi

if command -v pele-diagrams >/dev/null 2>&1; then
  printf '%s\n' "$STAGED" | tr '\n' '\0' | xargs -0 pele-diagrams check --strict-mermaid
elif command -v agy-pele >/dev/null 2>&1; then
  printf '%s\n' "$STAGED" | tr '\n' '\0' | xargs -0 agy-pele check --strict-mermaid
else
  printf '%s\n' "$STAGED" | tr '\n' '\0' | xargs -0 npx -y pele-diagrams check --strict-mermaid
fi
