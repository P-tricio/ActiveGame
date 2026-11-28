# Pipeline de Sprites Micro-Voxel HD (`MagicaVoxel` → WebP en Canvas 2D)

## Convención visual y cámara
- **Ángulo de cámara:** Vista frontal-cenital ligera (~18° hacia abajo) coherente con la carretera 2.5D de Run & Jump; ortogonal con bisel ~12° para ladrillos, pala y piezas de Tetris.
- **Iluminación:** Luz principal arriba-izquierda + luz de contorno cian fría (`rim light`), oclusión ambiental 3D por vecindad de vóxeles y especular metálico Blinn-Phong sobre metal cepillado, cristal translúcido y acentos emisivos.
- **Fondos chroma:** `#00FF00` para personajes, obstáculos, boosts, edificios y ladrillos; `#FF00FF` para vegetación (`prop-tree`) evitando destruir los verdes del follaje.

## Flujo de procesado (`assets-src/sprites/` → `public/sprites/`)
1. **Extracción chroma a WebP (`scripts/process-sprites.mjs`):**
   - Acepta renders `.png` o `.jpg` en `assets-src/sprites/` (carpeta ignorada en Git).
   - Muestrea las 4 esquinas, aplica flood-fill BFS desde el perímetro + limpieza de bolsas interiores de croma puro, suavizado y *despill* de 2 px en contorno, recorte ajustado y reescalado a WebP transparente (`384 px` corredor/obstáculos/props, `256 px` boosts/ladrillos/pala, `128 px` celdas Tetris).
   - Deriva automáticamente `runner-run-2`, `runner-jump` y `runner-duck` a partir de `runner-run-1` si no existen archivos dedicados en `assets-src/sprites/`.
2. **Renderizado micro-voxel procedural HD (`scripts/render-hd-voxels.mjs`):**
   - Genera volúmenes micro-voxel 3D de alta densidad con supersampling `3×` y downsampling Lanczos3 directo a WebP con transparencia nativa para `boost-air`, `prop-lamp`, los 4 ladrillos de Arkanoid y las 7 celdas de Tetris (`tetris-i..l`).
   - Cualquier sprite puede sustituirse en cualquier momento guardando un render `.png` exportado desde MagicaVoxel con el mismo nombre base en `assets-src/sprites/` y ejecutando `node scripts/process-sprites.mjs`.
