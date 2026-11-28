# ADR-001: Stack tecnológico, arquitectura modular y caché PWA

## Estado
Aceptado y actualizado tras la migración a sprites micro-voxel HD sobre Canvas 2D puro.

## Contexto
ActiveGame necesita arrancar al instante en navegadores móviles de gama media/baja, mantener 60 fps fluidos mientras MediaPipe Pose Landmarker procesa el vídeo de la cámara frontal (sin competir por contexto WebGL), funcionar sin conexión tras la primera visita y mantener un peso total reducido.

## Decisión
1. **Vite + TypeScript estricto + Canvas 2D puro con Sprites Micro-Voxel HD pre-renderizados:**
   - Se sustituye `Three.js` en tiempo de ejecución por proyección 2.5D en Canvas 2D (`RunJumpRenderer`) y tablero Tetris HD (`TetrisRenderer`) usando `SpriteAtlas` (`/sprites/*.webp` pre-renderizados con transparencia alfa y fallback procedural).
   - Canvas 2D con resolución lógica fija `1280 × 720` y escalado por `devicePixelRatio` en los tres modos (**Arkanoid**, **Run & Jump** y **Tetris**), liberando GPU/WebGL íntegramente para MediaPipe.
2. **Visión por ordenador local con `@mediapipe/tasks-vision`:**
   - Modelo `pose_landmarker_lite` (`float16`) en modo `VIDEO` con delegado `GPU` y fallback automático a `CPU`.
   - Archivos WASM copiados a `public/mediapipe/wasm/` mediante `scripts/sync-mediapipe-assets.mjs` para servirlos desde el mismo origen.
3. **PWA offline con `vite-plugin-pwa` (Workbox):**
   - Precache de los archivos estáticos de la app (`js`, `css`, `html`, `svg`, `png`, `ico`, `webp`).
   - `runtimeCaching` con estrategia `CacheFirst` para `/mediapipe/.*` (WASM) y `https://storage.googleapis.com/mediapipe-models/.*` (modelo `.task`).
4. **Audio procedural con Web Audio API:**
   - Síntesis en tiempo real (osciladores + envolventes) sin archivos de audio externos.
5. **Multijugador 1v1 (WebRTC P2P + Firebase Realtime Database en `europe-west1`):**
   - `PongNetSession` usa RTDB como señalización por salas de 4 caracteres (+ QR en `https://activegame.web.app/?room=XXXX`) y establece `RTCDataChannel` no fiable/no ordenado para latencia mínima, con fallback transparente a RTDB si ICE falla en CGNAT estricto.

## Estructura modular
- `src/tracking/`: Filtro One-Euro, detector de trote, calibración de paso atrás, matemática pura de pose y wrapper de MediaPipe + `getUserMedia`.
- `src/net/`: Configuración lazy de Firebase, protocolo binario/JSON y sesión híbrida WebRTC + RTDB (`transport.ts`).
- `src/game/`: Constantes, física con subpasos, Atlas de sprites HD (`spriteAtlas.ts`), motores y renderers 2D/2.5D para Arkanoid (`engine.ts`, `renderer.ts`), Run & Jump (`runJumpEngine.ts`, `runJumpRenderer.ts`), Tetris (`tetrisEngine.ts`, `tetrisRenderer.ts`) y Pong 1v1 (`pongEngine.ts`, `pongRenderer.ts`).
- `src/audio/`: Sintetizador Web Audio API.
- `src/storage/`: Persistencia en `localStorage` de récords y calibración por modo.
- `src/ui/`: Overlay de calibración en cámara, máquina de estados y controlador principal.
