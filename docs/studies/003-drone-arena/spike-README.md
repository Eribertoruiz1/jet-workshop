# Prueba de riesgo · un dron en vuelo libre, seis grados de libertad

Prueba aislada del estudio 003 (`../studies/003-drone-arena.md`). No es un producto ni una rama del repositorio: es un parche contra `main` (c9c9cd2) para comprobar, antes de abrir el carril, lo que podía tumbarlo.

## La pregunta

¿Aguanta el bucle del repositorio (paso fijo de 1/120 s, Runge-Kutta de cuarto orden, `step` puro) un cuerpo rígido con actitud libre, rotores, motor, batería y un controlador de vuelo, y lo puede dibujar three.js sin tocar la física?

Respuesta: sí. 22 pruebas nuevas en verde, las 201 que había siguen en verde, y una página mínima vuela una caja en un Chrome sin pantalla a tiempo real.

## Cómo aplicarlo y correrlo

```bash
git clone https://github.com/Eribertoruiz1/jet-workshop && cd jet-workshop   # main en c9c9cd2
git apply --check /ruta/a/drone-freeflight.patch && git apply /ruta/a/drone-freeflight.patch
corepack pnpm install --frozen-lockfile
corepack pnpm exec vitest run packages/physics/test/drone apps/web/test/drone --silent=false   # las 22 pruebas del parche, con sus cifras
corepack pnpm test                                                                              # todo: 223 pruebas
corepack pnpm dev                                                                               # y abrir http://localhost:5173/drone.html
```

Teclas de la página: `W` `S` subir y bajar, `A` `D` guiñada, flechas inclinar, `R` reiniciar, `P` pausa. Con un mando de mapeo estándar: palanca izquierda sube y gira, palanca derecha inclina.

Para verla sin pantalla (lo que se hizo aquí): `corepack pnpm --filter @jet-workshop/web build` y `node apps/web/scripts/drone-capture.mjs <carpeta> [ruta a un Chrome]`.

## Qué contiene el parche

14 archivos, 1752 líneas añadidas y 1 cambiada. No añade ningún paquete: `pnpm-lock.yaml` no cambia.

| Archivo | Qué es | ¿Toca la GPU? |
| --- | --- | --- |
| `packages/physics/src/drone/vec.ts` | Vectores y cuaterniones; los mismos ejes que `apps/web/src/flight/view3d/pose.ts` | No |
| `packages/physics/src/drone/propulsion.ts` | Hélice (coeficientes de una corrida estática de UIUC), motor de tres constantes y batería | No |
| `packages/physics/src/drone/design.ts` | De las piezas al dron (masa, inercia) y del dron a las cifras de taller | No |
| `packages/physics/src/drone/model.ts` | El cuerpo rígido de 18 estados, el controlador de vuelo y `step` | No |
| `packages/physics/src/drone/pilot.ts` | De las palancas a la orden: el modo asistido que necesita un teclado. Es la misma interfaz que usaría un bot | No |
| `packages/physics/test/drone/freeflight.test.ts` | 18 pruebas contra resultados conocidos | No |
| `apps/web/src/drone/loop.ts` y `apps/web/test/drone/loop.test.ts` | El bucle de la página sin GPU (acumulador, suelo y mezcla) y sus 4 pruebas | No |
| `apps/web/drone.html`, `apps/web/src/drone/main.ts` | La página: una caja con cuatro discos sobre un campo llano | Sí, el único |
| `apps/web/scripts/drone-capture.mjs` | Abre la página en un navegador sin pantalla, la vuela con el teclado y guarda dos capturas | — |
| `packages/physics/package.json`, `apps/web/vite.config.ts` | Una línea cada uno: el export `./drone` y la página nueva | — |

## Qué se reutiliza del repositorio

- **Tal cual:** `atmosphere` y `G0` de `packages/physics/src/flight/atmosphere.ts`; `DT` de `packages/physics/src/flight/model.ts`; el tipo `Evidence` de `packages/physics/src/propulsion/contract.ts`; `report` de `packages/physics/test/flight/fixtures.ts`; three 0.187.0 y Playwright, ya instalados.
- **El patrón, no el código:** el integrador. `advance` de `flight/model.ts` es privado y está escrito para los seis números del vuelo en un plano, así que no se puede llamar. El parche escribe el mismo Runge-Kutta para 18 estados. El bucle de la página (acumulador, pasos fijos, mezcla de los dos últimos estados) copia la estructura de `apps/web/src/flight/Flight.tsx`.
- **Los ejes:** los de `view3d/pose.ts` (+X delante, +Y arriba, +Z derecha; morro arriba es un giro positivo sobre +Z). Por eso la página copia la pose al objeto de three sin convertir nada.

## El modelo, en una pantalla

Estado: posición y velocidad en ejes del mundo, actitud como cuaternión, velocidad angular en ejes del cuerpo, la velocidad de cada rotor y la energía sacada de la batería.

```
m dv/dt     = R(q)·[0, ΣT_i, 0] − ½ ρ CdA |v_aire| v_aire − m g [0, 1, 0]
dq/dt       = ½ q ⊗ (ω, 0)
I dω/dt     = τ − ω × (I ω),      τ = [ −Σ z_i T_i,  Σ s_i Q_i,  Σ x_i T_i ]
dn_i/dt     = (n_i,pedida − n_i) / τ_rotor
dE/dt       = Σ V_i I_i + electrónica
T = CT ρ n² D⁴,   P = CP ρ n³ D⁵,   Q = P / (2π n)
I = Q·Kv + I0,    V = I·R + ω / Kv
```

Lo que no tiene, declarado en `model.ts`: par giroscópico de los rotores, batimiento de pala y resistencia de rotor que crece con la velocidad, pérdida de empuje con el avance, efecto suelo, par de aceleración del rotor, caída de tensión de la batería y momentos aerodinámicos sobre el cuerpo. No tiene suelo: el suelo de la página es una regla de la página (`loop.ts`).

## Resultados

Salida real en `../cp/010-study.md`. Resumen:

| Prueba | Resultado conocido | Medido |
| --- | --- | --- |
| Sostenido | Empuje = peso | Diferencia relativa 0; deriva de 0 m en 20 s; con el controlador cerrado, desde un arranque inclinado y cayendo, empuje/peso = 1 a los 30 s |
| Velocidad terminal | `v(t) = v_t tanh(g t / v_t)`, `v_t = sqrt(2 m g / (ρ CdA))` = 18.17 m/s | Mayor error de `v(t)`: 6.0e-12 de `v_t`. En atmósfera estándar desde 3000 m, a un 0.1 % de la terminal local |
| Autonomía | Energía útil / potencia de sostenido = 822.014 s (13.7 min) | Batería vacía a los 822.017 s: dentro de un paso. Después cae: sin energía no hay empuje |
| Batería y agilidad | Más batería da más autonomía con rendimientos decrecientes y menos empuje sobre peso | De 0.45 a 3.0 A h: de 8.5 a 25.5 min, y el empuje sobre peso de 3.28 a 1.69 |
| Óptimo ideal | Con un tren motriz sin pérdidas, la autonomía es máxima cuando la batería pesa el doble que el resto | Razón medida: 2.000 |
| Giro sostenido | Círculo de radio `V²/(g tan φ)` = 10.197 m a 10 m/s y 45° | 9.4 vueltas en 60 s a 1.3e-9 m del círculo exacto; `|q| − 1` ≤ 3.3e-16; orden observado 4.007 |
| Giro con todo el modelo | No hay forma cerrada: se pide que no diverja | 300 s de giro duro con viento y resistencia: altura entre 119.89 y 120.00 m |
| Rotación libre | Momento angular y energía de rotación constantes | 2.0e-6 en 10 s de volteo a 620 °/s; orden observado 3.999 |
| Bucle de la página | El mismo vuelo a cualquier cadencia de fotogramas | Idéntico bit a bit a 144 y 240 fotogramas por segundo; a 0.17 m tras 8 s a 30 |
| Coste | — | 11.3 µs por paso en Node 22: 73 drones a 120 Hz con el 10 % de un núcleo |

Son comprobaciones de **verificación** (el código resuelve bien sus ecuaciones). No hay ninguna de **validación** (que las ecuaciones describan un dron real): no se comparó con ningún vuelo medido.

## Un fallo, y cómo quedó

En la primera corrida falló una prueba de 18: el momento angular de un cuerpo que voltea cambió 1.98e-6 en 10 s y el límite escrito era 1e-6. El límite era un número redondo puesto sin pensar en el orden del método. Se cambió después de ver el resultado, así que el cambio es `post hoc` y está marcado en la prueba: ahora el límite es el que da un método de cuarto orden, `(ω·dt)⁴·ω·t / 120` = 6.0e-5, y la prueba comprueba además lo que de verdad importa, que al partir el paso por dos el error baja unas 16 veces (orden observado 3.999). El modelo no se tocó.

## Lo que el parche no puede sostener

- **El motor no existe.** `SPIKE_MOTOR` (1500 rpm/V, 0.2 Ω, 0.4 A) no es ningún producto: son constantes de un orden creíble, `estimated`.
- **La masa del bastidor (60 g), el área de resistencia (0.008 m²) y la electrónica (1 W)** no tienen fuente.
- **La hélice** es lo único medido: la corrida estática de la DA4002 5×3.75 del volumen 2 de la base de datos de hélices de UIUC. Pero el archivo se leyó una sola vez y a través de una herramienta que resume páginas, no con dos lecturas independientes, y el diámetro usado es el nominal, no el real de la pieza ensayada. Sirve para la prueba; no sirve para validar nada.
- **Fuera de la corrida medida.** Esa corrida llega a 7440 rpm. El dron de la prueba se sostiene a 6036 rpm, dentro; a plena potencia gira a 10 202 rpm, fuera. El modelo lo dice (`maxInMeasuredRange: false`) y la página también.
- **La velocidad máxima (29.7 m/s) es una cota superior:** usa el empuje estático, y una hélice empuja menos cuando el aire le llega de frente.
- **La energía específica (140 W h/kg) y la reserva del 15 %** vienen de un artículo leído a través de la misma herramienta.
- **La página no la voló una persona.** La voló un guion de teclado en un Chrome sin pantalla, con WebGL por software (llvmpipe). No sé cómo se siente, y su cadencia de fotogramas no dice nada de una GPU real.
- **Node 22.** El repositorio pide Node 24 o posterior; aquí solo había 22.23.5. Todo pasó, con el aviso de pnpm.
- Las constantes sin confirmar llevan `// UNVERIFIED` en el código; la lista está en el punto de control.

## Archivos de esta carpeta

- `drone-freeflight.patch`: `git diff` contra `main`.
- `drone-spike-ground.png`, `drone-spike-flying.png`: las dos capturas del navegador sin pantalla.
- `drone-spike-report.json`: lo que informó la página (renderizador, pasos, lecturas, consola).
