# Modo «Pong · 1v1» (Multijugador 2 Teléfonos — WebRTC P2P + Firebase RTDB)

## Arquitectura de red híbrida
- **Señalización y salas en Firebase Realtime Database (`europe-west1`):** crea salas con código de 4 caracteres y QR apuntando a `https://activegame.web.app/?room=XXXX`, con limpieza automática (`onDisconnect`).
- **Canal principal P2P (`RTCDataChannel`):** canal `'rt'` no ordenado y sin retransmisiones (`ordered: false, maxRetransmits: 0`, estilo UDP) para entrada del Guest a 50 Hz y *snapshots* del Host a 33 Hz + envío inmediato en rebote/gol; canal `'ctl'` fiable para eventos (`ready`, `start`, `pause`, `resume`, `rematch`).
- **Fallback transparente a RTDB (`3,5 s`):** si una red móvil con CGNAT bloquea ICE/WebRTC, la sesión conmuta automáticamente a nodos ligeros en Firebase RTDB sin intervención del usuario.

## Física autoritativa y compensación
- **Host-Authoritative (`role: 'host'` o `'solo_ai'`):** física con 4 subpasos, rebotes con ángulo/efecto, **golpe en carrera** (`|vx| > 420`) y **tiro de fuego** al agacharse (`hipDropDelta >= 0.065`).
- **Predicción y espejo en Guest (`role: 'guest'`):** el cliente Guest mueve su pala a 0 ms y visualiza siempre su propia pala abajo (invirtiendo la pista 180° en `PongRenderer`) mientras reconcilia suavemente la bola extrapolada con `RTT / 2`.
- **Calibración sincronizada:** cada móvil ejecuta su `StepBackCalibrationGate` local; al terminar ambos envían `ready` y arrancan a la par usando `startAtMs` con `.info/serverTimeOffset`.

## Archivos
- Configuración y transporte: [firebaseConfig.ts](../../src/net/firebaseConfig.ts), [protocol.ts](../../src/net/protocol.ts), [transport.ts](../../src/net/transport.ts)
- Motor y renderer: [pongEngine.ts](../../src/game/pongEngine.ts), [pongRenderer.ts](../../src/game/pongRenderer.ts)
- Tests: [pongEngine.test.ts](../../tests/pongEngine.test.ts)
