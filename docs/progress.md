# Progreso del Proyecto — ActiveGame

## Fase 0 — Documentación y configuración base
- [x] Estructura inicial de `docs/` (visión, ADR de stack/PWA, dominio de tracking y juego, roadmap).
- [x] Configuración de `package.json`, `tsconfig.json`, `vite.config.ts` (PWA + Workbox), `vitest.config.ts`.
- [x] Script de sincronización de activos WASM de MediaPipe y generación de iconos PWA.

## Fase 1 — Visión por ordenador y filtro anti-trampas (`src/tracking/`)
- [x] Filtro One-Euro adaptativo (`oneEuroFilter.ts`).
- [x] Lógica pura de espejado, fallback caderas→hombros con histéresis, filtro anti-balanceo y mapeo a carril útil (`poseMath.ts`).
- [x] Integración con `@mediapipe/tasks-vision` y cámara frontal (`poseTracker.ts`).
- [x] Exposición de `hipY` y `hipDropDelta` para futura mecánica en eje Y.

## Fase 2 — Motor Arcade Arkanoid 60–90 s y audio (`src/game/`, `src/audio/`, `src/storage/`)
- [x] Física de rebotes con subpasos (`physics.ts`) y oleadas pensadas para desplazamientos completos (`levels.ts`).
- [x] Motor de partida cronometrada sin Game Over + telemetría de cruces de carril (`engine.ts`).
- [x] Renderizado Canvas 2D nítido legible a 2 metros (`renderer.ts`).
- [x] Sintetizador Web Audio API procedural y persistencia local (`soundEngine.ts`, `persistence.ts`).

## Fase 3 — Interfaz sin fricción, calibración y PWA (`src/ui/`, `index.html`)
- [x] Vista previa de calibración con carril útil ajustable y estado del tracker (`calibrationOverlay.ts`).
- [x] Flujo completo (`menu` → `countdown` 3 s → `playing` → `paused` → `summary`), Wake Lock y modo demo ratón/táctil (`appController.ts`).
- [x] Registro de Service Worker offline y verificación completa (`test`, `typecheck`, `build`).
- [x] Despliegue HTTPS en Firebase Hosting (`https://activegame-pwa-ar01.web.app`).

## Fase 4 — Evolución y mejoras implementadas / pendientes
- [x] Alineación 1:1 cámara–pala, carril ampliable hasta `95 %` y calibración física en 2 pasos.
- [x] Ajustes rápidos en pausa (velocidad, carril, opacidad cámara), pantalla completa y micro-resumen diario local.
- [x] Mecánicas de movimiento real (golpe en carrera, bloque objetivo opuesto, ancho de pala adaptable) y poder en eje Y (agacharse para bola de fuego).
- [x] Modo **Run & Jump · Trote** migrado a escena 2.5D con sprites micro-voxel HD sobre Canvas 2D (sin Three.js), ladrillos/pala HD en Arkanoid y pipeline WebP (`scripts/process-sprites.mjs`, `scripts/render-hd-voxels.mjs`).
- [x] Modo **Tetris · Cuerpo** (desplazamiento lateral por carril, salto para rotación SRS con wall-kicks, agachado para caída rápida, 7-bag, top-out seguro y sprites micro-voxel HD).
- [x] Modo **Pong · 1v1** (2 móviles por WebRTC P2P + señalización/fallback Firebase RTDB `europe-west1`, QR/código 4 letras, calibración sincronizada, modo Solo vs IA y dominio limpio `https://activegame.web.app`).
- [x] Pulido general e iteraciones jugables: estética Hardware Táctil (`Silkscreen` + `Chakra Petch`), Run & Jump con prioridad lateral, calibración lateral 1:1 en Tetris con rail de 10 columnas, optimización de latencia 60 Hz y revancha mutua con serie en Pong 1v1, paredes reales + saque por salto (timeout 5 s / toque) en Arkanoid, auto-carga de cámara al abrir la PWA, loaders hardware y code-splitting de Firebase/QRCode.
- [x] **Modo TV Consola + Móvil Sensor (`?tv` / `?sensor=XXXX`)**: protocolo binario ligero `tvProtocol.ts`, transporte WebRTC P2P + RTDB para 1 o 2 móviles sensores (`tvTransport.ts` lazy), lobby QR TV, mando remoto desde el móvil, streaming P2P de vídeo de fondo de bajo bitrate (~300 kbps / 15 fps) alineado al carril en los 5 modos y soporte de Pong 1v1 local en una sola TV con 2 móviles sensores.
- [x] Modo **Portero · Manos (`keeper`)**: portería 3D con tamaño seleccionable (`Pequeña` / `Normal` / `Grande`) y cámara escalada 1:1 (`computeKeeperCameraLayout` / `mapKeeperCameraPoint`), sprites HD (`keeper-glove.webp`, `keeper-ball.webp`, `keeper-striker.webp`, `keeper-striker-run.webp`), delantero animado con carrera en curva y golpeo, estadio nocturno sin flashes rítmicos, paradas con ambas muñecas y torso, disparos normales/rosca/cañonazos/dorados, Modo Muro (5 paradas seguidas), sincronización de muñecas en `tvProtocol.ts` y modo demo ratón/táctil/WASD.
- [x] Modo **¡Que no caiga! · Globos (`balloon`)**: juego cooperativo (1J o 2J delante de una misma cámara con `numPoses: 2` en `PoseTracker`, o 2 sensores en TV) con toques usando **pies, rodillas y cabeza** (`balloonEngine.ts`, `balloonRenderer.ts`), sprites HD (`balloon-shoe.webp`, `balloon-star.webp`), pases cooperativos J1↔J2 (`×2`), escalado a múltiples globos, brisa lateral, estrellas flotantes, aviso suave si los pies salen de encuadre y modo demo ratón/táctil/WASD.
