# Visión del Producto — ActiveGame

## En una frase
Un juego arcade en formato PWA que usa la cámara frontal del móvil para convertir tu cuerpo en el mando y obligarte a hacer desplazamientos laterales reales en casa, sin material y en partidas de un minuto.

## Filosofía de diseño
1. **Arcade primero, ejercicio después:** No se disfraza una rutina de fitness con puntos XP artificiales. La partida se entiende en dos segundos; el gasto físico surge de forma natural al intentar llegar a la pelota.
2. **Entrada sin fricción:** Abrir el enlace en el navegador del móvil, apoyarlo en horizontal (*landscape*), pulsar jugar y dar un paso atrás. Sin cuentas, sin tiendas de aplicaciones ni accesorios.
3. **Adaptado a una casa normal:** Un salón o dormitorio no tiene margen infinito. El desplazamiento lateral se mapea a un carril útil interior regulable (60 % central por defecto) para alcanzar los extremos de la pantalla con pasos reales sin salir de plano.
4. **Dosis de 60–90 segundos:** Pensado como descanso activo entre tareas, eliminando la barrera mental de «toca entrenar».
5. **Privacidad y ejecución 100 % local:** Toda la inferencia de pose (MediaPipe Pose Landmarker) se ejecuta en el propio dispositivo. El vídeo nunca abandona el móvil.

## Escalabilidad 1D → 2D
- **MVP (1D puro):** Solo eje X — pasos laterales, frenadas y cambios de dirección.
- **Fase posterior (eje Y):** Lectura de la caída vertical de la cadera (`hipDropDelta`, ya capturada en el tracker) para activar habilidades como imán, freno temporal o golpe potente al flexionar las piernas, sin botones ni curva de aprendizaje adicional.
