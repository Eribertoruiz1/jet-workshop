# Punto de control 010-study · Estudio de la arena de drones

Carril de estudio, sin construcción y sin rama: no hay commits, ni push, ni PR. Fecha: 10 de diciembre de 2026. Repositorio leído: `main` en c9c9cd2 (clon superficial, solo lectura; `git status` sigue limpio). Una sesión nueva empieza aquí.

## Estado

| Entregable | Estado | Dónde |
| --- | --- | --- |
| 1. Estudio | Hecho | `studies/003-drone-arena.md` |
| 2. Decisión, borrador | Hecho, marcada PROPUESTA | `decisions/0008-drone-arena.md` |
| 3. Brief, borrador | Hecho, marcado BORRADOR | `briefs/010-drone-arena-bots.md` |
| 4. Prueba de riesgo | Pasó. 22 pruebas nuevas en verde; una falló en la primera corrida y está contada abajo | `spike/drone-freeflight.patch`, `spike/README.md` |
| 5. Este punto de control | Hecho | `cp/010-study.md` |

Todo está en `<salida>/`. La copia de trabajo de la prueba está en `<copia-de-trabajo>`.

**Veredicto del estudio:** abrir el carril, con dos condiciones (el dron que se vuela es `estimated` y el jet queda como meta bloqueada) y un cambio de expectativa (el género tiene mucha oferta y poca demanda demostrada; el hueco es la física comprobable y el navegador).

## Hallazgos para el PM

Los que cambian el plan, por orden:

1. **Choque de numeración.** `studies/002` ya es del carril E en `docs/PROCESS.md`. El estudio debería entrar como `docs/studies/003-drone-arena.md`. Lo dejé con el nombre pedido y el aviso arriba.
2. **El integrador del repositorio no se puede reutilizar tal cual.** `advance` de `packages/physics/src/flight/model.ts` es privado y está escrito para seis números en un plano. Se reutilizan `atmosphere`, `G0`, `DT`, el tipo `Evidence` y el patrón; el Runge-Kutta de 18 estados es nuevo.
3. **El rango de rpm.** La corrida estática de la hélice de 5 pulgadas que leí llega a 7440 rpm. El dron de la prueba se sostiene a 6036 rpm y a fondo gira a 10 202; con esa hélice, cualquier dron de más de 251 g se sostiene ya fuera de lo medido. Los drones que la NASA ensayó enteros son de 1.3 a 1.5 kg con rotores de unas 10 pulgadas. La clase validable y la clase divertida no son la misma.
4. **"Más batería, menos agilidad" es verdad para el viraje y casi falso para el alabeo.** De 0.45 a 3.0 A h el empuje sobre peso cae un 48 % y la aceleración de alabeo solo un 13 %. La estadística de agilidad de la interfaz tiene que ser el viraje.
5. **Los 3 minutos encajan con la física.** A fondo, las baterías pequeñas del modelo duran 114 y 215 s.
6. **El jet no puede entrar a una arena.** Vuela en un plano. Depende del escalón de alabeo y viraje de la decisión 0007.
7. **Los nombres "Drone Arena" y "Drone Zone" ya existen en Steam**, y el escalón 2 tal como lo imaginamos ya lo hace un juego (Droned) con una sola reseña.
8. **Tres archivos sin dueño** que el brief tiene que nombrar: `packages/physics/package.json`, `apps/web/vite.config.ts` y el `package.json` de la raíz. El parche toca los dos primeros, una línea cada uno.
9. **Permisos de la herramienta de lectura web.** Seis direcciones no cargaron porque pedían un permiso que nadie contestó. Cada intento fallido costó unos cinco minutos de reloj.

## La prueba de riesgo

### Qué se probó y con qué

Un cuerpo rígido con seis grados de libertad que representa un cuadricóptero sencillo, con hélice, motor, batería, controlador y modo asistido, en el paso fijo del repositorio. Y una página mínima de three.js. Detalle en `spike/README.md`.

El parche, contra `main`:

```
$ git diff main --stat
 apps/web/drone.html                            |  26 ++
 apps/web/scripts/drone-capture.mjs             |  74 ++++
 apps/web/src/drone/loop.ts                     |  86 +++++
 apps/web/src/drone/main.ts                     | 154 ++++++++
 apps/web/test/drone/loop.test.ts               |  82 +++++
 apps/web/vite.config.ts                        |   1 +
 packages/physics/package.json                  |   3 +-
 packages/physics/src/drone/design.ts           | 200 +++++++++++
 packages/physics/src/drone/index.ts            |   6 +
 packages/physics/src/drone/model.ts            | 265 ++++++++++++++
 packages/physics/src/drone/pilot.ts            |  66 ++++
 packages/physics/src/drone/propulsion.ts       | 242 +++++++++++++
 packages/physics/src/drone/vec.ts              |  84 +++++
 packages/physics/test/drone/freeflight.test.ts | 464 +++++++++++++++++++++++++
 14 files changed, 1752 insertions(+), 1 deletion(-)
$ sha256sum drone-freeflight.patch
c1c404f28491e7a6c5f41c067fcad54d478a1a10da767d997de9a342a8339a0a  drone-freeflight.patch
```

Para tener los archivos nuevos dentro de `git diff` usé `git add -N` en la copia de trabajo. No hay ningún commit.

### Antes de tocar nada

```
$ corepack pnpm install --frozen-lockfile
Done in 3s using pnpm v12.21.0
$ corepack pnpm test
 Test Files  19 passed (19)
      Tests  201 passed (201)
$ corepack pnpm typecheck
$ tsc -p packages/physics && tsc -p packages/validation && tsc -p apps/web
$ corepack pnpm lint
$ oxlint --deny-warnings packages apps
```

### Las pruebas del parche, con un solo comando

```
$ corepack pnpm exec vitest run packages/physics/test/drone apps/web/test/drone --silent=false
 RUN  v5.1.0 <copia-de-trabajo>
check 0: figures of the spike's drone at sea level {"mass_kg":0.16492857142857142,"hoverRpm":6035.8004912122415,"hoverInMeasuredRange":true,"maxRpm":10202.072206798653,"maxInMeasuredRange":false,"hoverPower_W":23.414915755756073,"hoverEndurance_s":822.0144885752331,"thrustToWeight":2.856978905977816,"maxClimbAcceleration_m_s2":18.21074218830735,"maxRollAcceleration_rad_s2":440.7869363536104,"maxTurnRate_rad_s":2.6245073457906836,"terminalSpeed_m_s":18.168136996931302,"topSpeedStaticBound_m_s":29.721721099739813,"figureOfMerit":0.3996213675702343,"evidence":"estimated"}
check 0: inertia [Ixx, Iyy, Izz] kg m^2 [
  0.00040770175744047623,
  0.0008021781428571429,
  0.00040770175744047623
] battery mass kg 0.04492857142857143
check 0: figure of merit of the propeller at rest 0.3996213675702343 from the definition 0.39962136757023414 CT half-band 0.046230350206965885 CP half-band 0.05694124813862194
check 1: hover speed rpm 6035.8004912122415 total thrust N 1.6173967749999998 weight N 1.6173967749999998 relative difference 0
check 1: drift after 20 s of open-loop hover, m 0 speed m/s 0
check 1: after 30 s closed loop: thrust/weight 1 vertical speed m/s -3.2135664903158027e-16 tilt deg 0 body rates rad/s 3.1652584495277965e-15
check 2: terminal speed m/s 18.168136996931302 speed after 12 s 18.168051044081366 largest error of v(t) over vt 6.013540487159808e-12 height fallen m 194.68714132680725 closed form 194.68714132694953
check 2: standard atmosphere: height after 60 s m 1802.1377734167131 speed m/s 19.86509107969379 local terminal speed 19.845084573772397
check 3: hover power W 23.414915755756073 per motor: A 1.3076345081088396 V 4.285393895763263 usable energy J 19247.399999999998
check 3: battery empty at s 822.0166666660834 energy balance s 822.0144885752331 difference s 0.0021780908502933016 minutes 13.700241476253886
check 3: 3 s after the battery is empty: height m 17.782118972246376 vertical speed m/s -16.77536296213507 rotor rpm 2.259460093748253e-40
check 3: battery size against endurance and agility {"capacity_Ah":0.45,"mass_kg":0.1437857142857143,"endurance_min":8.475226204908834,"thrustToWeight":3.2770811196735106,"climb_m_s2":22.330537562246228,"turnRate_deg_s":175.3502150284505,"rollAccel_rad_s2":450.7451863982772,"hoverRpm":5635.660166884227,"hoverMeasured":true}
check 3: battery size against endurance and agility {"capacity_Ah":0.85,"mass_kg":0.16492857142857142,"endurance_min":13.700241476253886,"thrustToWeight":2.856978905977816,"climb_m_s2":18.21074218830735,"turnRate_deg_s":150.37319421488792,"rollAccel_rad_s2":440.7869363536104,"hoverRpm":6035.8004912122415,"hoverMeasured":true}
check 3: battery size against endurance and agility {"capacity_Ah":1.5,"mass_kg":0.1992857142857143,"endurance_min":19.338703100701917,"thrustToWeight":2.3644316465601354,"climb_m_s2":13.380503606738948,"turnRate_deg_s":120.38574220026649,"rollAccel_rad_s2":425.51071999955747,"hoverRpm":6634.756846036302,"hoverMeasured":true}
check 3: battery size against endurance and agility {"capacity_Ah":2.2,"mass_kg":0.2362857142857143,"endurance_min":23.018514983391867,"thrustToWeight":1.9941850948920123,"climb_m_s2":9.749625260822752,"turnRate_deg_s":96.94295505494848,"rollAccel_rad_s2":410.20095799705155,"hoverRpm":7224.464478352168,"hoverMeasured":true}
check 3: battery size against endurance and agility {"capacity_Ah":3,"mass_kg":0.2785714285714286,"endurance_min":25.485739166011776,"thrustToWeight":1.691478024077635,"climb_m_s2":6.78108296482094,"turnRate_deg_s":76.65278141105856,"rollAccel_rad_s2":393.9998062858595,"hoverRpm":7844.318396469961,"hoverMeasured":false}
check 3: ideal drive train: battery mass over the rest at the longest hover 1.9999999999998903 endurance there, min 36.37348726558318 at ratio 1 33.411181487362725 at ratio 3 35.43790949575294
check 4: radius m 10.197162129779285 turn rate rad/s 0.9806649999999998 turns in 60 s 9.364660936032811 load factor 1.414213562373095
check 4: largest distance from the exact circle, m 1.2527768965981328e-9 height change m 0 speed change m/s -2.503242058082833e-11
check 4: largest |q| - 1 3.3306690738754696e-16 largest relative change of the mechanical energy 2.8256783952694933e-13
check 4: error after 20 s at 4 DT 4.9879631188650634e-8 at 2 DT 3.102791437666458e-9 at DT 1.9291215687954333e-10 observed order 4.006812167205516
check 4: closed-loop turn, 300 s: height between 119.89117932355782 and 119.99998128636783 m; final speed m/s 9.10217895815196 tilt deg 44.71099233040738 battery left 0.6614551977682089 largest |q| - 1 3.3306690738754696e-16
check 5: largest relative change of the angular momentum in 10 s 0.0000019773778500585904 bound from the order of the method 0.00005962018025834641 with twice the step 0.00003161302842769581 observed order 3.998858765508441
check 5: largest relative change of the rotational energy 4.811729299250497e-8 largest swing of the rate about the body's Y axis, rad/s 5.632915134662902 tumble rate rad/s 10.82081327812286
check 6: after 3 s: forward stick x m 26.281946455901924 right stick z m 26.281946455901924 climb stick y m 15.281440378174082 yaw stick: nose points to [ 0.9999619282743356, -8.020190718747616e-17, 0.008725938452255718 ]
check 6: half a second of right yaw: nose points to [ 0.4926873181864907, 1.6930918538096066e-18, 0.8702064160290958 ]
check 6: largest rotor speed rpm 10202.072206798653 needs V 7.400000000000004 of 7.4 and A 2.9930926440045056 of 12 inside the measured run: false
loop: end of an 8 s flight at 30 against 144 frames per second, apart by m 0.16772786185235936 at [ -16.756115733370482, 16.06530035938892, 40.38005395916024 ]
 Test Files  2 passed (2)
      Tests  22 passed (22)
   Start at  15:22:30
   Duration  2.23s (tests 87%, transform 10%, import 3%)
```

(De la salida solo quité las líneas en blanco y las cabeceras `stdout | archivo > prueba` que vitest pone delante de cada línea impresa.)

### Todo el repositorio, con el parche

En la copia de trabajo:

```
$ corepack pnpm test
 Test Files  21 passed (21)
      Tests  223 passed (223)
   Duration  14.65s (tests 86%, import 11%, transform 2%, worker 1%)
$ corepack pnpm typecheck
$ tsc -p packages/physics && tsc -p packages/validation && tsc -p apps/web
$ corepack pnpm lint
$ oxlint --deny-warnings packages apps
$ corepack pnpm validate > /dev/null; git diff --exit-code --stat -- packages/validation/report/
(sin salida: el informe no cambia)
$ corepack pnpm --filter @jet-workshop/web build
[WARN] Unsupported engine for <copia-de-trabajo>: wanted: {"node":">=24"} (current: {"node":"22.23.5"})
dist/drone.html                                     1.65 kB │ gzip:   0.90 kB
dist/assets/drone-CJr_1QP9.js                      13.00 kB │ gzip:   5.47 kB
dist/assets/three.module-DFV6KwGu.js              560.74 kB │ gzip: 141.10 kB
✓ built in 1.07s
```

Las 201 pruebas que había pasan sin haberlas tocado: el parche no cambia ningún archivo de prueba existente (ver el `--stat`).

Y el parche aplicado sobre un clon limpio de `main`, que es lo que haría el PM:

```
$ git clone <clon> /tmp/jw-verify && cd /tmp/jw-verify
$ git apply --check drone-freeflight.patch && git apply drone-freeflight.patch
$ corepack pnpm install --frozen-lockfile
Done in 207ms using pnpm v12.21.0
$ corepack pnpm test
 Test Files  21 passed (21)
      Tests  223 passed (223)
$ corepack pnpm typecheck
$ tsc -p packages/physics && tsc -p packages/validation && tsc -p apps/web
$ corepack pnpm lint
$ oxlint --deny-warnings packages apps
$ git diff --stat -- pnpm-lock.yaml
(sin salida: no se añade ningún paquete)
```

### El fallo de la primera corrida

La primera vez que corrieron las 18 pruebas de física, falló una:

```
 FAIL  packages/physics/test/drone/freeflight.test.ts > check 5: free rotation conserves what it must > keeps the angular momentum in world axes and the rotational energy of a tumbling, unpowered body
AssertionError: expected 0.0000019773778500585904 to be less than 0.000001
 Test Files  1 failed (1)
      Tests  1 failed | 17 passed (18)
```

El límite de 1e-6 lo había escrito como número redondo, sin el orden del método detrás. Lo cambié después de ver el resultado, así que es **`post hoc`**, y así está marcado en la prueba. Ahora el límite es la cota de un método de cuarto orden, `(ω·dt)⁴·ω·t / 120` = 5.96e-5 para un volteo de 10.8 rad/s durante 10 s, y la prueba comprueba además que partir el paso por dos divide el error por unas 16 (orden observado 3.999). No toqué el modelo ni ninguna constante física.

Otras dos cosas cambiaron después de la primera corrida, sin que fallara ninguna prueba, y las cuento igual:

- **La cifra de "aceleración de alabeo"** estaba mal definida (mantenía el empuje total igual al peso, y por eso subía con el peso). Ahora es dos rotores a fondo y dos parados. A la vez añadí el viraje máximo, que es lo que de verdad cae con el peso. La prueba de batería contra agilidad se reescribió para exigir las dos cosas.
- **La prueba del bucle a distintas cadencias** se simplificó: su primera versión cambiaba las palancas justo en un límite de fotograma, y la diferencia a 30 fotogramas por segundo salía 0 por casualidad. Ahora los cambios caen a mitad de fotograma, y la diferencia es de 0.17 m.

El lint falló una vez (`new Array(n)`, dos avisos de oxlint) y se corrigió con `Array.from`.

### La página, en un navegador sin pantalla

La descarga del Chromium de Playwright está bloqueada en este entorno (`cdn.playwright.dev`, HTTP 403). Usé el Chrome que ya estaba instalado, pasándole su ruta al guion:

```
$ node apps/web/scripts/drone-capture.mjs <salida>/spike /usr/bin/google-chrome
{
  "url": "http://localhost:4179/drone.html",
  "webgl2": true,
  "renderer": "ANGLE (Mesa, Vulkan 1.4.335 (llvmpipe (LLVM 20.1.2 256 bits) (0x00000000)), llvmpipe)",
  "wall_s": 7.021,
  "stepsBefore": 99,
  "stepsAfter": 937,
  "modelSeconds": 6.983333333333333,
  "hudFlying": "speed        19 km/h\nheight     15.1 m\nbattery      99 %\npower        31 W\nthrust     1.28 x weight\nrotor      6858 rpm (inside the propeller's measured run)\n\ndesign    165 g · hover 13.7 min · thrust 2.86 x weight · all estimated\n",
  "hudAfter": "speed        12 km/h\nheight     15.1 m\nbattery      99 %\npower        23 W\nthrust     1.00 x weight\nrotor      6040 rpm (inside the propeller's measured run)\n\ndesign    165 g · hover 13.7 min · thrust 2.86 x weight · all estimated\n",
  "console": [
    "warning: [.WebGL-0x2afc0034a600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels",
    "warning: [.WebGL-0x2afc0034a600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels",
    "warning: [.WebGL-0x2afc0034a600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels",
    "warning: [.WebGL-0x2afc0034a600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels (this message will no longer repeat)"
  ]
}
```

Lo que dice: WebGL 2 disponible, dibujado por software (llvmpipe). En 7.02 s de reloj el modelo avanzó 838 pasos, 6.98 s: tiempo real. Con `W` subió a 15 m; con flecha arriba y `D` voló a 19 km/h con el empuje a 1.28 veces el peso; al soltar, volvió a 1.00. Los cuatro avisos de consola son del controlador de vídeo al leer la imagen para la captura, los mismos que anota el punto de control 008.

Miré la captura `spike/drone-spike-flying.png`: se ve el dron inclinado, con sus cuatro discos, sobre la cuadrícula, con cuatro postes y las lecturas. Es una caja: no pretende alcanzar ninguna vara visual.

### Coste del paso

```
$ corepack pnpm exec tsx /tmp/bench.ts        (200 000 pasos con el modo asistido, tras 20 000 de calentamiento)
{"steps":200000,"ms":2264,"us_per_step":11.321840944999998,"drones_at_120Hz_in_10pct_of_a_core":73}
```

Una sola corrida, en esta máquina, con Node 22.23.5. Sirve como orden de magnitud.

### Cifras de diseño usadas en el estudio

```
$ corepack pnpm exec tsx /tmp/nums.ts
{"ah":0.45,"mass_g":144,"hover_min":8.5,"fullPower_W":89.6,"fullPower_s":114,"TW":3.28,"turn_deg_s":175,"minRadius_m_at_10":3.3,"top_bound":30,"hoverRpm":5636,"inRange":true}
{"ah":0.85,"mass_g":165,"hover_min":13.7,"fullPower_W":89.6,"fullPower_s":215,"TW":2.86,"turn_deg_s":150,"minRadius_m_at_10":3.8,"top_bound":29.7,"hoverRpm":6036,"inRange":true}
{"ah":1.5,"mass_g":199,"hover_min":19.3,"fullPower_W":89.6,"fullPower_s":379,"TW":2.36,"turn_deg_s":120,"minRadius_m_at_10":4.8,"top_bound":29.2,"hoverRpm":6635,"inRange":true}
{"ah":2.2,"mass_g":236,"hover_min":23,"fullPower_W":89.6,"fullPower_s":556,"TW":1.99,"turn_deg_s":97,"minRadius_m_at_10":5.9,"top_bound":28.6,"hoverRpm":7224,"inRange":true}
{"ah":3,"mass_g":279,"hover_min":25.5,"fullPower_W":89.6,"fullPower_s":758,"TW":1.69,"turn_deg_s":77,"minRadius_m_at_10":7.5,"top_bound":27.6,"hoverRpm":7844,"inRange":false}
mass that hovers at 7440 rpm, g: 251 rho 1.225000018124288
```

Los dos guiones de `/tmp` (`bench.ts` y `nums.ts`) no están en el parche: solo llaman a funciones del parche. Las columnas `fullPower_W`, `fullPower_s` y `minRadius_m_at_10` las calcula el guion, no `figures()`; el brief pide que entren en `figures()` con su prueba.

## Qué verifiqué yo y qué no

**Verificado por mí, con salida pegada arriba:**

- Las 201 pruebas de `main` antes del parche; las 223 después; tipos, lint, informe de validación sin cambios y compilación.
- Que el parche se aplica a un clon limpio y que allí pasa todo.
- Que la página carga, dibuja con WebGL 2 y vuela a tiempo real con el teclado, en un Chrome sin pantalla.
- Las licencias de 22 repositorios, leyendo el archivo de licencia de cada uno en `raw.githubusercontent.com`. Otros tres no tienen archivo de licencia donde lo busqué.
- Que `<clon>` no cambió (`git status --short` vacío).

**Verificado solo a través de una herramienta que resume páginas** (un modelo pequeño lee la página, a menudo una copia guardada, y me devuelve un resumen): todo lo que el estudio marca como **fuente**. Incluye las 13 filas de la corrida de UIUC que usa el parche. Ninguna cifra tuvo una segunda lectura.

**No verificado:**

- Que el modelo se parezca a un dron real. No hay ninguna comparación con medidas.
- Cómo se siente la página con una persona a los mandos, y el mando de juego: el código del mando no se ejecutó nunca.
- El rendimiento con una GPU.
- Node 24: aquí solo había 22.23.5. pnpm avisa y sigue.
- `pnpm check:browser` y `pnpm check:flight3d` no se corrieron. El parche no toca sus páginas.
- Lo que el estudio lista en su sección 9 como sin verificar.

## Lo `estimated` y lo `UNVERIFIED` del parche

Todo lo que calcula el parche es `estimated`. Lo único con una medida detrás son los coeficientes de la hélice, y con reservas. Los ocho marcadores `// UNVERIFIED`:

| Archivo | Qué | Por qué |
| --- | --- | --- |
| `drone/propulsion.ts` | Las 13 filas de la DA4002 5×3.75 | Una sola lectura, por herramienta. Hay que descargar el archivo y comprobar cada dígito |
| `drone/propulsion.ts` | Diámetro de la hélice, 5 pulgadas | Es el nominal. La base de datos calcula sus coeficientes con el diámetro real, que no leí |
| `drone/propulsion.ts` | Motor: 1500 rpm/V, 0.2 Ω, 0.4 A, 12 A, 12 g | Inventado, de un orden creíble. No es ningún producto |
| `drone/propulsion.ts` | 140 W h/kg y 85 % utilizable | De Dai y otros (arXiv:1809.02472), leído por herramienta |
| `drone/propulsion.ts` | 3.7 V por celda | La cifra habitual; sin fuente |
| `drone/design.ts` | Bastidor de 60 g, área de resistencia de 0.008 m², electrónica de 1 W | Sin fuente. Fijan la escala de la prueba |
| `drone/design.ts` | Constante de tiempo del rotor, 0.03 s | Sin fuente |
| `drone/design.ts` | El cuerpo como caja maciza de 0.6 × 0.25 × 0.6 brazos | Suposición para la inercia |

Sin marcador, pero declarados en el código como propiedades del mando y no del aparato: las ganancias del controlador (25 y 8 s⁻¹) y los límites del modo asistido (40° de inclinación, 6 m/s de subida, 120 °/s de guiñada). Los puse yo, a ojo, una sola vez, antes de la primera corrida.

## Registro de contaminación

Para el banco de validación que propone el brief. Lo que esta sesión vio de datos que podrían reservarse:

- **Del artículo de la NASA de 2016** (Russell, Jung, Willink y Glasner), por el resumen de la herramienta: figura de mérito máxima del Iris+ de 0.72 a 8000 rpm; la del rotor del Phantom, 0.58 a 2500 rpm y 0.67 a 6500 rpm; carga hacia abajo en sostenido de un 5 % (SUI Endurance) a un 15 % (DAx8); eficiencia de motor y variador entre el 50 y el 77 %, y del 72 al 78 % en el SOLO; las rpm de base de los cinco aparatos. No vi fuerzas en túnel.
- **De UIUC:** la corrida estática completa de la DA4002 5×3.75. Ninguna corrida de túnel con avance. De las demás hélices, solo nombres de archivo y rpm de cada corrida.
- **De NeuroBEM:** masa, inercia y formato. Ningún vuelo.
- **No ajusté nada con ninguna de estas cifras.** El modelo no tiene ni carga hacia abajo ni eficiencia de variador.
- **No abrí** `packages/validation/data/heldout/`, `tools/digitize/heldout/` ni `studies/002-engine-cycle/`. La prueba `packages/validation/test/heldout.test.ts` corrió dentro de `pnpm test`, como en el CI; no leí ni su salida ni sus datos.

## Supuestos

Trabajé sin poder preguntar. Los que tomé:

1. Que el 009 de los briefs está reservado para otra cosa, y por eso se pidió el 010. No encontré ningún 009 en `main`.
2. Que "dron sencillo" es un cuadricóptero en X. No probé otras configuraciones.
3. Que la prueba de riesgo podía vivir en `packages/physics/src/drone/` y añadir el export `./drone`, aunque `packages/physics/package.json` no es de ningún carril. Es una línea, y el brief la nombra.
4. Que no hacía falta Notion ni otros conectores: todo salió del repositorio y de la web.
5. Que el estudio podía proponer una partición de datos reservados sin fijar umbrales, y dejarlos para el prerregistro.
6. Que las cifras de reseñas de Steam valen como señal de tracción, a falta de otra.

## Memoria del dueño

Usé, de la memoria de su cuenta, tres cosas: su descripción del producto (pelea inmediata, derribos y jets), su reglamento de briefs y de modelos, y el skill `build-brief` para la forma del brief. Nada de ahí cambió el alcance. La recomendación de modelo del brief sigue su reglamento y el precedente del brief 008.

## Tickets

Lo que salió de alcance y no se tocó:

- Renumerar el estudio a 003 al entrarlo al repositorio.
- Descargar a `.cache/` los archivos de UIUC, con un guion, y comprobar las 13 filas del parche.
- Conseguir las tablas del informe NASA/TM-2018-219758, o confirmar que solo hay figuras.
- Confirmar la licencia y la descarga de NeuroBEM.
- Preguntar a UIUC por la redistribución de filas de datos de hélices en un repositorio público.
- Leer Mahony, Kumar y Corke (2012) y contrastar las ecuaciones del parche una a una.
- Una fuente abierta para la figura de mérito y la potencia inducida ideal.
- Constantes de un motor real, con medidas de banco.
- Probar si la misma partida da el mismo resultado en Chrome, Firefox y Safari.
- El carril de alabeo y viraje del jet (decisión 0007, punto 3), que desbloquea ala fija y jets en la arena.
- Precios de alojamiento para el escalón 2.
- Abrir la ficha de Liftoff y la de Crossout en Wikipedia.
- Dos errores antiguos de SVG en la consola de la lección, que ya anotó el punto de control 008: siguen sin mirar.

## Uso y tiempo

Una sola sesión (Fable 5.2), sin subagentes. El reloj del contenedor marca de las 14:47 a las 15:40, aproximadamente; aparte hubo al menos tres esperas de unos cinco minutos por permisos de lectura web que caducaron, que ese reloj no parece contar. No tengo la cuenta de tokens de la sesión.

| Fase | Qué |
| --- | --- |
| Lectura del repositorio | `CLAUDE.md`, `PROCESS.md`, `REVIEW.md`, siete decisiones, brief y punto de control 008, `packages/physics/src/flight/`, la vista 3D |
| Investigación | Unas 25 búsquedas y 75 lecturas de páginas (cuenta aproximada) |
| Prueba de riesgo | Modelo, 22 pruebas, página y captura |
| Documentos | Estudio, decisión, brief y este punto de control |

## Entorno

Linux, Node 22.23.5 (el repositorio pide 24 o más), pnpm 12.21.0 por Corepack, vitest 5.1.0, TypeScript 7.0.2, three 0.187.0, vite 8.3.8, Playwright 1.58.2 con Google Chrome for Testing 158.0.8127.107 ya instalado. Sin GPU: WebGL por llvmpipe. El shell solo llega a registros de paquetes y a GitHub.

## Siguiente

1. El dueño lee el veredicto y las ocho preguntas de la sección 9 del estudio.
2. Si abre el carril: el PM revisa la decisión 0008 y el brief 010, renumera el estudio, coloca el parche donde el brief lo nombra y añade el carril G a la tabla de `docs/PROCESS.md`.
3. La primera compuerta del brief es de manejo y llega pronto: es el riesgo que queda.

## Abierto

- Las ocho preguntas para el dueño.
- Si el PM quiere que la prueba de riesgo entre al repositorio como primer commit del carril, o que la sesión constructora la rehaga leyendo el parche.
