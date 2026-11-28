# Modo «Run & Jump · Trote» (2.5D Micro-Voxel HD sobre Canvas 2D)

## Idea central
Un corredor arcade 2.5D en 3 carriles sobre el fondo degradado de la cámara frontal. El jugador trota/marcha en el sitio para ganar velocidad y puntuación, se desplaza lateralmente entre carriles para esquivar pilares, salta vallas bajas, se agacha bajo pórticos láser y recoge boosts.

## Señales corporales utilizadas (`PoseTrackingProcessor` + `JogCadenceDetector`)
1. **Trote en el sitio (`jogCadenceSpm`, `jogIntensity`):** alternancia vertical de rodillas (`25`, `26`) con fallback automático a micro-oscilación vertical de hombros/caderas si un mueble tapa las piernas.
2. **Desplazamiento lateral en 3 carriles (`normX` → `playerX ∈ [-1, 1]`):** reutiliza el carril útil calibrado en sala.
3. **Salto (`verticalDelta <= -0.042`) y agachado (`verticalDelta >= 0.058`):** caderas primarias o hombros en fallback.

## Objetos, Boosts y Estética Micro-Voxel HD
- **Sprites pre-renderizados HD (`public/sprites/*.webp`):** Corredor deportivo micro-voxel con iluminación ray-traced, sombreado dinámico y poses de zancada/salto/agachado; carretera 2.5D animada y decorado lateral infinito ordenado por profundidad (algoritmo del pintor).
- **Penalización por choque sin escudo:** Resta `150 pts` (mínimo `0`), rompe el combo a `x1` y aplica un frenazo breve de `1,2 s` (`0.48×` velocidad) sin cortar la sesión de 60–90 s.
- **Pilares (`pillar`):** esquiva lateral hacia el carril libre.
- **Valla baja (`low_barrier`):** saltar por encima.
- **Pórtico alto (`high_gate`):** agacharse por debajo.
- **Boost lateral (`boost_coin`):** prisma esmeralda-cian en el carril libre (`+120 × combo`).
- **Boost aéreo (`boost_air`):** emblema alado dorado con haz vertical al suelo que al atraparlo en el aire activa **Turbo Escudo ×2** (4 s, absorbe un choque).
- **Boost bajo (`boost_low`):** cápsula violeta recogida al pasar agachado bajo un pórtico.

## Implementación
- Detector de cadencia de pasos: [jogDetector.ts](../../src/tracking/jogDetector.ts)
- Motor 3 carriles: [runJumpEngine.ts](../../src/game/runJumpEngine.ts)
- Atlas de sprites HD: [spriteAtlas.ts](../../src/game/spriteAtlas.ts)
- Renderer 2.5D Canvas con cámara degradada: [runJumpRenderer.ts](../../src/game/runJumpRenderer.ts)
