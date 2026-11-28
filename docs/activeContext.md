# Contexto Activo — ActiveGame

## Foco actual
**ActiveGame con sprites Micro-Voxel HD sobre Canvas 2D puro** y **4 modos jugables** desplegados en `https://activegame.web.app` (y alias previo `https://activegame-pwa-ar01.web.app`):
1. **Arkanoid · Lateral** (paredes reales de rebote `[PLAYFIELD_LEFT, PLAYFIELD_RIGHT]`, ladrillos y pala micro-voxel HD, y saque mediante salto/toque con timeout automático de `5 s`).
2. **Run & Jump · Trote** (prioridad lateral 80 %, saltos y agachados esporádicos sin repetición consecutiva, escena 2.5D con carretera animada, edificios en perspectiva 1 punto, 3 variantes de árboles y farolas/boosts Ultra-HD).
3. **Tetris · Cuerpo** (tablero 10×20 micro-voxel HD, mapeo lateral 1:1 independiente del ancho de pieza, rail graduado de 10 columnas, salto para girar y agachado estabilizado para caída rápida).
4. **Pong · 1v1** (duelo en 2 teléfonos vía WebRTC P2P + Firebase RTDB `europe-west1`, handshake ICE Guest corregido, dead-reckoning 60 Hz, revancha mutua con marcador acumulado de serie, QR/código 4 letras y carga perezosa en bundle separado).

5. **Modo TV Consola + Móvil Sensor (`?tv` / `?sensor=XXXX`)**: permite abrir el juego en una pantalla grande o Smart TV y emparejar 1 o 2 móviles vía QR + WebRTC P2P (con fallback Firebase RTDB) enviando solo `TrackingSample` a 60 Hz (incluye Pong 1v1 en una misma TV con 2 sensores).

## Decisiones cerradas
- **Stack:** `Vite` + `TypeScript` + `Canvas 2D` puro (`SpriteAtlas` WebP pre-renderizado) + `vite-plugin-pwa` + `@mediapipe/tasks-vision` + `Firebase RTDB / WebRTC P2P` (`src/net/`, `transport.ts` y `tvTransport.ts` cargados dinámicamente) + `qrcode` (carga dinámica).
- **Identidad visual (Hardware Táctil):** Chasis carbón mate cálido en OKLCH (`#141210` / `#1D1B18`), naranja señal (`#FF521B`), diodos LED rectangulares, loaders integrados para cámara y sala 1v1, y tipografía híbrida **Silkscreen** + **Chakra Petch**, documentada en [PRODUCT.md](../PRODUCT.md) y [DESIGN.md](../DESIGN.md).
- **Control y arranque rápido:** Activación automática de cámara al abrir la PWA, caderas primarias (`23`, `24`), fallback a hombros (`11`, `12`) con histéresis + anti-balanceo, carril útil regulable (`35 % – 95 %`), calibración en 2 pasos, `StepBackCalibrationGate` y duraciones de `1 min` a `30 min`.

## Siguientes pasos
1. Probar una partida completa 1v1 en dos móviles reales desde `https://activegame.web.app` validando revanchas consecutivas con serie acumulada y el saque por salto en Arkanoid.
