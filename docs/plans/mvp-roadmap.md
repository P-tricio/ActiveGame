# Hoja de Ruta — ActiveGame

## Hito 1 — MVP Funcional (Actual)
- Documentación viva en `docs/`.
- PWA offline-ready (`Vite` + `TypeScript` + `Canvas 2D` + `vite-plugin-pwa`).
- Tracking local MediaPipe Pose Landmarker (caderas primarias + fallback hombros + filtro anti-balanceo + carril útil ajustable + One-Euro filter).
- Arkanoid 60/90 s con oleadas orientadas al desplazamiento lateral, audio procedural y resumen con métricas físicas reales.
- Modo demo ratón/táctil/teclado para pruebas sin cámara o en escritorio.

## Hito 2 — Ajuste fino en dispositivo real
- Pruebas en Android (Chrome) e iOS (Safari) en condiciones de luz doméstica variadas.
- Ajuste fino de umbrales del filtro anti-balanceo y ganancia del One-Euro Filter.
- Mejora de guías visuales de distancia óptima respecto al móvil.

## Hito 3 — Escalado al eje Y y nuevos modos
- [x] Activar `hipDropDelta` en Arkanoid (sentadilla rápida -> poder de bola perforante + cámara lenta leve).
- [x] MVP de **Run & Jump / Acción en centro**: jugador centrado respondiendo a obstáculos/dianas (saltar, agacharse, golpear izquierda/derecha con manos). Ver [mode-run-and-jump-concept.md](./mode-run-and-jump-concept.md).
- [ ] Otros modos arcade cortos (frontón Pong contra IA/pared) y refinado de umbrales de salto/manos tras pruebas reales.
