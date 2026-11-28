# Dominio: Motor Arcade Arkanoid (60–90 s)

## Objetivo del bucle de juego
Mantener un ritmo arcade eléctrico e ininterrumpido durante toda la dosis activa (60 o 90 segundos), obligando a desplazarse de extremo a extremo del carril.

## Reglas clave
1. **Espacio lógico:** `1280 × 720` (16:9), con pala (`196 × 22` px) a `y = 650` y bola de radio `13` px. Tipografía y contraste pensados para leerse a ~2 metros de distancia con el móvil apoyado en horizontal.
2. **Sin Game Over punitivo:** Si la bola cae por debajo de la pala:
   - El multiplicador de combo vuelve a `x1`.
   - Se emite feedback visual (flash rojo inferior) y sonoro breve.
   - La bola reaparece automáticamente sobre la pala tras `0,6 s` para que el jugador no pierda tiempo activo.
3. **Diseño de oleadas para gasto físico real:**
   - Patrones variados (Torres Laterales, V Abierta, Puentes con Extremos Dorados, Fortaleza Alterna, Diamante Rápido).
   - **Bloques dorados en los bordes** (`200 pts`, doble puntuación frente a estándar `100 pts`) para incentivar la llegada hasta las esquinas del carril.
   - **Bloques blindados** (`2 HP`) que requieren segundas pasadas.
   - Limpiar una oleada otorga `+250 pts` y lanza la siguiente con un incremento moderado de velocidad (`+5 %`, con tope máximo).
4. **Cuenta atrás "Paso atrás" (3 s):**
   - Al pulsar *Jugar con cámara*, una cuenta atrás de 3 segundos muestra la cámara espejada y el carril para que el usuario dé unos pasos atrás hasta su zona de juego. En el último segundo se fija la calibración neutra.
5. **Telemetría física de la partida:**
   - Se contabilizan los **cruces completos de carril** (pasar del tercio/cuarto izquierdo `< 0.25` al derecho `> 0.75` o viceversa) y la distancia acumulada en carriles para mostrarlos en el resumen final.
6. **Wake Lock:** Solicita `navigator.wakeLock.request('screen')` durante la cuenta atrás y el juego activo para evitar que la pantalla se apague al no tocar el móvil.
7. **Fondo de cámara degradado alineado 1:1 y referencia de cintura:** Durante las partidas con cámara, el área de juego proyecta el carril útil de la cámara 1:1 sobre el recorrido exacto del centro de la pala con opacidad regulable (`0 % – 100 %`), mostrando límites del carril y la retícula en vivo de cintura/hombros alineada con la pala.
8. **Velocidad de bola adaptable y ancho de pala:** Multiplicador configurable (`0.6×` a `1.5×`, por defecto `1.0×`, editable incluso en pausa) que escala velocidad y ajusta el ancho de pala (`236` px en fácil a `156` px en extrema).
9. **Mecánicas que premian el movimiento real y eje Y:**
   - **Golpe en carrera:** golpear la bola con velocidad lateral `>= 420 px/s` suma bonus y carga el siguiente impacto para romper blindados de un golpe.
   - **Bloque objetivo (`★`):** marca un bloque en el lado opuesto al jugador (`300 pts`) para evitar zonas muertas en una esquina.
   - **Poder en eje Y (Agacharse):** al superar `hipDropDelta >= 0.065` (o `Espacio` en demo) activa `2,5 s` de bola perforante de fuego + leve cámara lenta (con recarga de `7 s`).
10. **Micro-resumen diario local:** Registra en `localStorage` dosis completadas hoy, cruces de carril, minutos activos y días de racha consecutivos.
