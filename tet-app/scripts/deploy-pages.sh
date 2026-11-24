#!/usr/bin/env bash
# Publica las dos apps compiladas (dist/kid y dist/tet) en GitHub Pages, en un repositorio público
# aparte que solo contiene las apps: el código fuente, el SPEC y el prototipo siguen en el
# repositorio privado. La raíz de la publicación es un índice con el enlace de cada app.
#
# Uso (dentro de tet-app/):  bash scripts/deploy-pages.sh
# Requiere: acceso SSH a GitHub y el repositorio público ya creado (vacío o de una publicación anterior).
set -euo pipefail

REPO="${TET_PAGES_REPO:-git@github.com:gitorivera/tet-app.git}"
BRANCH="main"

cd "$(dirname "$0")/.."

# No publicar cambios sin commit: la versión publicada debe corresponder a un commit del repo privado.
if [ -n "$(git status --porcelain)" ]; then
  echo "Hay cambios sin commit. Haz el commit antes de publicar." >&2
  exit 1
fi
COMMIT="$(git rev-parse --short HEAD)"
# Mismo autor que el commit publicado (no depende de que git tenga user.name configurado).
AUTHOR_NAME="$(git log -1 --format=%an)"
AUTHOR_EMAIL="$(git log -1 --format=%ae)"

npm test
npm run build

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cp -R dist/. "$TMP/"
# Sin Jekyll: GitHub Pages sirve los archivos tal cual.
touch "$TMP/.nojekyll"
# Índice de la raíz, README del repositorio público (inglés y español) y la licencia MIT.
cp pages/index.html pages/README.md pages/README.es.md ../LICENSE "$TMP/"

cd "$TMP"
git init -q -b "$BRANCH"
git add -A
git -c user.name="$AUTHOR_NAME" -c user.email="$AUTHOR_EMAIL" \
  commit -q -m "App TET compilada desde el commit $COMMIT"
# Cada publicación reemplaza a la anterior: el historial del repositorio público no importa.
git push -q --force "$REPO" "$BRANCH"
echo "Publicado el commit $COMMIT en $REPO ($BRANCH)."
