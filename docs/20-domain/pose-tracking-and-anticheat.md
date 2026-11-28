# Dominio: Pose Tracking, Carril Útil y Filtro Anti-trampas

## 1. Captura y espejado
- Cámara frontal (`facingMode: 'user'`), resolución objetivo `640 × 360` @ `30 fps`, sin audio.
- Espejado horizontal obligatorio en lógica (`x = 1 - landmark.x`) y en la vista previa, de modo que desplazarse hacia la derecha física del jugador desplace la pala hacia la derecha de la pantalla.

## 2. Selección primaria (caderas) y fallback automático (hombros)
- **Fuente primaria (`hips`):** Landmarks `23` (cadera izquierda) y `24` (cadera derecha). Se considera válido si ambos tienen `visibility >= 0.55` y coordenada horizontal dentro de `[0.02, 0.98]`.
- **Fallback (`shoulders`):** Landmarks `11` y `12` con `visibility >= 0.55` y dentro de `[0.02, 0.98]`.
- **Histéresis y transición suave:** Se exigen 6 frames consecutivos de cambio de disponibilidad antes de conmutar entre `hips` y `shoulders` (salvo pérdida total), aplicando una mezcla exponencial de ~200 ms entre la posición anterior y la nueva para evitar saltos bruscos en la pala.

## 3. Filtro anti-balanceo en modo hombros
Cuando un mueble oculta las caderas y el sistema pasa a hombros, el jugador podría intentar mover la pala inclinando el tronco sin dar pasos laterales. Para neutralizarlo:
1. Se calcula el ángulo de inclinación de la línea de hombros `tilt = atan2(leftShoulder.y - rightShoulder.y, leftShoulder.x - rightShoulder.x)` y la desviación `deltaTilt = tilt - neutralShoulderTilt` (calibrado en postura erguida).
2. Se mide el desplazamiento relativo de la nariz (`0`) respecto al punto medio de los hombros, normalizado por el ancho de hombros `sw`.
3. Se aplica compensación geométrica de la proyección horizontal del tronco inclinado:
   `compensatedX = shoulderMidX - sin(deltaTilt) * sw * 0.45`
4. Si `|deltaTilt| > 0.10 rad` (o la asimetría cabeza-hombros supera el umbral sin desplazamiento neto), se aplica una penalización de velocidad lateral (`leanPenalty`) y se marca `isLeaning = true` para mostrar un aviso discreto al jugador.

## 4. Mapeo al carril útil y suavizado One-Euro
- El carril útil se define por `laneCenter` (por defecto `0.50`, recalibrable en 1 toque o con calibración física de 2 pasos izquierda/derecha) y `laneWidth` (`0.35` a `0.95`, por defecto `0.60`).
- Coordenada normalizada: `clamp((rawX - (laneCenter - laneWidth / 2)) / laneWidth, 0, 1)`.
- Suavizado mediante **One-Euro Filter** (`minCutoff = 1.6 Hz`, `beta = 0.08`, `dCutoff = 1.0 Hz`): elimina el micro-temblor cuando el jugador está quieto y responde sin retardo apreciable en sprints laterales.
- **Alineación 1:1 en partida:** `GameRenderer` encuadra el fondo de cámara espejado para que el intervalo del carril útil coincida píxel a píxel con el recorrido del centro de la pala.

## 5. Calibración inteligente tras pulsar «Jugar» y eje Y
- Al pulsar *Jugar con cámara*, `StepBackCalibrationGate` detecta que el usuario estaba cerca pulsando la pantalla (`shoulderWidth > 0.44` o sin cuerpo completo) y espera a que dé el paso atrás y se estabilice (con tope de seguridad y botón «Saltar espera»).
- Durante el último segundo de la cuenta atrás `3-2-1`, promedia varias muestras de postura erguida (`accumulateCalibration` + `commitCalibration`) para fijar `baselineHipY`, `baselineShoulderY` e inclinación neutra de hombros.
- Durante la partida aplica una corrección adaptativa muy lenta (`alpha = 0.008`) **solo** en postura neutra estable (`|delta| < 0.025`), compensando micro-cambios de distancia sin absorber saltos ni sentadillas.
- Cada muestra expone `hipY`, `hipDropDelta`, `verticalDelta` y `jogCadenceSpm` / `jogIntensity` (`JogCadenceDetector`).
