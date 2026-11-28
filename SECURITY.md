# Política de Seguridad y Privacidad — ActiveGame

## Privacidad de la cámara
- **Procesamiento 100 % local:** el flujo de cámara (`getUserMedia`) se procesa exclusivamente en el dispositivo del usuario mediante MediaPipe WASM/WebGL en memoria.
- **Sin transmisión de vídeo:** nunca se graban, almacenan ni envían fotogramas de vídeo ni imágenes a Firebase ni a ningún servidor externo. Únicamente se transmiten coordenadas numéricas normalizadas (y solo durante partidas online Pong 1v1 o Modo TV/Sensor).

## Datos en red (Firebase Realtime Database / WebRTC)
- Las salas (`rooms/<código>`) son efímeras: almacenan únicamente señalización SDP/ICE, estado de partida y controles temporales de juego, y se limpian automáticamente mediante `onDisconnect` al salir el anfitrión.
- Los ajustes, récords y estadísticas diarias se guardan solo en el `localStorage` del navegador.

## Reporte de vulnerabilidades
Si detectas un fallo de seguridad, abuso de reglas o comportamiento anómalo, no abras un issue público. Escribe directamente a:

- **Contacto:** `patricioescabe@gmail.com`
