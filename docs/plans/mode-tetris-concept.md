# Modo «Tetris · Cuerpo» (Micro-Voxel HD sobre Canvas 2D)

## Idea central
Tetris arcade de sesión fija (60 o 90 segundos) pensado para activar tren superior e inferior sin cables: te mueves lateralmente en tu carril para situar cada tetrominó, saltas brevemente para rotarlo y te agachas para acelerar la caída.

## Señales corporales utilizadas
1. **Desplazamiento lateral (`normX`):** mapeado continuo al rango válido de columnas de la pieza activa con histéresis (`0.58` cols) para evitar temblores y comprobación de colisión columna a columna.
2. **Salto (`verticalDelta <= -0.048`):** flanco de subida con cooldown de `0.38 s` que rota la pieza en sentido horario con *wall kicks* automáticos junto a paredes y suelo.
3. **Agachado (`verticalDelta >= 0.058`):** multiplica la velocidad de caída (`7.5×`) y suma `+1 pt` por cada fila descendida mientras permaneces agachado.

## Reglas de sesión 60–90 s
- **Generación justa:** bolsa de 7 piezas (*7-bag*) con vista previa de las 2 siguientes piezas.
- **Puntuación por líneas:** `100` (simple), `300` (doble), `500` (triple), `800` (Tetris), multiplicado por racha consecutiva.
- **Top-out no punitivo:** si la pila alcanza la parte superior antes de acabar el tiempo, se despejan las 6 filas superiores con `-200 pts` para continuar la dosis de ejercicio sin cortes.
- **Visualización:** piezas y ladrillos micro-voxel HD (`tetris-i..l.webp`), *ghost piece*, indicador corporal bajo el tablero y partículas al completar filas.

## Implementación
- Motor SRS y control corporal: [tetrisEngine.ts](../../src/game/tetrisEngine.ts)
- Renderizado del tablero y HUD: [tetrisRenderer.ts](../../src/game/tetrisRenderer.ts)
- Pruebas unitarias: [tetrisEngine.test.ts](../../tests/tetrisEngine.test.ts)
