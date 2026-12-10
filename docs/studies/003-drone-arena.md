# Estudio 003 · Arena de drones contra bots

Carril de estudio, sin construcción. Fecha: 10 de diciembre de 2026. Repositorio leído: `main` en c9c9cd2. Punto de control: `cp/010-study.md`. Prueba de riesgo: `003-drone-arena/spike-README.md`. Borradores que salen de aquí: `decisions/0008-drone-arena.md` y `briefs/010-drone-arena-bots.md`.

**Numeración.** El estudio se escribió como `002-drone-arena`; entró al repositorio como 003 porque el 002 de los estudios es del carril E. La prueba de riesgo (parche contra `main` en c9c9cd2, su README, dos capturas y el informe) está en `docs/studies/003-drone-arena/`.

**Cómo leer las cifras.** Cada afirmación lleva una de estas marcas:

- `spike`: la calculó el código de la prueba de riesgo y su salida está pegada en el punto de control. Es cálculo de un modelo `estimated`, no una medida.
- **fuente**: la dice una página enlazada. Todas las páginas se leyeron con una herramienta que devuelve un resumen hecho por un modelo pequeño, casi siempre sobre una copia guardada con su fecha. Ninguna cifra de una fuente se comprobó con una segunda lectura. Lo que se use para construir hay que volver a leerlo en el original.
- **juicio**: opinión de quien escribe.
- **sin verificar**: lo sé de memoria o lo deduje y no encontré o no pude abrir una fuente. La lista completa está en la sección 9.

## 1. Veredicto

**Abrir el carril, con dos condiciones y un cambio de expectativa.**

1. **El riesgo técnico mayor está resuelto en pequeño.** Un cuerpo rígido con seis grados de libertad, rotores, motor, batería y controlador de vuelo corre en el bucle del repositorio (paso fijo de 1/120 s, cuarto orden, `step` puro): 22 pruebas nuevas contra resultados conocidos, las 201 que había sin tocar, y una página que vuela una caja en un navegador sin pantalla a tiempo real (`spike`).
2. **La promesa "las estadísticas salen de la física" se sostiene y da un juego.** Con las mismas piezas y solo cambiando la batería de 0.45 a 3.0 A h, la autonomía en sostenido pasa de 8.5 a 25.5 min y el empuje sobre peso de 3.28 a 1.69 (`spike`). A plena potencia la batería pequeña dura 114 s y la mediana 215 s: una partida de 3 minutos cae justo donde la batería decide (`spike`).
3. **Condición 1: el dron validable no es el de carreras.** Las medidas públicas que permiten comparar un dron entero con el modelo son de aparatos de 1.3 a 5.8 kg con rotores de 9.4 a 15 pulgadas ([NASA Ames, 2016](https://rotorcraft.arc.nasa.gov/Publications/files/72-2016-374.pdf)). El dron pequeño y nervioso que pide una arena gira más rápido de lo que cubren las corridas de hélice que leí. Hay que decidir qué se promete: un dron mediano `validated` o uno pequeño `estimated`. La propuesta es volar el pequeño y decir en pantalla que es estimado, con el mediano como banco de validación (sección 4).
4. **Condición 2: "hasta llegar a los jets" depende de física que no existe.** El jet del repositorio vuela en un plano vertical y no puede girar (decisión 0007, punto 3). No puede entrar a una arena hasta que exista el escalón de alabeo y viraje. El escalón 1 puede prometer drones y dejar el jet como meta visible y bloqueada.
5. **Cambio de expectativa: el hueco no es "pelea de drones".** Ese sitio está ocupado y con poca tracción: hay al menos siete juegos de combate de drones en Steam, dos con el nombre que usamos como etiqueta ("Drone Arena" y "Drone Zone"), y la mayoría tiene entre 0 y 20 reseñas (sección 7). El hueco que queda es otro: **ninguno deriva las estadísticas de piezas con física comprobable ni dice qué es medido y qué estimado**, y ninguno de los que abrí se juega en el navegador sin instalar.

## 2. Qué se preguntó y cómo se trabajó

Las siete preguntas del encargo: modelo de vuelo, datos para validar, formato de arena y bots, reutilización del repositorio, comparables y plataforma, coste de los escalones 2 y 3, y riesgos.

Se leyó `CLAUDE.md`, `docs/PROCESS.md`, `REVIEW.md`, las siete decisiones, el brief y el punto de control 008, y la estructura de `packages/` y `apps/`. No se abrió nada de `packages/validation/data/heldout/`, de `tools/digitize/heldout/` ni de `studies/002-engine-cycle/` (reglas de evidencia 4 de `docs/PROCESS.md` y decisión 0006).

**Lo acordado que este estudio da por fijo:** tres escalones (bots; diseños ajenos pilotados por la máquina; PvP en vivo solo si lo anterior engancha); estadísticas que salen de la física; armas como mecánica de juego genérica.

**Frontera, igual que la decisión 0005 (punto 5):** el juego modela vuelo, energía, estructura y reglas. Quedan fuera, siempre: diseño de armas reales, guiado, cabezas de guerra, contramedidas y cómo burlar defensas. En este estudio "derribar" es una regla de juego: un marcador de corto alcance con puntos de impacto, como el láser de un juego de etiqueta. **Juicio:** conviene vestirlo como una liga deportiva inventada, no como un conflicto real. Es coherente con el campo de pruebas inventado de la decisión 0007, y además los portales de juegos web y un repositorio público lo aceptan mejor.

## 3. Modelo de vuelo

### 3.1 Qué se vuela, y en qué orden

**Primero multirrotor. Después ala fija, como puente hacia los jets.** Razones:

- **Pelea inmediata en poco espacio.** Un multirrotor se sostiene quieto, aparece en el aire y gira en un radio de 3 a 8 m a 10 m/s (`spike`). Un ala fija no se sostiene quieta, necesita una arena mucho mayor y un teclado la vuela mal.
- **La historia de diseño es la que pidió el dueño.** Batería, motor, hélice y estructura forman una cadena corta en la que cada pieza pesa y cada vatio sale de algún sitio.
- **Hay medidas públicas** de hélices, de drones enteros y de vuelos (sección 4).
- **El ala fija comparte física con el jet.** Para girar hace falta alabeo, que es justo el escalón pendiente de la decisión 0007. Construirlo una vez sirve para el dron de ala fija y para el jet. **Juicio:** por eso el orden sensato es arena de multirrotores (brief 010), después el modelo con viraje (que desbloquea ala fija y jets), después jets en la arena.

### 3.2 Las ecuaciones

Es el modelo estándar de la literatura de multirrotores: cuerpo rígido, empuje y par de cada rotor proporcionales al cuadrado de su velocidad, y un mezclador que reparte empuje y pares entre los rotores. La referencia de cabecera es el tutorial de [Mahony, Kumar y Corke, IEEE Robotics & Automation Magazine 19(3), 2012](https://researchportalplus.anu.edu.au/en/publications/multirotor-aerial-vehicles-modeling-estimation-and-control-of-qua/) (de esa página solo confirmé la ficha y que es un tutorial de modelado, estimación y control; las ecuaciones de abajo son las del `spike`, **sin verificar** línea a línea contra el artículo).

```
m dv/dt     = R(q)·[0, ΣT_i, 0] − ½ ρ CdA |v_aire| v_aire − m g [0, 1, 0]
dp/dt       = v
dq/dt       = ½ q ⊗ (ω, 0)
I dω/dt     = τ − ω × (I ω),      τ = [ −Σ z_i T_i,  Σ s_i Q_i,  Σ x_i T_i ]
dn_i/dt     = (n_i,pedida − n_i) / τ_rotor
dE/dt       = Σ V_i I_i + electrónica
```

Las piezas, cada una con su fuente:

| Pieza | Relación | Fuente |
| --- | --- | --- |
| Hélice | `T = CT ρ n² D⁴`, `P = CP ρ n³ D⁵`, `Q = P/(2πn)`, con `n` en vueltas por segundo | Son los coeficientes en que publica la [base de datos de hélices de UIUC](https://m-selig.ae.illinois.edu/props/volume-2/propDB-volume-2.html) (empuje y potencia frente al avance, y corridas estáticas frente a las rpm). La misma forma, con las rpm entre 60, en [Dai, Quan, Ren y Cai, arXiv:1809.02472](https://arxiv.org/pdf/1809.02472) |
| Motor | `Q = (i − i0)/Kv`, `Ω = (v − iR)·Kv`, con Kv en rad/s por voltio | [Nota "DC Motor / Propeller Matching", 3 de marzo de 2005, MIT (QPROP)](https://web.mit.edu/drela/Public/web/qprop/motorprop.pdf), ecuaciones 1 y 2. La página no nombra al autor |
| Batería | Energía = tensión × capacidad; masa = energía / energía específica; se usa el 85 % | [Dai y otros](https://arxiv.org/pdf/1809.02472): 140 W h/kg para LiPo y "15 % de capacidad restante" |
| Sostenido | Empuje por rotor = peso / número de rotores | Ídem, y prueba 1 del `spike` |
| Resistencia del cuerpo | `½ ρ CdA V²`, igual en todas las direcciones | Simplificación declarada del `spike`. `CdA` es `estimated` |
| Resistencia de rotor | Fuerza proporcional a la velocidad, en el plano del rotor | [Faessler, Franchi y Scaramuzza, arXiv:1712.02402](https://arxiv.org/abs/1712.02402v3) usan un modelo lineal de resistencia de rotor e identifican sus coeficientes con vuelos. **No está en el `spike`** |

El controlador de vuelo es parte del modelo, no adorno: un multirrotor no se puede volar sin él. En el `spike` es un lazo de velocidades angulares (ganancia 25 s⁻¹) y encima uno de actitud (8 s⁻¹). Son propiedades del mando, no del aparato, como `PITCH_RATE_LIMIT` en `packages/physics/src/flight/model.ts`.

### 3.3 Lo que toca el jugador

Pocas decisiones, como en el motor de la decisión 0006. **Juicio** sobre cuáles:

| Decisión | Qué cambia en el modelo | De dónde saldría el dato |
| --- | --- | --- |
| Batería: celdas en serie y capacidad | Tensión (velocidad máxima de rotor), energía y masa | Energía específica: `report text` de una fuente; curvas de descarga, sin medidas encontradas (sección 4) |
| Motor: constante Kv y tamaño | Corriente y tensión para cada par, corriente máxima, masa | Hojas de fabricante o banco comunitario: `estimated` hasta tener medidas propias |
| Hélice: diámetro y paso, de una lista | `CT` y `CP`, masa | Filas medidas de UIUC, sin interpolar: la lista de hélices es la lista de hélices medidas |
| Bastidor: largo de brazo y robustez | Inercia, masa, área de resistencia y cuánto golpe aguanta | `estimated` |
| Módulo de juego (el marcador) | Solo su masa y su consumo eléctrico | Regla de juego, declarada |

Lo que el jugador **no** toca: ganancias del controlador, constantes de tiempo y coeficientes. Tocar eso sería afinar un simulador, no diseñar un dron.

### 3.4 De las piezas a las estadísticas

Ninguna estadística es una tabla. Todas están en `figures()` del `spike` (`packages/physics/src/drone/design.ts`) y tienen prueba.

| Estadística en pantalla | Cómo sale | Dron de la prueba (`spike`) |
| --- | --- | --- |
| Masa | Suma de piezas; la batería pesa energía / energía específica | 165 g |
| Rpm de sostenido | La velocidad a la que cuatro hélices dan el peso | 6036 rpm |
| Potencia en sostenido | Par de la hélice → corriente y tensión del motor → vatios, más la electrónica | 23.4 W |
| Autonomía en sostenido | Energía útil / potencia en sostenido | 13.7 min |
| Autonomía a fondo | Energía útil / potencia con los rotores a su velocidad máxima | 215 s |
| Empuje sobre peso | Velocidad máxima de rotor (límite de tensión o de corriente) → empuje máximo / peso | 2.86 |
| Aceleración vertical máxima | (Empuje máximo − peso) / masa | 18.2 m/s² |
| Viraje más cerrado | Factor de carga = empuje sobre peso: radio `V²/(g·sqrt(n²−1))` | 3.8 m a 10 m/s, 150 °/s |
| Aceleración de alabeo | Par de dos rotores a fondo / inercia | 441 rad/s² |
| Velocidad de caída | `sqrt(2 m g / (ρ CdA))` | 18.2 m/s |
| Velocidad máxima | Empuje horizontal sobrante contra la resistencia. **Cota superior**: usa empuje estático | ≤ 29.7 m/s |
| Figura de mérito de la hélice | Potencia inducida ideal / potencia en el eje | 0.40 |

**Hallazgo del `spike` sobre "más batería, menos agilidad".** Es verdad para la agilidad de trayectoria y casi falso para la de giro. Con la batería de 0.45 a 3.0 A h, el empuje sobre peso cae un 48 % y el viraje sostenido pasa de 175 a 77 °/s, pero la aceleración de alabeo solo baja un 13 % (de 451 a 394 rad/s²), porque la batería va en el centro y casi no añade inercia. La estadística "agilidad" de la interfaz debe ser el viraje, no la velocidad de alabeo. Una primera versión de esa cifra en el `spike` incluso subía con el peso; estaba mal definida y se corrigió antes de escribir esto.

**Fallos por causa física**, en el espíritu de la decisión 0005. Todos son calculables con lo que ya hay en el `spike`: no despega (empuje sobre peso menor que 1); cae con la batería vacía (probado: a los 3 s de vaciarse baja a 16.8 m/s); el motor pide más corriente de la que aguanta (hélice grande con motor pequeño); el rotor no llega a las rpm que pide el mando porque la batería no da más tensión.

### 3.5 Lo que el modelo no tiene, y en qué orden añadirlo

**Juicio**, ordenado por cuánto cambia el juego por unidad de trabajo:

1. **Empuje que cae con la velocidad de avance.** Sin eso la velocidad máxima es una cota. Los datos existen: las corridas de túnel de UIUC dan `CT` y `CP` frente al avance. Es lo primero.
2. **Batería que se viene abajo.** La tensión cae con la carga y con la descarga, y con ella el empuje máximo al final de la partida. Es jugable ("sin pegada al final") pero no encontré curvas de descarga medidas de packs LiPo de este tamaño.
3. **Resistencia de rotor proporcional a la velocidad** (Faessler y otros). Cambia el manejo a alta velocidad.
4. **Choques.** No son aerodinámica: son reglas de juego con un umbral de velocidad de contacto, como el suelo de la página del `spike`.
5. Par giroscópico de los rotores, batimiento, efecto suelo, par de aceleración del rotor: no para el escalón 1.

### 3.6 Lo que probó la prueba de riesgo

Detalle y salida real en `spike/README.md` y `cp/010-study.md`. En una línea por pregunta:

- **¿Se integra bien la actitud libre?** Sí: 9.4 vueltas de un giro a 45° en 60 s a 1.3e-9 m del círculo exacto, orden observado 4.007, norma del cuaternión a 3e-16.
- **¿Aguanta el paso de 1/120 s lo más rígido del sistema** (rotor de 30 ms y lazo de 25 s⁻¹)? Sí: 300 s de giro duro con viento, altura dentro de 0.11 m.
- **¿Cuadra la energía?** Sí: la batería se vacía a los 822.017 s frente a 822.014 s del balance.
- **¿Depende de los fotogramas?** No: idéntico bit a bit a 144 y 240 fotogramas por segundo.
- **¿Cuesta?** 11.3 µs por paso en Node 22: decenas de drones sobran.
- **¿Lo dibuja three.js sin convertir nada?** Sí: los ejes son los de `view3d/pose.ts`.

Lo que **no** probó: que el modelo se parezca a un dron real, cómo se siente con una persona a los mandos, ni el rendimiento con GPU.

## 4. Datos medidos y criterio de validación

### 4.1 Inventario

| Dato | Qué mide | Rango | Acceso y condiciones | Para qué sirve |
| --- | --- | --- | --- | --- |
| [UIUC, hélices, vol. 1](https://m-selig.ae.illinois.edu/props/volume-1/propDB-volume-1.html) | `CT` y `CP` frente al avance a rpm fijas, y corridas estáticas | "Casi 140" hélices de aeromodelo; en lo que cargó, de 7 a 19 pulgadas. APC Slow Flyer 10×4.7 corrida entre 4014 y 6513 rpm | Archivos de texto. Sin licencia ni condiciones en la página; solo "© UIUC Applied Aerodynamics Group". Citar Brandt y Selig, AIAA 2011-1255 | Hélices de dron mediano, con avance |
| [UIUC, vol. 2](https://m-selig.ae.illinois.edu/props/volume-2/propDB-volume-2.html) | Ídem | "Casi 70" hélices pequeñas, de 1.85 a 9 pulgadas, incluida la de un Crazyflie | Ídem. Citar Deters, Ananda y Selig, AIAA 2014-2151 | Hélices de dron pequeño; es la del `spike` |
| [UIUC, vol. 3](https://m-selig.ae.illinois.edu/props/volume-3/propDB-volume-3.html) y [vol. 4](https://m-selig.ae.illinois.edu/props/volume-4/propDB-volume-4.html) | Ídem | 40 hélices plegables Aero-Naut de 9 a 16 pulgadas; 17 APC Thin Electric de 12 a 21 pulgadas | Ídem | Ala fija y drones grandes |
| [NASA Ames, ensayo de multicópteros, 2015 y 2017](https://rotorcraft.arc.nasa.gov/Research/Programs/UAS_Performance_Test.html) y [artículo de 2016](https://rotorcraft.arc.nasa.gov/Publications/files/72-2016-374.pdf) | Fuerzas y momentos de drones enteros, potencia eléctrica, empuje frente a rpm en sostenido | 3DR SOLO, 3DR Iris+, DJI Phantom 3, SUI Endurance y un octocóptero: de 2.8 a 12.8 lb, rotores de 9.4 a 15 pulgadas. Túnel a 20 y 40 pies/s (algunas a 60 y 80), cabeceo de −40° a +40°, rpm al 80–120 % | La página dice que los datos de 2015 son públicos y cita el informe NASA/TM-2018-219758. **No encontré el enlace de descarga** de las tablas | Lo único que encontré para validar un dron entero |
| [NeuroBEM, Universidad de Zúrich](https://rpg.ifi.uzh.ch/neuro_bem/Readme.html) ([artículo](https://arxiv.org/abs/2106.08015)) | 1 h 15 min de vuelo ágil de un cuadricóptero de 0.772 kg a 400 Hz: pose, velocidades, aceleraciones, rpm de cada motor y tensión de batería | Hasta unos 18 m/s | CSV. La página leída no da licencia ni enlace de descarga | Validar la dinámica: de las rpm medidas a las aceleraciones medidas |
| [Base de datos de Tyto Robotics](https://database.tytorobotics.com/) ([cómo se usa](https://tytorobotics.com/blogs/articles/how-to-use-the-database-for-drone-motors-propellers-and-escs)) | Empuje, par, rpm, tensión, corriente y eficiencias en banco | "Más de 900 sistemas", 71 motores y 115 hélices, a mayo de 2023 | Lo sube cualquiera con un banco de la marca. No vi exportación a CSV ni condiciones de reutilización | Orden de magnitud de motores. No es dato de laboratorio |
| [IEEE DataPort, banco estático BLDC](https://ieee-dataport.org/documents/bldc-motor-propeller-static-thrust-dataset-uav-thrust-and-torque-prediction) | Señal de mando, empuje, par, tensión, corriente y rpm | 105 muestras, hélices de 8 y 10 pulgadas | CC BY 4.0, pero pide suscripción. La ficha da como fecha de creación el 7 de diciembre de 2026 | Marginal |
| [NASA, envejecimiento de baterías de ion-litio](https://data.nasa.gov/dataset/li-ion-battery-aging-datasets) | Tensión, corriente y temperatura en carga y descarga | Celdas 18650 de 2 A h | Público; "licencia no especificada"; la ficha no enlaza los archivos | Forma de una curva de descarga. No son packs LiPo de dron |
| [Traub, The Aeronautical Journal 117, 2013](https://www.cambridge.org/core/journals/aeronautical-journal/article/validation-of-endurance-estimates-for-battery-powered-uavs/F0D23A70BA2389B78EB2FC51067B9ACC) | Autonomía estimada contra medida en túnel | Un aeromodelo con varias baterías de ion-litio | De pago. El resumen dice: estimación dentro del 3 %, y la descarga de la batería como mayor fuente de incertidumbre | Respalda que "energía entre potencia" es un buen primer modelo |
| [Abdilla, Richards y Burrow, IROS 2015](https://research-information.bris.ac.uk/en/publications/power-and-endurance-modelling-of-battery-powered-rotorcraft/) | Modelo de potencia y autonomía de rotores con LiPo, con vuelos de un cuadricóptero comercial | — | Solo leí el resumen | Ídem, para multirrotor |
| [UIUC, perfiles a baja velocidad](https://m-selig.ae.illinois.edu/pd.html) | Datos de perfiles a bajo Reynolds, cinco volúmenes | — | Condiciones explícitas: se puede copiar y usar, también en productos, citando el volumen y conservando el aviso | El ala del dron de ala fija, cuando llegue |

**Lo que no pude abrir**, y por tanto no cito de memoria: el índice de la base de UIUC, y los archivos de las corridas de la APC Slow Flyer 10×4.7 y de la GWS 5×4.3 (las direcciones están en la sección 9).

### 4.2 El hallazgo que cambia el plan: el rango de rpm

- La única corrida estática que leí entera, la DA4002 5×3.75 del volumen 2, va de 1410 a 7440 rpm (**fuente**: [archivo de UIUC](https://m-selig.ae.illinois.edu/props/volume-2/data/da4002_5x3.75_static_1121md.txt)).
- Con esa hélice, un dron de 165 g se sostiene a 6036 rpm y a plena potencia gira a 10 202 rpm. Cualquier dron de más de 251 g ya se sostiene fuera de lo medido (`spike`).
- En cambio, los drones que la NASA ensayó enteros giran a 5300–5700 rpm de base con rotores de 9.4 a 10 pulgadas (**fuente**: [NASA, 2016](https://rotorcraft.arc.nasa.gov/Publications/files/72-2016-374.pdf)), y UIUC corrió hélices de 9 y 10 pulgadas entre 4000 y 6800 rpm (**fuente**: [vol. 1](https://m-selig.ae.illinois.edu/props/volume-1/propDB-volume-1.html)).

Conclusión, **juicio** sobre dos fuentes y un cálculo: **la clase de dron que se puede llevar a `validated` es la de 1.3 a 1.5 kg con hélices de unas 10 pulgadas**, porque ahí coinciden medidas de hélice sola y de aparato entero. Un dron pequeño de arena vuela, en casi todo lo interesante, fuera de lo medido. No lo comprobé para las demás hélices pequeñas del volumen 2: puede que alguna llegue más arriba.

Salida propuesta: el jugador vuela drones pequeños, con todo marcado `estimated` salvo lo que caiga dentro de una corrida medida; y el modelo se valida con la clase mediana, como banco. Es el mismo trato del jet: el ala se validó hasta Mach 0.9 y lo demás se vuela como estimado.

### 4.3 Criterio de validación

El de la decisión 0001, sin inventar otro:

- `E = S − D`, modelo menos dato. `u_val = sqrt(u_D² + u_input²)`. Se reportan los dos; no es aprobado o suspenso.
- `u_D`: la incertidumbre del dato. La NASA la da para su célula de carga: 0.25 % del fondo de escala según el fabricante, que traduce a 0.13 lb en los ejes x e y y 0.25 lb en z (**fuente**: [NASA, 2016](https://rotorcraft.arc.nasa.gov/Publications/files/72-2016-374.pdf)). Para UIUC hay que sacarla de sus artículos; no la leí.
- `u_input`: la media anchura de la banda del modelo. Para la hélice del `spike`, usar una sola fila estática deja ±4.6 % en `CT` y ±5.7 % en `CP` entre las 13 filas medidas (`spike`).
- `validated` si `|E| ≤ u_val` y además `u_input` no pasa de un tope. **El tope se fija en el prerregistro del carril, antes de abrir los datos.** No lo fijo aquí porque ya vi algunas cifras (abajo).
- Lo medido no se suaviza ni se interpola: la hélice del jugador es una fila medida, y entre filas el valor es `model`.

**Partición propuesta.** Calibrar no es validar (regla 5):

| Nivel | Para desarrollar | Reservado, se puntúa una vez |
| --- | --- | --- |
| Hélice sola | Corridas estáticas de UIUC | Corridas de túnel con avance de la misma hélice |
| Dron en sostenido | Rotor aislado y aparato entero de **un** dron de la NASA | Los otros dos cuadricópteros de 10 pulgadas |
| Dron con viento | Corridas a 20 pies/s | Corridas a 40 pies/s y cabeceos extremos |
| Dinámica | Unos pocos vuelos de NeuroBEM | El resto |

**Contaminación, dicha desde ya.** Al leer el artículo de la NASA vi cifras de resultado: figura de mérito máxima del Iris+ de 0.72 a 8000 rpm, la del rotor del Phantom entre 0.58 y 0.67, carga hacia abajo sobre el fuselaje de un 5 a un 15 % y eficiencia de motor y variador entre el 50 y el 78 %. No ajusté nada con ellas. Pero esas magnitudes ya no pueden ser un ciego limpio para quien haya leído este estudio. Las fuerzas en túnel no las vi.

## 5. Arena, partida, bots y progreso

Todo este apartado es propuesta de producto (**juicio**), dimensionada con cifras del `spike`. Las constantes de juego van en una sola tabla del código, declaradas como reglas y no como física.

### 5.1 La arena

- **Un recinto inventado y cerrado**, y la página lo dice, como el campo de pruebas de la decisión 0007. Suelo llano a altura cero: es lo que el modelo conoce.
- **Tamaño: 240 × 240 m y 60 m de techo.** A 15–20 m/s se cruza en 12–16 s; el dron de la prueba cae a 18 m/s y su cota de velocidad es de 30 m/s. Más pequeño y todo es pared; más grande y no se encuentra a nadie en 3 minutos.
- **Entre 8 y 12 obstáculos** (pilares y arcos) separados al menos 20 m, unas tres veces el radio de viraje de un dron pesado (7.5 m a 10 m/s). Dan cobertura y hacen que el viraje importe.
- **Tocar algo por encima de una velocidad declarada es perder el dron.** Es una regla de juego con apariencia de física; así se rotula.

### 5.2 La partida

- **Duración: 180 s.** No es arbitrario: a fondo, la batería pequeña del `spike` dura 114 s y la mediana 215 s. Una partida de 3 minutos obliga a elegir entre pegada y aguante. Y encaja con cómo se juega en web: la sesión más común dura de 11 a 20 minutos, con dos o tres juegos por sesión (**fuente**: [informe de Poki, junio de 2026](https://poki.com/blog/state-of-web-gaming-report-2026)).
- **Todos contra todos: el jugador y tres bots.** Gana quien más derribos tenga al acabar; el desempate es quien menos veces cayó.
- **Derribo:** un marcador fijo hacia delante, con alcance, cadencia y puntos de impacto de una tabla. Sin balística, sin munición real y sin guiado. Su módulo pesa y consume, y eso sí es física.
- **Caer por batería vacía o por chocar cuenta como caída propia.** Es el "si falla y se cae, perfecto" de la decisión 0005.
- **Reaparición** a los 3 s, en el aire, con la batería llena.
- **De abrir la página a la arena en menos de un minuto:** hay un dron por defecto ya armado y un botón de volar. El taller es opcional antes de la primera partida.

### 5.3 Controles

Dos palancas, igual en teclado y en mando. El modo es asistido: el dron se nivela solo y mantiene la altura. Es lo que ya hace `pilot.ts` del `spike`.

| Acción | Teclado | Mando (mapeo estándar) |
| --- | --- | --- |
| Subir y bajar | `W` `S` | Palanca izquierda, eje 1 (arriba es negativo) |
| Girar | `A` `D` | Palanca izquierda, eje 0 |
| Inclinar: avanzar y desplazarse | Flechas | Palanca derecha, ejes 3 y 2 |
| Marcar | Espacio | Gatillo derecho, botón 7 |
| Cámara | `C` | Botón 3 |
| Pausa | `P` | Botón 9 |

Los índices son los del mapeo estándar de la [especificación Gamepad del W3C](https://www.w3.org/TR/gamepad/): ejes 0 y 1 para la palanca izquierda, 2 y 3 para la derecha, arriba negativo, gatillos en los botones 6 y 7. La misma especificación dice que el navegador no entrega mandos hasta que el usuario pulsa algo en uno. El modo sin nivelación de los pilotos de carreras queda para después: es un público distinto.

### 5.4 Bots

Para el escalón 1 basta lo clásico, sin aprendizaje automático. Las tres capas de [Reynolds, "Steering Behaviors For Autonomous Characters"](https://ics-websites.science.uu.nl/docs/vakken/mcrws/papers_new/Reynolds%20-%201999%20-%20Steering%20behaviors%20for%20autonomous%20characters.pdf):

1. **Qué hacer:** una máquina de pocos estados (buscar, perseguir, evadir, volver a por batería, esquivar).
2. **Por dónde:** conductas de dirección. La persecución de Reynolds no apunta a donde está el blanco sino a donde estará; más evasión, llegada, contención dentro del recinto y evitar obstáculos.
3. **Con qué:** las mismas cuatro palancas del jugador, a través de `assistedCommand`. El bot no recibe fuerzas mágicas ni ve a través de las paredes: vuela la misma física con su propio diseño.

La dificultad sale de tres números por bot: tiempo de reacción, error de puntería y agresividad, y de su diseño. Con semilla fija, una partida entre bots es reproducible y se puede probar en Node sin navegador. Coste: 11.3 µs por paso y dron (`spike`).

### 5.5 Progreso hasta los jets

- **Los derribos desbloquean piezas**, no estadísticas: baterías, motores, hélices (cada una, una fila medida) y bastidores. Los umbrales son una tabla que se ajusta jugando.
- **El progreso se guarda en el navegador** (`localStorage`). Sin cuentas ni servidor en el escalón 1.
- **Los escalones de aparato:** multirrotor pequeño → multirrotor mediano (la clase validable) → ala fija → jet.
- **El jet es una meta bloqueada, y se dice.** Hoy vuela en un plano vertical. Para girar en una arena necesita el escalón de alabeo y viraje de la decisión 0007. El brief 010 no lo construye.

## 6. Qué se reutiliza del repositorio

| Ruta | Estado | Para qué |
| --- | --- | --- |
| `packages/physics/src/flight/atmosphere.ts` | Tal cual | Densidad; `G0`. El `spike` ya lo importa |
| `packages/physics/src/flight/model.ts` | Tal cual, solo `DT` | El paso de 1/120 s. Su integrador es privado y plano: se copia el patrón, no el código |
| `packages/physics/src/propulsion/contract.ts` | Tal cual, solo el tipo `Evidence` | `validated` y `estimated`. El contrato del motor a reacción no sirve para un motor eléctrico |
| `packages/physics/test/flight/fixtures.ts` | Tal cual, solo `report` | Imprimir las cifras de cada prueba |
| `packages/validation/src/score.ts` y `report.ts` | Se adapta | `E`, `u_val` y el informe generado, para hélices y drones. No lo abrí a fondo |
| `tools/digitize/**` | Tal cual, si hace falta | Leer figuras de la NASA con dos pasadas, si las tablas no se consiguen |
| `apps/web/src/flight/view3d/renderer.ts` | Tal cual | `WebGLRenderer`, profundidad invertida, curva de tono |
| `apps/web/src/flight/view3d/pose.ts` | Se adapta | Ejes y origen flotante valen. `poseOf` es plano: se añade una pose con actitud completa |
| `apps/web/src/flight/view3d/world/atmosphere.ts`, `sky.ts` | Tal cual | Cielo y bruma |
| `apps/web/src/flight/view3d/world/ground.ts`, `terrain.ts`, `layout.ts` | Se adapta | El sombreador del suelo vale; pistas y sierras, no |
| `apps/web/src/flight/view3d/camera.ts`, `effects.ts` | Se adapta | La cámara de persecución supone vuelo en un plano |
| `apps/web/src/flight/view3d/stage.ts`, `useStage.ts`, `SceneSlot.tsx` | Se adapta | Una escena por página; hoy dibuja un solo avión |
| `apps/web/src/flight/Flight.tsx` | El patrón | Acumulador, pasos fijos y mezcla. `loop.ts` del `spike` ya lo tiene en limpio |
| `apps/web/src/flight/view3d/Hud.tsx`, `strings.ts`, `format.ts` | Se adapta | Lecturas escritas en el DOM; cadenas bilingües (decisión 0003) |
| `apps/web/scripts/flight-captures.mjs` | Se adapta | Capturas y medidas en navegador sin pantalla. `drone-capture.mjs` del `spike` es su versión mínima |
| `apps/web/src/flight/view3d/aircraft/**` | No se reutiliza | Es la geometría del caza |
| `packages/physics/src/drone/**`, `packages/physics/test/drone/**` | **Nuevo** (hay base en el `spike`) | El modelo |
| `apps/web/arena.html`, `apps/web/src/arena/**`, `apps/web/test/arena/**` | **Nuevo** | Taller, arena, bots, reglas y progreso |
| Datos de hélices y su ficha | **Nuevo** | Con la duda de redistribución de la sección 9 |

Tres archivos que hoy no son de ningún carril y que el brief tiene que nombrar: `packages/physics/package.json` (el export `./drone`), `apps/web/vite.config.ts` (la página) y el `package.json` de la raíz (el guion de capturas).

## 7. Comparables

Las fichas de Steam se leyeron en copias guardadas de entre octubre y diciembre de 2026; las reseñas son las de ese día.

| Producto | Qué es | Construcción | Dónde y cuánto | Tracción | Qué no hace |
| --- | --- | --- | --- | --- | --- |
| [Crossout](https://store.steampowered.com/app/386180/Crossout/) | Vehículos armados a partir de decenas de piezas, PvP y PvE. Targem Games y Gaijin, 2017 | Sí, la referencia del género | Steam, gratis con compras | 22 803 reseñas, 68 % positivas | No es de vuelo con física comprobable; no hay navegador |
| [Drone Zone](https://store.steampowered.com/app/1311560) ([demo](https://store.steampowered.com/app/4282520)) | Equipos de 5 contra 5 con drones; se fabrican motores, armas y baterías. Euphoria Machine | Sí, por módulos | Steam. Demo desde febrero de 2026; la ficha seguía en "próximamente" con salida en abril de 2026 | 6 reseñas en la demo | La ficha dice que la tecnología ayuda a volar y apuntar; no habla de física real. Solo PvP en línea |
| [Drone Arena](https://store.steampowered.com/app/4734320) | Supervivencia por oleadas en un recinto. ZEG, octubre de 2026 | Siete cuerpos y diez armas, a elegir | Steam, 6.66 USD | 20 reseñas, 95 % positivas | No se diseña: se elige cuerpo y arma. La ficha no menciona PvP |
| [Firehawk: FPV Drone Shooter](https://store.steampowered.com/app/3365170) | Drones FPV armados: campaña, cooperativo y PvP hasta 10. TruePlayers, agosto de 2025 | 23 drones para desbloquear; no hay taller | Steam, 19.99 USD | 583 reseñas, 90 % positivas | Dice modelar el empuje de cada rotor, pero no se arman drones ni se dice de dónde salen las cifras |
| [Droned](https://store.steampowered.com/app/1712720) | Drones con armas y utilidades; modo "AI League" contra escuadras de IA hechas con equipamientos de jugadores reales | Equipamiento | Steam, 1.99 USD, agosto de 2026 | 1 reseña | Es exactamente nuestro escalón 2, y no ha encontrado público |
| [DRONE The Game](https://store.steampowered.com/app/987020) | Arena multijugador con editor de drones. Acceso anticipado de 2018 | Editor en vista previa | Retirado de la tienda; sin actualizar desde hace más de 6 años | 1399 reseñas, 55 % positivas | Abandonado |
| [Drone Combat](https://store.steampowered.com/app/1194330), [Drone Fighters](https://store.steampowered.com/app/646990) | Arenas pequeñas, 2019 y 2017 | Mínima | Steam, 4.99 USD | 0 y 14 reseñas | — |
| [fly.pieter.com](https://fly.pieter.com/) | Simulador de vuelo multijugador en el navegador, hecho con three.js y Cursor | No | Web, gratis; un F-16 a 29.99 USD y anuncios dentro del juego | Su autor dijo que llegó a 1 M USD anuales en 17 días ([levels.io](https://levels.io/full-multiplayer-python-websockets-game-ai)); un análisis posterior señala que su perfil marca 0 USD al mes a mediados de 2026 ([dev.to](https://dev.to/promptway/he-built-a-flight-simulator-in-three-hours-and-hit-1m-a-year-in-17-days-then-it-went-to-zero-1b1l)) | Sin física seria ni diseño. Su éxito vino con la audiencia de su autor |
| [Super Auto Pets](https://store.steampowered.com/app/1714040/Super_Auto_Pets/) | No es de drones. Su modo Arena es multijugador asíncrono sin temporizadores | — | Gratis | 25 130 reseñas, 91 % positivas | Es el precedente con éxito del escalón 2 |

No pude abrir la ficha de Liftoff, el simulador de carreras FPV, ni la página de Crossout en Wikipedia. Hay más juegos de drones FPV de tema bélico en Steam; no los estudié porque van justo a lo que queda fuera de alcance.

**Repositorios de referencia.** Se miró la licencia en el archivo de cada uno; no se copió código de ninguno.

| Repositorio | Qué es | Licencia | Para qué mirarlo |
| --- | --- | --- | --- |
| [mrdoob/three.js](https://github.com/mrdoob/three.js) | El motor gráfico que ya usa el repositorio | MIT | — |
| [colyseus/colyseus](https://github.com/colyseus/colyseus) | Servidor multijugador para Node | MIT | Escalón 3 |
| [geckosio/geckos.io](https://github.com/geckosio/geckos.io), [heroiclabs/nakama](https://github.com/heroiclabs/nakama), [lance-gg/lance](https://github.com/lance-gg/lance) | Alternativas de red | BSD-3, Apache-2.0, Apache-2.0 | Escalón 3 |
| [dimforge/rapier](https://github.com/dimforge/rapier) | Motor de física en Rust y WebAssembly | Apache-2.0 | Choques, si hicieran falta. **Juicio:** no para el vuelo; ahí la gracia es que las ecuaciones sean nuestras y comprobables |
| [mqnc/propwash](https://github.com/mqnc/propwash) | Simulador FPV abierto en three.js, de 2026. Su autor dice que la física es provisional ([foro de three.js](https://discourse.threejs.org/t/fpv-drone-simulator/89651)) | MIT | Controles, sonido y cámara FPV en web |
| [utiasDSL/gym-pybullet-drones](https://github.com/utiasDSL/gym-pybullet-drones), [uzh-rpg/flightmare](https://github.com/uzh-rpg/flightmare), [spencerfolk/rotorpy](https://github.com/spencerfolk/rotorpy), [microsoft/AirSim](https://github.com/microsoft/AirSim) | Simuladores de investigación | MIT los cuatro | Cómo estructuran el modelo de rotor y de resistencia |
| [PX4/PX4-Autopilot](https://github.com/PX4/PX4-Autopilot) | Piloto automático | BSD-3 | Mezclador y lazos de control |
| [betaflight/betaflight](https://github.com/betaflight/betaflight), [bitcraze/crazyflie-firmware](https://github.com/bitcraze/crazyflie-firmware) | Firmware de vuelo | GPL-3.0 | Solo leer. No se puede copiar nada a un repositorio sin licencia elegida |
| [eleurent/KestrelFPV](https://github.com/eleurent/KestrelFPV), [ZachBeta/threejs_fpv](https://github.com/ZachBeta/threejs_fpv), [colossal-squid/three-drone](https://github.com/colossal-squid/three-drone), [pavanandrea/QuadcopterFlightSimulator](https://github.com/pavanandrea/QuadcopterFlightSimulator), [josepedrodias/fpv](https://github.com/josepedrodias/fpv) | Simuladores pequeños, varios en web | MIT, salvo el último (MPL-2.0) | No los abrí por dentro |

Sin archivo de licencia donde lo busqué: `uzh-rpg/agilicious`, `ethz-asl/rotors_simulator` y `zz85/drone.js`.

**El hueco.** De lo que encontré: (a) nadie deriva las estadísticas de piezas con ecuaciones a la vista y medidas detrás, ni separa lo medido de lo estimado; (b) los que tienen construcción no tienen física de vuelo seria, y el que presume de física (Firehawk) no tiene taller; (c) nada de lo que abrí se juega en el navegador sin instalar; (d) nadie ofrece el camino de dron a jet. **Juicio:** (a) y (d) son lo nuestro; (c) es la ventaja de distribución. El género en sí no es un hueco: tiene mucha oferta y poca demanda demostrada.

**Nombre.** "Drone Arena" y "Drone Zone" ya son productos en Steam. Hace falta un nombre propio.

### Web frente a Steam

| | Web | Steam |
| --- | --- | --- |
| Entrada | Abrir un enlace. Es la promesa de "menos de un minuto" | Instalar. Hace falta empaquetar la web como aplicación de escritorio (**sin verificar** qué empaquetador conviene) |
| Coste fijo | Hoy, cero: GitHub Pages. Límites blandos de 1 GB de sitio y 100 GB al mes; no está permitido para un negocio en línea ([GitHub](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)) | 100 USD por juego, recuperables al pasar de 1000 USD de ingresos ([Steamworks](https://partner.steamgames.com/doc/gettingstarted/appfee)) |
| Reparto | Portales: CrazyGames paga por uso, sin exclusividad, a partir de 100 EUR; aloja solo los archivos, el servidor multijugador es cosa del desarrollador ([CrazyGames](https://docs.crazygames.com/faq/)). No da cifras | Valve se queda el 30 % hasta 10 M USD ([PC Gamer, 2018](https://www.pcgamer.com/uk/valves-new-revenue-sharing-favours-big-budget-games-and-indie-devs-arent-happy)) |
| Audiencia | Poki dice superar los 100 millones de jugadores al mes; el 36 % de los desarrolladores encuestados cree que no hay ingresos suficientes ([Poki, 2026](https://poki.com/blog/state-of-web-gaming-report-2026)) | La de los comparables: decenas de reseñas, salvo dos |
| Encaje | Ya es una web con three.js y CI a Pages | Trabajo nuevo: empaquetado, ficha, tráiler, logros |

**Recomendación (juicio):** web primero, como ya decidió el dueño. Steam es un envoltorio posterior, y solo si el escalón 1 engancha. No hay que hacer nada ahora para no cerrarse esa puerta, salvo no depender de nada que solo exista en un portal.

## 8. Escalones 2 y 3: coste y riesgos

Sin diseñarlos. Los costes de trabajo son **juicio**; los de dinero llevan fuente.

### Escalón 2 · Tu diseño contra diseños de otros, pilotados por la máquina

- **Qué hace falta:** guardar diseños (unos pocos números cada uno) y servir una muestra. Un servicio pequeño con una base de datos; nada en tiempo real.
- **Coste:** poco trabajo de servidor, coste mensual cercano a cero a esta escala (**sin verificar**: no miré precios de ningún servicio). Deja de valer GitHub Pages a secas.
- **Trampas:** la superficie es pequeña si el servidor guarda **piezas** y no estadísticas, porque las estadísticas las recalcula el modelo. Los marcadores sí se pueden falsear desde el cliente. La defensa posible es que el servidor vuelva a jugar la partida a partir de las órdenes grabadas: a 11.3 µs por paso, tres minutos con cuatro drones son alrededor de un segundo de CPU (`spike`).
- **Riesgo técnico:** que la misma partida no dé el mismo resultado en dos navegadores. Sumas y raíces son iguales en todas partes, pero senos, cosenos y potencias pueden diferir en el último bit entre motores de JavaScript (**sin verificar** con fuente). Hay que probarlo antes de prometer repeticiones exactas.
- **Salas vacías:** no hay. Es la ventaja del formato, y el precedente con éxito es el modo asíncrono de Super Auto Pets. El precedente sin éxito es Droned, que hace casi esto con drones y tiene una reseña.
- **Moderación:** nombres de diseños y de jugadores.

### Escalón 3 · PvP en vivo

- **Tecnología:** Colyseus es MIT y se aloja donde se quiera. Su versión 0.18 anuncia predicción en el cliente, rollback, interpolación y compensación de latencia ([documentación](https://docs.colyseus.io/)). La física, en TypeScript puro, corre igual en el servidor.
- **Dinero:** Colyseus Cloud desde 15 USD al mes por ubicación, y 100 USD más por ubicación para escalar en horizontal ([precios](https://colyseus.io/pricing)). Para Panamá y la región harían falta una o dos ubicaciones.
- **Trabajo:** el mayor de los tres escalones. Servidor con autoridad, predicción y reconciliación del propio dron, interpolación de los demás, emparejamiento, reconexión y operación.
- **Trampas:** el servidor tiene que ser la única autoridad sobre el estado y los clientes solo envían órdenes ([Gambetta](https://www.gabrielgambetta.com/client-server-game-architecture.html)). Eso frena al que falsea su posición o su vida. No frena al que apunta con ayuda: en un navegador el código está a la vista.
- **Salas vacías: el riesgo mayor, y no es técnico.** La demo de Drone Zone tiene 6 reseñas, Droned una y DRONE The Game está abandonado. Un PvP de nicho sin jugadores a la misma hora no existe. Por eso el orden acordado es el correcto, y los bots del escalón 1 son también el relleno de salas del 3.
- **Señal para abrirlo (juicio):** que el escalón 2 tenga gente volviendo varios días seguidos. Antes, no.

## 9. Riesgos, lo no verificado y preguntas para el dueño

### Riesgos del escalón 1

1. **Que no se sienta bien al volar.** El `spike` vuela, pero nadie lo ha tenido en las manos. Es compuerta de producto, y es el riesgo que queda más alto.
2. **Que la vara visual no se alcance** con drones generados por código, como pasó a medias con el avión (punto de control 008).
3. **Que "validado" se quede corto.** Si las tablas de la NASA no se consiguen, la validación del dron entero se reduce a lo que se pueda leer de figuras.
4. **Que la validación desplace al juego.** **Juicio:** primera compuerta con el modelo y su plan de validación; segunda con la arena jugable. No esperar a tener todo `validated` para jugar.
5. **Alcance.** Taller, arena, bots, reglas y progreso es más que el brief 008. Hay orden de sacrificio en el brief.
6. **Redistribuir datos de UIUC.** Las páginas de hélices no dan licencia. El `spike` lleva 13 filas transcritas con su cita.

### Lo que no pude verificar

- **Fuentes que no cargaron** (la herramienta pidió un permiso que nadie contestó): `https://m-selig.ae.illinois.edu/props/propDB.html`; `https://m-selig.ae.illinois.edu/props/volume-1/data/apcsf_10x4.7_static_kt0835.txt`; `https://m-selig.ae.illinois.edu/props/volume-1/data/apcsf_10x4.7_rd0838_4997.txt`; `https://m-selig.ae.illinois.edu/props/volume-2/data/gwsdd_5x4.3_static_0493rd.txt`; `https://en.wikipedia.org/wiki/Crossout`; `https://store.steampowered.com/app/410340`.
- **Leídas solo en parte:** la página del volumen 1 de UIUC (la mitad); el artículo de 404 Media sobre fly.pieter.com (de pago: su texto visible dice más de 50 000 USD al mes y su descripción dice "miles"); Traub 2013 y Abdilla 2015 (solo el resumen); la especificación Gamepad (dos tercios).
- **Las tablas de datos de la NASA:** sé que existen el artículo de 2016 y el informe NASA/TM-2018-219758; no encontré de dónde se descargan los datos.
- **La licencia y la descarga de NeuroBEM.**
- **Las ecuaciones contra Mahony y otros (2012):** solo vi la ficha del artículo.
- **La fórmula de la figura de mérito** (potencia ideal `T^1.5 / sqrt(2ρA)`): de libro, sin fuente abierta leída. La prueba solo comprueba que el código es coherente con ella.
- **Constantes del `spike`:** motor, masa del bastidor, área de resistencia, electrónica, constante de tiempo del rotor y 3.7 V por celda. Todas `UNVERIFIED` en el código.
- **La lectura de la corrida de UIUC:** una sola, por herramienta.
- **Que 251 g o 165 g sean pesos realistas** para un dron con hélices de 5 pulgadas.
- **Un "drone arena" en itch.io** (`https://kallerya.itch.io/drone-arena`) salió en la búsqueda y no lo abrí: no sé si es de navegador.
- **Estado actual de Drone Zone:** la copia de la ficha era de noviembre de 2026 y aún decía "abril de 2026".
- **Que los senos y cosenos difieran entre navegadores.**
- **Precios de alojamiento del escalón 2.**
- **El rendimiento con GPU y la página con una persona.**

### Preguntas para el dueño

1. **¿Dron pequeño estimado o dron mediano validado como protagonista?** La propuesta es volar el pequeño, decir que es estimado y validar con el mediano.
2. **¿Liga deportiva inventada o estética militar?** La mecánica es la misma; cambian el vestido y a quién se le puede enseñar. La frontera de contenido no cambia en ningún caso.
3. **¿El jet como meta bloqueada en el escalón 1**, sabiendo que depende de otro carril? ¿O ese carril (alabeo y viraje) va antes?
4. **¿Qué se pausa?** El reglamento pide como mucho dos proyectos de construcción. Este carril convive con el motor (carril E, en pausa en su compuerta 2).
5. **¿Se escribe a UIUC** para pedir permiso de redistribuir las filas de hélices en un repositorio público?
6. **Nombre del producto.**
7. **¿Se mide algo de uso?** Sin una medida de cuánta gente vuelve, la señal para abrir los escalones 2 y 3 será solo impresión. Medir implica decidir sobre privacidad.
8. **Fecha.** El brief no pone ninguna.

## 10. Fuentes

Todas enlazadas donde se usan. Por grupos:

- **Datos:** UIUC, base de datos de hélices, volúmenes [1](https://m-selig.ae.illinois.edu/props/volume-1/propDB-volume-1.html), [2](https://m-selig.ae.illinois.edu/props/volume-2/propDB-volume-2.html), [3](https://m-selig.ae.illinois.edu/props/volume-3/propDB-volume-3.html) y [4](https://m-selig.ae.illinois.edu/props/volume-4/propDB-volume-4.html), y la [corrida estática de la DA4002 5×3.75](https://m-selig.ae.illinois.edu/props/volume-2/data/da4002_5x3.75_static_1121md.txt); [UIUC, perfiles a baja velocidad](https://m-selig.ae.illinois.edu/pd.html); NASA Ames, [programa de ensayo de multicópteros](https://rotorcraft.arc.nasa.gov/Research/Programs/UAS_Performance_Test.html), [Russell, Jung, Willink y Glasner, AHS 2016](https://rotorcraft.arc.nasa.gov/Publications/files/72-2016-374.pdf), [Russell y Sekula, AHS 2017](https://rotorcraft.arc.nasa.gov/Publications/files/Russell20170011320.pdf) y [Russell, Theodore y Sekula, 2018](https://ntrs.nasa.gov/citations/20180008701); [NeuroBEM](https://rpg.ifi.uzh.ch/neuro_bem/Readme.html); [Tyto Robotics](https://tytorobotics.com/blogs/articles/how-to-use-the-database-for-drone-motors-propellers-and-escs); [IEEE DataPort](https://ieee-dataport.org/documents/bldc-motor-propeller-static-thrust-dataset-uav-thrust-and-torque-prediction); [NASA, baterías](https://data.nasa.gov/dataset/li-ion-battery-aging-datasets).
- **Modelos:** [Mahony, Kumar y Corke, 2012](https://researchportalplus.anu.edu.au/en/publications/multirotor-aerial-vehicles-modeling-estimation-and-control-of-qua/); [Faessler, Franchi y Scaramuzza, 2018](https://arxiv.org/abs/1712.02402v3); [Bauersfeld y otros, 2021](https://arxiv.org/abs/2106.08015); [Dai, Quan, Ren y Cai, 2018](https://arxiv.org/pdf/1809.02472); [nota de QPROP, 2005](https://web.mit.edu/drela/Public/web/qprop/motorprop.pdf); [Traub, 2013](https://www.cambridge.org/core/journals/aeronautical-journal/article/validation-of-endurance-estimates-for-battery-powered-uavs/F0D23A70BA2389B78EB2FC51067B9ACC); [Abdilla, Richards y Burrow, 2015](https://research-information.bris.ac.uk/en/publications/power-and-endurance-modelling-of-battery-powered-rotorcraft/).
- **Juego y red:** [Reynolds, 1999](https://ics-websites.science.uu.nl/docs/vakken/mcrws/papers_new/Reynolds%20-%201999%20-%20Steering%20behaviors%20for%20autonomous%20characters.pdf); [Fiedler, "Fix Your Timestep!", 2004](https://gafferongames.com/post/fix_your_timestep/), que es el bucle que ya usa el repositorio; [Gambetta](https://www.gabrielgambetta.com/client-server-game-architecture.html); [W3C Gamepad](https://www.w3.org/TR/gamepad/); Colyseus, [documentación](https://docs.colyseus.io/) y [precios](https://colyseus.io/pricing).
- **Mercado:** las fichas de Steam de la sección 7; [fly.pieter.com](https://fly.pieter.com/), [levels.io](https://levels.io/full-multiplayer-python-websockets-game-ai), [dev.to](https://dev.to/promptway/he-built-a-flight-simulator-in-three-hours-and-hit-1m-a-year-in-17-days-then-it-went-to-zero-1b1l) y [404 Media](https://www.404media.co/this-game-created-by-ai-vibe-coding-makes-50-000-a-month-yours-probably-wont/); [Steamworks](https://partner.steamgames.com/doc/gettingstarted/appfee); [PC Gamer](https://www.pcgamer.com/uk/valves-new-revenue-sharing-favours-big-budget-games-and-indie-devs-arent-happy); [CrazyGames](https://docs.crazygames.com/faq/); [Poki](https://poki.com/blog/state-of-web-gaming-report-2026); [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).
