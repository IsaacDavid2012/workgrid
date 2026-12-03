#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v weasyprint >/dev/null 2>&1; then
  echo "weasyprint not found in PATH. Install with: pip install weasyprint" >&2
  exit 1
fi

weasyprint "$DIR/product-plan.html" "$DIR/WorkGrid-Product-Plan.pdf"
weasyprint "$DIR/customer-template.html" "$DIR/WorkGrid-Customer-Proposal-Template.pdf"

echo "Generated:"
echo "  - $DIR/WorkGrid-Product-Plan.pdf"
echo "  - $DIR/WorkGrid-Customer-Proposal-Template.pdf"
