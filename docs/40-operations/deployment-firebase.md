# Despliegue PWA en Firebase Hosting

## Instancia
- **Proyecto Firebase:** `activegame-pwa-ar01` (`ActiveGame`)
- **URL pública HTTPS:** https://activegame-pwa-ar01.web.app
- **Consola Firebase:** https://console.firebase.google.com/project/activegame-pwa-ar01/overview
- **Archivos de configuración:** [firebase.json](../../firebase.json) y [.firebaserc](../../.firebaserc)

## Caché PWA configurada
- `/sw.js` y `/manifest.webmanifest`: `Cache-Control: no-cache` para asegurar detección inmediata de nuevas versiones al reabrir la PWA en móvil.
- `/assets/**` y `/mediapipe/wasm/**`: `Cache-Control: public, max-age=31536000, immutable`.
- Rewrite SPA `** -> /index.html` con directorio público `dist/`.

## Cómo redesplegar cambios
```bash
npm run deploy
```
(Ejecuta `npm run build` —incluyendo `sync-mediapipe-assets.mjs` y `tsc --noEmit`— y despliega únicamente `hosting` al proyecto `default` en `.firebaserc`.)
