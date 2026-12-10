# Brief 010 · Arena de drones: armas tu dron y peleas contra bots

**BORRADOR del carril de estudio, 10 de diciembre de 2026. No es ejecutable hasta que el dueño firme la decisión 0008 y el PM lo revise.** Lo que este borrador da por decidido y aún no lo está va marcado `[pendiente del dueño]`.

Carril G. Rama `lane/drone-arena`, worktree `drone-arena`. Punto de control: `docs/cp/010.md`.
Lee antes `CLAUDE.md`, `docs/PROCESS.md`, `REVIEW.md`, las decisiones `0001`, `0003`, `0004`, `0005`, `0007` y `0008`, el estudio `docs/studies/003-drone-arena.md` y el punto de control `docs/cp/008.md`.

## Resultado

El vuelo del jet ya existe y se ve bien. Lo siguiente que el dueño quiere es pelear de inmediato: armas un dron y en menos de un minuto estás en una arena.

Al terminar, el dueño abre `arena.html` en su portátil. Hay un dron ya armado y un botón de volar. Si quiere, cambia batería, motor, hélice o bastidor, y ve cambiar la masa, la autonomía, el empuje sobre peso y el viraje, cada cifra con su estado. Entra a una arena con tres bots, juega 3 minutos y gana o pierde por derribos. Si se queda sin batería, cae. Los derribos desbloquean piezas. El jet aparece como meta bloqueada.

Se entrega:

- `packages/physics/src/drone/**`: el modelo de vuelo y de propulsión del dron, con sus pruebas.
- El banco de validación: datos de hélices con su ficha, el prerregistro y la sección de drones del informe que genera `pnpm validate`.
- `apps/web/arena.html` y `apps/web/src/arena/**`: taller, arena, bots, reglas, informe de partida y progreso.
- `apps/web/scripts/arena-captures.mjs` y `pnpm check:arena`.
- Capturas en `docs/cp/img/010/` y el punto de control `docs/cp/010.md`.
- Un PR contra `main`, abierto y sin fusionar.

No cuenta como entrega: un plan, un mockup, una escena de demostración fuera de la página, un vídeo, una arena con física simplificada o distinta de la del taller, ni una tabla de estadísticas escrita a mano.

## La vara

Dos, una por pantalla:

- **El taller** tiene que pasar por la ficha técnica de un fabricante serio de drones: cada cifra con su unidad y su estado, y nada de barras de "velocidad 7/10".
- **La arena** tiene que pasar por una retransmisión de una liga de drones vista a 1080p: escala real, luz física y drones que se leen como máquinas, no como juguetes.

El efecto buscado: a los treinta segundos de cambiar la batería por una más grande, quien juega nota en las manos que el dron aguanta más y gira peor, sin mirar una cifra.

## Contexto

- **La prueba de riesgo está hecha.** El parche `docs/briefs/assets/010/drone-freeflight.patch` `[el PM lo coloca]` añade `packages/physics/src/drone/` (cuerpo rígido de 18 estados, hélice, motor, batería, controlador y modo asistido), 22 pruebas y una página mínima. Es el punto de partida, no un contrato: reescribe lo que haga falta, pero sus seis comprobaciones se conservan (están en "Checks de aceptación").
- **Lo que ese parche no tiene:** motor real (sus constantes son inventadas), empuje que cae con la velocidad de avance, caída de tensión de la batería, suelo, choques y más de un dron.
- **Ejes:** los de `apps/web/src/flight/view3d/pose.ts`. +X delante, +Y arriba, +Z derecha. El cuerpo, igual: +Y es el eje de empuje.
- **Cifras para orientarte**, del dron de la prueba (165 g, cuatro hélices de 5 pulgadas, dos celdas y 0.85 A h): se sostiene a 6036 rpm con 23.4 W; 13.7 min en sostenido y 215 s a fondo; empuje sobre peso 2.86; radio de viraje de 3.8 m a 10 m/s; cae a 18.2 m/s. Compruébalas con `figures()`.
- **La vista 3D del jet** está en `apps/web/src/flight/view3d/`. Puedes importar de ahí sin cambiar nada: `renderer.ts`, `world/atmosphere.ts`, `world/sky.ts` y lo que sirva de `pose.ts`. Si necesitas cambiar uno de esos archivos, es una parada.
- **El bucle:** `apps/web/src/drone/loop.ts` del parche ya tiene acumulador, pasos fijos de `DT` y mezcla de los dos últimos estados, con sus pruebas.
- **El dueño prueba en su portátil:** Windows 11, Chrome, 1080p o más, NVIDIA RTX 4060, teclado y, si tiene, un mando. El teléfono queda fuera.

## Decisiones ya tomadas

Vienen de la decisión 0008. No se reabren en esta sesión.

1. **Multirrotor de cuatro rotores.** Ala fija y jets, no.
2. **Ninguna estadística es una tabla.** Toda cifra del taller y de la arena la calcula `packages/physics/src/drone/` a partir de las piezas.
3. **Las hélices del taller son hélices medidas** de la base de datos de UIUC. Se usa una fila medida; no se promedia, no se suaviza y no se interpola.
4. **El dron que se vuela es pequeño y `estimated`** `[pendiente del dueño]`. El modelo se valida con la clase de unos 1.3 a 1.5 kg y hélices de unas 10 pulgadas.
5. **Derribar es una regla de juego:** un marcador genérico. Sin balística, sin guiado y sin nada de un arma real.
6. **La arena es un recinto inventado** dentro del campo de pruebas de la decisión 0007, y la página lo dice. Vestido de liga deportiva `[pendiente del dueño]`.
7. **Los bots solo mueven las cuatro palancas.** Vuelan la misma física que el jugador.
8. **Sin servidor.** El progreso se guarda en el navegador.
9. **Motor gráfico:** three.js con `WebGLRenderer`, como la decisión 0007.

## Alcance

Dentro:

- El modelo: endurecer el del parche y añadirle el empuje que cae con el avance, a partir de las corridas de túnel de UIUC.
- El banco de validación de hélice sola y de dron en sostenido.
- El taller con cuatro decisiones y sus cifras.
- Una arena, partidas de 180 s, el jugador y tres bots, todos contra todos.
- El marcador, los choques con suelo, techo, paredes y obstáculos, la reaparición y el informe de partida.
- Progreso por derribos, guardado en `localStorage`.
- Teclado y mando.
- El guion de capturas.

Fuera (a Tickets en el punto de control):

- Escalones 2 y 3: diseños de otros jugadores, servidor, cuentas, PvP, marcadores globales.
- Ala fija, jets en la arena, y alabeo y viraje del jet.
- Validación con viento de frente y de la dinámica (túnel de la NASA y NeuroBEM): es el brief siguiente del banco.
- Caída de tensión de la batería, resistencia de rotor, efecto suelo y par giroscópico.
- Modo sin nivelación (acro), cámara FPV con curvas de mando de piloto de carreras.
- Sonido, controles táctiles y teléfono.
- Daños parciales: un dron vuela entero o cae.
- Equipos, más de una arena, modos de juego.
- Medición de uso y cualquier envío de datos.
- Cualquier cambio en `packages/physics/src/flight/**`, `packages/physics/src/propulsion/**`, la lección o `apps/web/src/flight/**`.

## Lo más riesgoso, primero

Lo técnico ya se probó. Lo que queda por probar es si se siente bien, y eso solo lo sabe el dueño con las manos. Por eso la primera compuerta llega pronto y sin vestir.

En la primera fase, con cajas y sin dirección de arte:

1. **Manejo.** El dron del parche, con suelo y paredes, en un recinto de 240 × 240 × 60 m con ocho cajas como obstáculos.
2. **Un bot** que persigue y marca, volando con las mismas palancas.
3. **El marcador** con su tabla de reglas, y derribo y reaparición.
4. **Verte.** Un dron de 25 cm a 60 m mide unos 4 píxeles a 1080p con 60° de campo. Sin una marca sobre cada rival no se ve a nadie. Prueba la marca antes que nada.

Si algo de esto no sale, es una parada aceptable. Si sale, es la compuerta 1.

## El modelo

Las ecuaciones son las del parche (`model.ts` las lleva en su cabecera) y las del estudio, sección 3. Lo que este brief añade o fija:

- **Empuje con avance.** `CT` y `CP` dependen del avance `J = V/(n·D)`, con `V` la velocidad del aire a lo largo del eje del rotor. Los datos son las corridas de túnel de UIUC a rpm fijas. Entre filas medidas el valor es `model`: di cómo lo calculas, y no lo dibujes nunca como medido. Con el aire llegando de lado al rotor no hay dato: es `estimated`, y se dice.
- **Motor.** Tres constantes: Kv, resistencia y corriente en vacío. Busca medidas de banco con fuente. Lo que venga de una hoja de fabricante es `report text` de fabricante y `estimated` para el modelo.
- **Batería.** Energía a tensión nominal, sin caída: simplificación declarada. Energía específica y reserva, confirmadas contra su fuente.
- **Suelo, techo, paredes y obstáculos.** Fuera de `step`: una función aparte, pura, que mira el estado después del paso. Contacto por encima de la velocidad de la tabla de reglas: el dron cae. Es regla de juego y así se llama en el código.
- **Fallos por causa física**, cada uno con su frase calculada: no despega, batería vacía, motor por encima de su corriente, rotor que no alcanza las rpm pedidas.
- **Varios drones.** `step` sigue siendo puro y de un dron. El mundo es una lista de estados; no hay interacción aerodinámica entre drones.
- **Estado de cada cifra.** `validated` solo si el modelo se comparó con medidas en ese rango y pasó el criterio; `estimated` en otro caso. Con las rpm fuera de la corrida medida de su hélice, la cifra es `estimated` aunque la hélice sea medida.

Toda constante sin confirmar contra su fuente lleva `// UNVERIFIED` y va a la lista del punto de control. El parche trae ocho.

## El banco de validación

Con el método de las alas: criterio de la decisión 0001 y ciego de la 0004.

**Reglas del ciego.**

- **Datos abiertos, para desarrollar:** las corridas estáticas de UIUC de las hélices del taller, y los datos de rotor aislado y de aparato entero en sostenido de **un** dron del ensayo de la NASA en Ames (elige uno y anótalo antes de abrir nada).
- **Datos reservados:** las corridas de túnel con avance de esas mismas hélices, y el sostenido de los otros dos cuadricópteros de 10 pulgadas. La sesión principal no los abre. Un subagente de datos los descarga o digitaliza a `packages/validation/data/drone/heldout/` y deja en el punto de control solo geometría y condiciones, sin resultados.
- **Prerregistro** en `studies/003-drone-model/PREREGISTRATION.md`: métricas, el tope de `u_input` y las predicciones con su margen. Su commit va antes que el de los datos reservados, y el auditor lo comprueba con las fechas.
- **Se puntúa una vez**, cuando el PM lo ordene tras la compuerta 1.
- **Registro de contaminación** en el punto de control. Empieza con una entrada: el estudio ya vio, del artículo de la NASA de 2016, figuras de mérito de 0.58 a 0.72, cargas hacia abajo del 5 al 15 % y eficiencias de motor y variador del 50 al 78 %. Esas magnitudes no cuentan como ciego.

**Si las tablas de la NASA no se consiguen:** se digitalizan las figuras con `tools/digitize/`, con dos lecturas independientes (regla de evidencia 6). Si tampoco se puede, el banco se queda en la hélice sola, el dron entero sigue `estimated` y se dice sin adornos.

**Datos de terceros en un repositorio público.** Los archivos de UIUC se descargan a `.cache/` con un guion y no se suben. Al repositorio van las filas que usa el modelo, con archivo, autores y fecha de lectura, y la suma de verificación del archivo. Si el dueño no ha resuelto el permiso de redistribución `[pendiente del dueño]`, sube solo las filas de las hélices del taller.

## El juego

Todas las constantes de juego viven en una sola tabla, `apps/web/src/arena/rules.ts`, con este comentario al principio: son reglas, no física. Valores de partida; cámbialos jugando y anota el valor final y por qué.

| Regla | Valor de partida | Por qué |
| --- | --- | --- |
| Recinto | 240 × 240 m, techo a 60 m | Se cruza en 12 a 16 s a 15–20 m/s |
| Obstáculos | 10 pilares y arcos, separados 20 m o más | Tres veces el radio de viraje de un dron pesado |
| Duración | 180 s | A fondo, las baterías pequeñas duran entre 114 y 215 s |
| Rivales | 3 bots | |
| Alcance del marcador | 40 m | A más distancia el rival mide menos de 6 píxeles |
| Semiángulo del marcador | 4° | |
| Cadencia | 4 marcas por segundo | |
| Marcas para derribar | 6 | |
| Masa y consumo del módulo | 20 g; 3 W mientras marca | Esto sí entra en la física |
| Contacto que derriba | Más de 3 m/s, o inclinado más de 25° | |
| Reaparición | 3 s, en el aire, batería llena | |
| Desbloqueos | A los 3, 8, 15, 25 y 40 derribos acumulados | |

**La partida.** Gana quien más derribos tenga a los 180 s; el desempate es quien menos veces cayó. Caer por batería vacía o por chocar cuenta como caída propia y no da derribo a nadie.

**Los bots.** Tres capas, como en Reynolds (1999): qué hacer, por dónde y con qué.

- Una máquina de estados: buscar, perseguir, evadir, esquivar.
- Conductas de dirección: persecución con predicción de dónde estará el blanco, evasión, llegada, contención dentro del recinto y evitar obstáculos.
- La salida es un `Sticks` y un "marcar": nada más. La firma de la función lo garantiza.
- Cada bot percibe lo que percibiría un piloto: posición y velocidad de los drones que tiene en línea de vista.
- Tres números de dificultad por bot: tiempo de reacción, error de puntería y agresividad. Y su propio diseño de dron: uno ligero, uno equilibrado y uno pesado.
- Azar con semilla. La misma semilla da la misma partida en Node.

**El progreso.** Los derribos acumulados desbloquean piezas, no estadísticas. Se guarda en `localStorage` con una clave con versión. Si el almacenamiento no está disponible, se juega igual y se dice.

## La página

Textos literales. Las llaves marcan cifras que calcula el código. Las cadenas van en `apps/web/src/arena/strings.ts`, con la misma clave en los dos idiomas. Ninguna cifra dentro de una cadena: la prueba de cadenas del repositorio lo prohíbe, también en los nombres.

### Taller

Dos columnas. A la izquierda, unos dos tercios: el dron sobre un banco, con la luz de la arena; se gira arrastrando. A la derecha: las cuatro decisiones y, debajo, las cifras. Abajo a la derecha, el botón.

| Elemento | Español | Inglés |
| --- | --- | --- |
| Título | Taller de drones | Drone workshop |
| Las cuatro decisiones | Batería · Motor · Hélice · Bastidor | Battery · Motor · Propeller · Frame |
| Cifras | Masa · Autonomía en sostenido · Autonomía a fondo · Empuje sobre peso · Viraje más cerrado · Velocidad máxima | Mass · Hover endurance · Endurance at full power · Thrust to weight · Tightest turn · Top speed |
| Bajo la hélice | Hélice medida: {fuente}. | Measured propeller: {source}. |
| Fuera de lo medido | Por encima de {rpm} rpm, los coeficientes de esta hélice son una extrapolación. | Above {rpm} rpm, this propeller's coefficients are an extrapolation. |
| No despega | No despega: su empuje máximo es {razón} veces su peso. | It will not lift off: its largest thrust is {ratio} times its weight. |
| Motor | El motor no aguanta esta hélice: le pide {amperios} A y soporta {límite} A. | The motor cannot take this propeller: it asks for {amps} A and the motor takes {limit} A. |
| Botón | Volar | Fly |
| Pieza bloqueada | Se desbloquea con {n} derribos. | Unlocks at {n} takedowns. |
| El jet | Jet: bloqueado. Todavía no sabe girar; llegará con el modelo de viraje. | Jet: locked. It cannot turn yet; it arrives with the turning model. |
| Nota fija | La arena es inventada. Derribar es una regla del juego, no un modelo de armas. | The arena is invented. A takedown is a game rule, not a weapon model. |

Los estados de cada cifra usan las cadenas que ya existen: `Comprobado con medidas`, `Estimado`, `Sin datos`. Un diseño que no despega se puede llevar a la arena: no despegará, y el informe dirá por qué.

### Arena

La escena ocupa toda la ventana. Lecturas sobre la escena, sin paneles opacos:

- **Arriba a la izquierda:** velocidad en km/h y altura.
- **Arriba, en el centro:** tiempo restante, y debajo los mensajes, en una línea, solo cuando aplican.
- **Arriba a la derecha:** derribos y caídas de los cuatro, en una lista.
- **Abajo a la izquierda:** batería, como una barra fina con su porcentaje, y debajo "a fondo, {s} s".
- **Abajo a la derecha:** empuje como múltiplo del peso, las rpm, y si están dentro o fuera de lo medido.
- **En el centro:** la mira del marcador.
- **Sobre cada rival:** un corchete con su nombre y su distancia en metros. Sale de su posición en el modelo. Solo si hay línea de vista.
- **Abajo, en el centro:** la ayuda de teclas, que se va a los ocho segundos y vuelve con `H`.

| Elemento | Español | Inglés |
| --- | --- | --- |
| Batería vacía | Batería vacía. Sin energía no hay empuje. | Battery empty. No energy, no thrust. |
| Choque | Chocaste a {velocidad} km/h. | You hit at {speed} km/h. |
| Te derriban | {nombre} te derribó. | {name} took you down. |
| Derribas | Derribaste a {nombre}. | You took down {name}. |
| Mando no reconocido | Este mando no tiene el mapeo estándar. Usa el teclado. | This gamepad does not have the standard mapping. Use the keyboard. |
| Sin WebGL 2 | Este navegador no puede mostrar la arena. | This browser cannot show the arena. |
| En la pausa | Las marcas sobre los rivales y las sombras de apoyo son dibujo guiado por el modelo. | The markers over rivals and the contact shadows are drawing driven by the model. |
| Nombres de los bots | Tábano · Colibrí · Avispa | Gadfly · Hummingbird · Wasp |

Controles:

| Acción | Teclado | Mando, mapeo estándar |
| --- | --- | --- |
| Subir y bajar | `W` `S` | Palanca izquierda, eje 1 |
| Girar | `A` `D` | Palanca izquierda, eje 0 |
| Inclinar | Flechas | Palanca derecha, ejes 3 y 2 |
| Marcar | Espacio | Botón 7 |
| Cámara | `C` | Botón 3 |
| Pausa | `P` | Botón 9 |
| Ayuda | `H` | — |

Dos cámaras: persecución, la inicial, detrás y algo por encima; y a bordo, mirando por el eje del dron.

### Informe de partida

Una tabla con los cuatro: derribos, caídas y causa de cada caída. Para el jugador, además: energía usada, segundos a fondo y la frase del fallo físico si lo hubo. Si se desbloquea algo: `Nueva pieza: {pieza}` / `New part: {part}`. Botones: `Otra partida` / `Another match` y `Volver al taller` / `Back to the workshop`.

## Dirección de arte

El atrevimiento se gasta en un solo sitio: **en el taller, la línea fina que une cada pieza con las cifras que cambia.** Al tocar la batería, se ve qué se mueve. Todo lo demás es sobrio.

Colores de la escena. Punto de partida; si una captura pide otro valor, cámbialo, mantén el papel y anota el final.

| Token | Valor | Papel |
| --- | --- | --- |
| `carbon` | #1B1D1F | Bastidor de todos los drones |
| `rotor` | #F2F4F5 | Disco de rotor, translúcido |
| `player` | #FF4F00 | Banda del dron del jugador. El naranja de ensayos del jet |
| `rival-a`, `rival-b`, `rival-c` | #2F7FD1, #8A5BD6, #1FA37A | Banda de cada bot. Nunca la única señal: cada uno lleva además su nombre |
| `pad` | #56585B | Losa de la arena. El asfalto final del 008 |
| `marking` | #ECECE6 | Líneas pintadas en la losa |
| `pylon` | #B9AB93 | Pilares y arcos, hormigón claro |
| `net` | #8C7B6B | Postes y malla del perímetro, dibujo |

Cielo, sol y bruma: los del modelo de atmósfera del 008, sin tocar. Lecturas: los tokens `hud-ink`, `hud-sum`, `hud-warn` y `hud-stop` del brief 008, con el mismo papel. Taller e informe: los tokens del brief 001. Tipografía: B612 con cifras tabulares, en toda la página.

El color es contenido: identifica a cada dron y avisa. La interfaz es neutra.

## Ingeniería

Pistas **sin verificar** salvo donde se dice. Confirma cada una y anota lo que resulte distinto.

**Dependencias.** Ninguna nueva. three 0.187.0 ya está. El mando usa la API Gamepad del navegador. Ningún motor de física: los choques de este brief son esferas contra cajas alineadas con los ejes y contra planos. Cualquier paquete es una parada.

**Estructura.**

- `packages/physics/src/drone/`: física pura, sin DOM. Se importa como `@jet-workshop/physics/drone`.
- `apps/web/src/arena/`: `rules.ts` (la tabla), `world.ts` (varios drones, choques y marcador; puro), `bots.ts` (puro), `match.ts` (puro: avanza una partida a partir de las palancas de cada uno), `progress.ts`, y la vista.
- Una partida entera corre en Node sin navegador. La vista solo lee estados.
- three entra solo en la página de la arena. La lección no lo carga.

**Trampas conocidas.**

- **Tamaño en pantalla.** Calculado: 25 cm a 60 m son unos 4 píxeles a 1080p con 60° de campo vertical. La escala no se toca; se resuelve con el corchete y con el alcance del marcador.
- **Sombras.** Un mapa de sombras que cubra 240 m deja la sombra de un dron en dos píxeles. Sombra nítida solo cerca del jugador; para los demás, una sombra de apoyo dibujada desde la altura del modelo, declarada como dibujo. La sombra es la señal de altura.
- **Cuaterniones.** `q` y `−q` son la misma actitud. Al mezclar dos estados, mezcla por el camino corto y normaliza. El parche ya lo hace.
- **El controlador dentro de la derivada.** El parche lo evalúa en cada etapa del paso. Si lo sacas a una vez por paso, el orden de convergencia baja de 4 a 1 y la prueba lo dirá.
- **Teclado.** Las flechas y el espacio desplazan la página: `preventDefault`. Al perder el foco, suelta todas las teclas. Algunos teclados no registran `W`, `A`, una flecha y el espacio a la vez: compruébalo y, si pasa, ofrece una segunda tecla para marcar.
- **Mando.** Comprobado en la especificación del W3C: el navegador no entrega mandos hasta que se pulsa algo en uno; el mapeo estándar pone la palanca izquierda en los ejes 0 y 1 y la derecha en 2 y 3, con arriba en negativo. Zona muerta de 0.12 como en el parche.
- **Pestaña en segundo plano.** `requestAnimationFrame` se detiene. Un hueco largo entre fotogramas pausa la partida, como `PAUSE_GAP_S` en `Flight.tsx`.
- **Repeticiones exactas.** No prometas que dos navegadores den la misma partida bit a bit: senos y cosenos pueden diferir en el último bit entre motores. Las pruebas de determinismo corren en Node.
- **Memoria.** Al volver al taller, libera geometrías, materiales y texturas. Tres partidas seguidas no deben hacer crecer `renderer.info.memory`.
- **GitHub Pages.** La aplicación se sirve bajo `/jet-workshop/`: recursos con `import.meta.env.BASE_URL` o importados.
- **Navegador sin pantalla.** Medido en la prueba de riesgo: la descarga del Chromium de Playwright puede estar bloqueada. El guion acepta la ruta de un Chrome instalado. WebGL por software: `--use-gl=angle --use-angle=swiftshader-webgl --enable-unsafe-swiftshader`.
- **Capturar antes de tiempo.** Espera a `data-scene="ready"`.
- **Modo foto.** Solo en desarrollo, `arena.html?photo=<nombre>` coloca una partida guionizada con semilla en un instante y dibuja un fotograma. Las mismas entradas dan la misma imagen.
- **Texturas y modelos.** Todo por procedimiento. Ningún modelo 3D ajeno.

**Rendimiento.** 60 fotogramas por segundo a 1920 × 1080 en la GPU del dueño, con cuatro drones. La física no es el límite: medido, 11.3 µs por paso y dron.

## Honestidad

- Escala 1:1 en todo, y tiempo a velocidad real.
- La posición y la actitud de cada dron en pantalla son las del modelo, mezcladas entre dos pasos y nada más.
- Toda cifra en pantalla la calcula el modelo y lleva su estado. Ninguna se escribe dentro de una cadena.
- El taller dice de dónde sale cada hélice. La nota fija dice que la arena es inventada y que derribar es una regla.
- La pausa dice qué es dibujo: los corchetes y las sombras de apoyo.
- En el punto de control: la tabla de reglas con sus valores finales, la lista de `UNVERIFIED`, lo `estimated` con su porqué, el registro de contaminación y lo que no pudiste verificar.

## Prohibido

- Una estadística que no salga del modelo: ni barras de 1 a 10, ni "ajustes de equilibrio" que cambien la física de una pieza. Si una pieza domina, se cambia una regla de la tabla o se añade otra pieza, y se anota.
- Ajustar una constante para que pase una prueba o para que el modelo coincida con un dato reservado.
- Presentar como medido un valor entre dos filas medidas.
- Dar a un bot algo que el jugador no tiene: fuerzas propias, giro instantáneo, visión a través de los obstáculos o puntería sin error.
- Cualquier cosa de un arma real: munición, calibres, balística, guiado, sensores de búsqueda, cabezas de guerra, contramedidas, marcas o modelos reales. El marcador es un rayo con alcance y cadencia, y nada más.
- Escenarios, mapas, banderas, insignias o uniformes de conflictos reales. Logotipos y marcas de drones reales.
- Escalar los drones para que "se vean más", o acelerar el suelo para fingir velocidad.
- Explosiones, fuego y partículas de adorno. Un derribo es un dron que deja de tener empuje y cae.
- En la interfaz: tarjetas redondeadas, paneles flotantes opacos, sombras, degradados, emojis como iconos y etiquetas en mayúsculas espaciadas.

## Prioridad

Si no alcanza, en este orden:

1. Volar con buen manejo en el recinto, con un bot que persigue y marca.
2. El modelo con sus pruebas y sus estados; el taller con las cuatro decisiones y las cifras.
3. La partida completa: tres bots, reloj, marcador, caídas e informe.
4. El banco de validación: prerregistro y hélice sola.
5. La vara visual de la arena: drones, luz, sombras y obstáculos.
6. Progreso y desbloqueos.
7. Mando, cámara a bordo y el banco del dron en sostenido.

Mejor tres minutos que se juegan bien con cajas que una arena bonita que se vuela mal. Lo que se quede fuera va a Tickets, dicho con claridad.

## Verificación

No entregues nada justo después de escribirlo: correr, capturar, mirar, corregir y repetir.

**El guion de capturas.** `pnpm check:arena` compila la página, la abre con Playwright y deja: el taller con tres diseños; el inicio de la partida; una persecución; un derribo; una caída por batería; el informe; y una tira de cinco fotogramas separados medio segundo. Más un JSON con la consola, el renderizador, las llamadas de dibujo por captura y los tiempos de fotograma de una partida guionizada de 60 s. Al repositorio, como mucho 14 imágenes y 6 MB.

**La rúbrica.** Sí o no, por captura:

- A un segundo de vista, ¿se distingue al jugador de cada rival y se sabe a qué altura está cada uno?
- ¿Se lee cada lectura sobre el cielo y sobre la losa?
- ¿El taller se entiende sin leer este brief: qué toco y qué cambia?
- ¿Cada cifra lleva unidad y estado?
- ¿Hay una sola luz coherente, con sombras que no son negras?
- ¿Algo delata un juguete o una plantilla?

**Los revisores.** Antes de cada compuerta, un subagente de contexto limpio con `REVIEW.md` sobre el código. Antes de la compuerta 2, otro que recibe solo las capturas, la vara y la rúbrica. Tres rondas como mucho; lo que quede sin resolver va al punto de control tal cual. Los cambios de pruebas se revisan primero.

## Checks de aceptación

Cada uno con su salida real pegada en `docs/cp/010.md`.

1. **Lo de siempre.** `pnpm test`, `pnpm typecheck` y `pnpm lint` pasan; `pnpm validate` no cambia las secciones del informe que ya existían; la aplicación compila.
2. **Lo anterior, intacto.** `git diff --stat origin/main...HEAD -- packages/physics/src/flight packages/physics/src/propulsion packages/physics/test/flight apps/web/src/flight apps/web/test/flight apps/web/src/lesson` no devuelve nada.
3. **Las seis comprobaciones de la prueba de riesgo**, con sus cifras: sostenido con empuje igual al peso (diferencia relativa menor que 1e-12); caída que sigue `v_t·tanh(g·t/v_t)` (error menor que 1e-8 de `v_t`); batería vacía dentro de un paso del balance de energía; giro sostenido de 60 s a menos de 1e-6 m del círculo exacto, con orden observado entre 3.5 y 4.5; momento angular de un volteo libre dentro de la cota del método; y el mismo vuelo, bit a bit, a 144 y 240 fotogramas por segundo.
4. **Estadísticas.** Una prueba recorre todas las combinaciones de piezas del taller: ninguna cifra es `NaN` ni infinita, y más batería da más masa y menos empuje sobre peso. Otra comprueba que cada cifra que muestra el taller es el valor de `figures()` para ese diseño.
5. **Hélices.** Cada hélice del taller tiene archivo, autores, fecha de lectura y suma de verificación. Una prueba comprueba que las filas del código son las del archivo, dígito a dígito, cuando el archivo está en `.cache/`; cuando no está, lo dice y no pasa en silencio.
6. **Estados.** Una prueba por regla: rpm dentro de la corrida medida, fuera, y avance sin dato.
7. **Bots.** En Node: una partida de cuatro bots con semilla fija termina a los 180 s; la misma semilla da el mismo marcador y los mismos estados finales, bit a bit; ningún dron sale del recinto en 20 semillas; hay al menos un derribo en 18 de 20 semillas; y el bot difícil gana al fácil, con el mismo dron, en al menos 14 de 20 semillas. Estos umbrales se escriben antes de la primera corrida; si alguno se cambia después, se marca `post hoc`.
8. **Reglas.** Pruebas del rayo contra la esfera, del alcance, de la cadencia, de la línea de vista y de la reaparición. Ninguna constante de juego fuera de `rules.ts`.
9. **Fallos físicos.** Una prueba por fallo, con su frase: no despega, batería vacía, motor, rotor.
10. **Cadenas.** Mismas claves en español e inglés, y ninguna cifra dentro de una cadena.
11. **Capturas.** `pnpm check:arena` termina sin error y con la consola limpia.
12. **Determinismo.** La misma foto, dos veces con el renderizador por software, da la misma imagen píxel a píxel.
13. **Rendimiento.** Partida guionizada de 60 s a 1920 × 1080 con la GPU real: percentil 95 del tiempo de fotograma no mayor que 16.7 ms. Si solo se midió por software, el check queda como "no medido", y así se escribe.
14. **Memoria.** Tres partidas seguidas, con vuelta al taller, no hacen crecer geometrías ni texturas.
15. **Peso y arranque.** El JavaScript de la lección no crece más de un 1 %. Anota el peso comprimido de la arena y el tiempo desde abrir la página hasta el primer fotograma de la partida con el dron por defecto.
16. **Validación.** La sección de drones del informe sale de `pnpm validate`, con `E`, `u_val` y su cociente por punto. `git log` muestra el commit del prerregistro antes que el de los datos reservados.
17. **Respaldo.** Sin WebGL 2, la página carga sin errores y muestra su mensaje.

## Compuertas y autonomía

Dos compuertas. Entre ellas, sesión autónoma: decide los detalles que este brief no fija, de forma coherente con la vara, y anótalos. No preguntes lo que puedas resolver.

- **Compuerta 1, "Manejo".** Con cajas. Es de producto y técnica a la vez. El dueño vuela diez minutos y contesta tres cosas: si se siente bien, si el recinto y los 180 s le encajan, y si el marcador se entiende. El PM audita el modelo, rehace cifras con código propio y revisa el prerregistro. Lo entregado: checks 1 a 4, 6, 8 y 9; el prerregistro; el servidor de desarrollo en marcha, con su dirección; y, escrito en el punto de control, lo que hay que decidir.
- **Compuerta 2, "Arena".** El PR abierto con el CI en verde, los diecisiete checks, las capturas y el punto de control completo. El dueño juega tres partidas. El PM comprueba que cada cifra en pantalla sale del modelo y ordena puntuar los datos reservados.

Al terminar cada punto de la lista de prioridad: commit, push y punto de control al día, con una sección "Siguiente".

Paradas aceptables antes de una compuerta: que falle la primera fase, una dependencia que este brief no nombra, la necesidad de cambiar un archivo que no es del carril, un dato de terceros de licencia dudosa, cualquier duda sobre la frontera de "Prohibido", o una decisión de dirección.

**Archivos del carril** (para la tabla de `docs/PROCESS.md`): `packages/physics/src/drone/**`; `packages/physics/test/drone/**`; `packages/validation/data/drone/**`; `packages/validation/src/drone/**`; `packages/validation/test/drone/**`; `studies/003-drone-model/**`; `apps/web/arena.html`; `apps/web/src/arena/**`; `apps/web/test/arena/**`; `apps/web/public/arena/**`; `apps/web/scripts/arena-captures.mjs`; `docs/cp/img/010/**`. Una sola vez, y solo para lo que se nombra: `packages/physics/package.json` (el export `./drone`), `apps/web/vite.config.ts` (la página), el `package.json` de la raíz (`check:arena`), y `packages/validation/src/cli.ts` y `report.ts` (la sección de drones del informe).

## Terminado cuando

- [ ] La primera fase pasó y la compuerta 1 tiene el OK del dueño y la auditoría del PM.
- [ ] Los diecisiete checks están en `docs/cp/010.md` con su salida real.
- [ ] El prerregistro está fusionado en la rama antes que los datos reservados.
- [ ] Las capturas están en `docs/cp/img/010/`.
- [ ] Los revisores pasaron y sus hallazgos están listados con lo que se hizo con cada uno.
- [ ] El punto de control tiene la tabla de reglas final, la lista de `UNVERIFIED`, lo `estimated`, el registro de contaminación, lo no verificado y los Tickets.
- [ ] El uso de tokens y el tiempo están anotados por fase.
- [ ] El PR está abierto, sin fusionar.

## Modelo y esfuerzo

- **Hasta la compuerta 1: Opus 5.5 con `/effort high`.** Es física con especificación cerrada y checks ejecutables, sobre un parche que ya existe: importa que el modelo cace sus propios errores, y es el piloto por defecto de `docs/PROCESS.md`.
- **De la compuerta 1 a la 2: Fable 5.2 con `/effort high`.** Es una corrida larga y sin supervisión con 3D, como el brief 008, que salió bien con ese modelo. El cambio se hace en la pausa de la compuerta, con sesión nueva desde el punto de control. No sube a `xhigh` por lo mismo que en el 008: la calidad sale de las rondas de captura y corrección.
- **Revisores: Opus 5.5.** El PM es Fable 5.2 y no debe compartir puntos ciegos con quien revisa (decisión 0006).
- **Búsquedas de documentación y el subagente de datos: Sonnet 5.5.**
- Si el dueño prefiere un solo modelo, Opus 5.5 con `/effort high` de principio a fin.

## Idioma

Respuestas al dueño en español. Código, commits y nombres en inglés. La interfaz, bilingüe.

## Cierre

Tiene que sentirse como una tarde de liga en un campo de pruebas: cuatro máquinas pequeñas que zumban entre pilares, y la tuya, que hiciste tú, aguantando lo justo.

Prueba de aceptación, en primera persona: abro la página y en menos de un minuto estoy volando. Persigo a un bot entre los pilares y lo derribo. Vuelvo al taller, pongo la batería grande, y en la partida siguiente noto que aguanto hasta el final pero se me escapan en los giros. Me quedo sin batería una vez, caigo, y el informe me dice por qué. En ningún momento veo una cifra sin su unidad ni sin saber si es medida o estimada.
