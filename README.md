# ActiveGame — Arcade Corporal Web & Modo TV Consola

[![CI](https://github.com/P-tricio/ActiveGame/actions/workflows/ci.yml/badge.svg)](https://github.com/P-tricio/ActiveGame/actions/workflows/ci.yml)

**ActiveGame** es una aplicación web progresiva (PWA) de arcade corporal en **Canvas 2D** puro, diseñada para jugar frente al móvil a ~2 metros o en una pantalla grande mediante el **Modo TV Consola + Móvil Sensor**. Toda la inferencia de visión artificial se ejecuta **100 % en local** en el navegador (el vídeo nunca abandona el dispositivo).

- **Producción:** https://activegame.web.app

---

## Modos de juego y experiencias

| Modo | Mecánica corporal | Características clave |
| --- | --- | --- |
| **Arkanoid · Lateral** | Desplazamiento lateral, agachado para bola de fuego, salto para sacar | Paredes físicas reales (`[PLAYFIELD_LEFT, PLAYFIELD_RIGHT]`), golpe en carrera, saque por salto con lanzamiento automático a `5 s` (o toque en demo) |
| **Run & Jump · Trote** | Cambio entre 3 carriles, trote en el sitio, salto y agachado puntuales | Prioridad lateral (80 %), escena 2.5D con sprites Micro-Voxel HD en WebP, detección de cadencia (`JogCadenceDetector`) y turbo escudo |
| **Tetris · Cuerpo** | Posición lateral continua, salto para girar (SRS + wall-kick), agachado para caída rápida | Tablero `10×20` con rail graduado de 10 columnas, mapeo 1:1 independiente del ancho de pieza y estabilización vertical |
| **Pong · 1v1** | Control lateral 1:1 de pala y agachado para *Tiro Fuego* | Duelo 1v1 entre **2 móviles** (WebRTC P2P + fallback RTDB `europe-west1`), revancha mutua con marcador acumulado de serie, o modo Solo vs IA |
| **Modo TV Consola (`?tv`)** | Pantalla grande = Consola 60 fps · Móvil (`?sensor=XXXX`) = Sensor QR + mando remoto | Emparejamiento QR instantáneo de **1 o 2 móviles**; desbloquea Pong 1v1 en una misma TV sin pedir cámara en la pantalla grande |

---

## Especificaciones técnicas y arquitectura

### Stack principal
- **Build y tipado:** Vite 6 + TypeScript 5.8 (`strict`), *code-splitting* dinámico para red (`transport`, `tvTransport`, `firebaseConfig`) y generación de QR (`qrcode`), manteniendo el bundle inicial ligero (`~304 kB` sin compresión / `~87 kB` gzip).
- **Renderizado:** Canvas 2D lógico `1280×720` adaptado con relación de aspecto preservada y atlas de sprites Micro-Voxel HD en formato `.webp` (`src/game/spriteAtlas.ts`).
- **Visión por ordenador (100 % local):** `@mediapipe/tasks-vision` (`PoseLandmarker` lite, GPU con fallback automático a CPU y WASM servidos desde `/mediapipe/wasm`).
- **Procesado biomecánico (`src/tracking/`):**
  - Seguimiento primario de caderas (`LEFT_HIP` / `RIGHT_HIP`) con conmutación por histéresis (`HYSTERESIS_FRAMES = 6`) y mezcla suave (`200 ms`) a hombros.
  - Filtro adaptativo **One-Euro** (`OneEuroFilter`) y compensación anti-balanceo al inclinar el tronco (`leanPenalty`).
  - Calibración física en 2 pasos, carril útil regulable (`35 % – 95 %`), puerta automática de distancia (`StepBackCalibrationGate`) y detector de trote (`JogCadenceDetector`).
- **Red y sincronización (`src/net/`):**
  - Canales WebRTC `RTCDataChannel` duales (`rt` no ordenado / `maxRetransmits: 0` para posición y física; `ctl` fiable/ordenado para eventos y revanchas mutuas).
  - Señalización efímera y fallback automático en **Firebase Realtime Database** (`europe-west1`) con limpieza automática mediante `onDisconnect`.
  - Compensación de latencia por `RTT/2`, *dead-reckoning* de palas a 60 Hz y rebote visual predictivo en cliente Guest.
- **PWA Offline y Audio:** Service Worker (`vite-plugin-pwa` + Workbox) con precache de activos y fuentes (`Silkscreen` + `Chakra Petch`), Wake Lock para evitar bloqueo de pantalla y sintetizador Web Audio API procedural sin ficheros de audio externos (`src/audio/soundEngine.ts`).

---

## Estructura del repositorio

```text
ActiveGame/
├── .github/workflows/ci.yml   # Validación automática (typecheck, test, build)
├── docs/                      # Memoria viva del proyecto (arquitectura, dominio, planes)
├── public/                    # Iconos PWA, sprites .webp y destino WASM de MediaPipe
├── scripts/                   # Sincronización WASM/iconos y pipeline voxel HD
├── src/
│   ├── audio/                 # Síntesis de sonido Web Audio API
│   ├── game/                  # Motores y renderers Canvas 2D (Arkanoid, RunJump, Tetris, Pong)
│   ├── net/                   # Protocolo, WebRTC/RTDB 1v1, revancha y Modo TV/Sensor
│   ├── storage/               # Persistencia local (récords, ajustes y racha diaria)
│   ├── tracking/              # MediaPipe Pose, OneEuroFilter, calibración y trote
│   └── ui/                    # Controlador principal y overlays de calibración
├── tests/                     # Suite unitaria Vitest (62 tests en 10 archivos)
├── LICENSE                    # Licencia propietaria (Todos los derechos reservados)
└── SECURITY.md                # Política de privacidad local y reporte de seguridad
```

---

## Requisitos y comandos

- **Node.js:** `>= 20.0.0`

```bash
# Instalar dependencias (sincroniza WASM local e iconos PWA vía postinstall)
npm install

# Servidor de desarrollo local
npm run dev

# Verificación de tipos, tests unitarios y compilación PWA de producción
npm run typecheck
npm run test
npm run build

# Despliegue en Firebase Hosting (requiere sesión autenticada en Firebase CLI)
npm run deploy
```

---

## Licencia y propiedad intelectual

© 2026 **Patricio**. **Todos los derechos reservados.**

Este repositorio es propietario y **no concede licencia de copia, modificación, redistribución ni uso comercial**. Consulta [LICENSE](./LICENSE) para conocer los términos completos.
