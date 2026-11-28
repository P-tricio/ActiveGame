# Design System: ActiveGame Hardware UI

## Color Tokens (OKLCH)

- `--bg`: `oklch(0.145 0.008 65)` (`#141210`, fondo carbón cálido sin negro puro)
- `--surface`: `oklch(0.19 0.009 65)` (`#1D1B18`, chasis principal mate)
- `--surface-2`: `oklch(0.235 0.01 65)` (`#272420`, bandeja / ranura empotrada)
- `--surface-3`: `oklch(0.285 0.011 65)` (`#322E29`, tecla mecánica en reposo)
- `--line`: `oklch(0.34 0.012 65)` (`#423D36`, línea grabada separadora)
- `--line-strong`: `oklch(0.46 0.014 65)` (`#60594F`, marco estructural)
- `--ink`: `oklch(0.94 0.012 80)` (`#EFECE4`, serigrafía hueso)
- `--ink-muted`: `oklch(0.71 0.014 75)` (`#A8A194`, etiquetas secundarias)
- `--signal`: `oklch(0.65 0.21 36)` (`#FF521B`, acento primario naranja señal)
- `--signal-press`: `oklch(0.46 0.16 34)` (`#B53008`, canto mecánico pulsado)
- `--phosphor`: `oklch(0.78 0.16 142)` (`#69DE6E`, LED verde fósforo)
- `--amber`: `oklch(0.81 0.15 84)` (`#EBB83D`, LED ámbar)
- `--crimson`: `oklch(0.62 0.21 25)` (`#E8453C`, LED rojo alerta)

## Typography

- **Pixel Display (`--font-pixel`):** `'Silkscreen', ui-monospace, monospace` reservada para título de marca, marcadores gigantes, contadores de tiempo/cuenta atrás, códigos de sala, cabeceras de modal y CTA primario.
- **UI Técnica (`--font-ui`):** `'Chakra Petch', system-ui, sans-serif` con `font-variant-numeric: tabular-nums` en etiquetas de ajuste, sliders, valores, selectores y subtítulos.

## Components & Elevation

- **Chasis principal:** bordes precisos (`4px`), sombra dura desplazada `0 8px 0` sin blur decorativo ni tarjetas anidadas en los ajustes (separación por líneas grabadas de `1px`).
- **Pulsadores mecánicos:** radio de `3px`, canto inferior sólido (`3px–4px`), bisel superior sutil (`inset 0 1px 0`) y transición rápida (`120ms cubic-bezier(0.16, 1, 0.3, 1)`).
- **Faders lineales:** pistas empotradas de `6px` con perilla rectangular tipo mezclador físico.
- **Indicadores LED:** etiquetas rectangulares (`2px`) con diodo cuadrado `6×6px` integrado en `::before`.
