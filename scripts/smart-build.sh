#!/bin/bash

# Build Netlify.
# Un logo envoyé en PDF est converti en image par Poppler (pdftoppm). Netlify ne permet
# pas de l'installer : sans lui, la conversion est désactivée et le logo est remplacé par
# une image par défaut.

set -e

if ! command -v pdftoppm > /dev/null; then
    export PDF_CONVERSION_DISABLED=true
    echo "📋 Poppler absent : les logos en PDF seront remplacés par une image par défaut"
fi

npm run build:netlify

echo "🎉 Build terminé avec succès !"
