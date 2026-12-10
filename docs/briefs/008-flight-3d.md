# Brief 008 · El vuelo en 3D

Carril F. Rama `lane/flight-3d`. Punto de control: `docs/cp/008.md`.
Lee antes `CLAUDE.md`, `docs/PROCESS.md`, `docs/decisions/0007-flight-in-3d.md` y `docs/cp/006.md`. Decisiones que este brief aplica: `0003`, `0005` y `0007`.

## Resultado

El primer vuelo ya existe y su física está auditada. Lo que falló fue la vista: el dueño lo voló y dijo que "deja mucho que desear". Tiene razón: hoy se ve un tubo con flechas sobre un fondo gris.

Este brief cambia lo que se ve y no toca lo que se calcula. Al terminar, el dueño abre la página de vuelo en su portátil, gira en el hangar un avión que parece un prototipo de caza de verdad, despega de una pista en un valle desértico, sube, intenta cruzar la velocidad del sonido y aterriza en la segunda pista. Todo en 3D, con el mismo modelo de vuelo, sin un solo cambio en `packages/`.

Se entrega:

- La página de vuelo (`apps/web/flight.html` y `apps/web/src/flight/**`) con el hangar y el vuelo en 3D.
- `apps/web/scripts/flight-captures.mjs`: el guion que produce las capturas y las medidas de este brief.
- Las capturas en `docs/cp/img/008/` y el punto de control `docs/cp/008.md`.
- Un PR contra `main`, abierto y sin fusionar.

No cuenta como entrega: una escena de demostración fuera de la página, un vídeo, una vista 3D con una física propia o simplificada, un plan, ni un mockup.

## La vara

Una captura cualquiera del vuelo tiene que pasar por la de un simulador de sobremesa serio visto a 1080p, o por una foto de ensayos en vuelo de los años cincuenta sobre el desierto. No se pide la cantidad de contenido de un simulador comercial. Se pide su seriedad: escala real, luz física, materiales creíbles y nada que parezca un juguete o una plantilla.

El efecto buscado: a los diez segundos de despegar, quien vuela nota que va rápido y que el avión pesa, sin mirar una cifra.

## Contexto

- **El modelo de vuelo** está en `packages/physics/src/flight/` y se importa como `@jet-workshop/physics/flight`. Lo que necesitas: `step`, `observe`, `DT`, `initialState`, `makeAircraft` y los tipos `FlightState`, `Observation` y `Aircraft`. El estado es un vuelo en un plano vertical: `x` (distancia sobre la ruta, m), `h` (altura, m), `vx`, `vz` y `theta` (actitud de cabeceo, rad, morro arriba positivo).
- **La página actual** está en `apps/web/src/flight/`. `Flight.tsx` tiene el bucle: pasos fijos de `DT` con un acumulador, y el dibujo interpola entre los dos últimos estados. `draw.ts` dibuja la lámina de perfil en un lienzo 2D. `scenario.ts` define las dos pistas, de 3000 m, con la segunda a 60 km. `Hangar.tsx` tiene los controles y `Report.tsx` el informe.
- **El avión** es el conjunto de ala y cuerpo que la NACA ensayó, escalado por la superficie alar que elige el jugador. `Aircraft` da sus medidas reales: `span_m`, `rootChord_m`, `tipChord_m`, `leadingEdgeSweepDeg`, `apexStation_m`, `bodyLength_m`, `bodyDiameter_m` y `noseLength_m`. El morro es una ojiva tangente (`ogiveRadius`). `profile.ts` ya construye el perfil lateral con esas medidas.
- **Cifras para orientarte,** calculadas por el PM con las constantes del repositorio; compruébalas con `makeAircraft`. Con los valores iniciales del hangar (ala de 35°, 25 m²) el avión mide unos 9.8 m de largo, 0.88 m de diámetro de cuerpo y 9.35 m de envergadura, con una cuerda de 4.46 m en la raíz y 0.89 m en la punta. Entre 10 y 60 m² de ala, el largo va de 6.2 a 15.2 m.
- **El vuelo guionizado** de la compuerta 1 está en `apps/web/test/flight/gate1-flight.test.ts` (`gate1Script`). Con 15 kN el avión no pasa de Mach 0.96 en vuelo nivelado; con 30 kN llega a 1.18.
- **El motor** sigue siendo el provisional. Devuelve siempre `afterburnerLit: false`.
- `playwright` ya es dependencia de desarrollo de `apps/web`, y `apps/web/scripts/audit.mjs` es un ejemplo de guion de navegador en este repositorio.
- El dueño prueba en su portátil: Windows 11, Chrome, pantalla de 1080p o más y una GPU NVIDIA RTX 4060. El teléfono queda fuera de este brief (decisión 0007).

## Decisiones ya tomadas

Las tomó el PM con el encargo del dueño. Están razonadas en la decisión 0007 y no se reabren en esta sesión.

1. **La física no se toca.** Ningún archivo de `packages/` cambia. La vista 3D lee el estado; no lo corrige, no lo suaviza y no lo adelanta.
2. **El mundo es un campo de pruebas inventado:** un valle desértico de fondo llano, con sierras a los lados. El modelo vuela sobre suelo llano a altura cero, y este mundo es llano de verdad a lo largo de toda la ruta. Un desierto, además, no pide árboles ni edificios para ser creíble. El relieve real de Panamá es un Ticket.
3. **El avión es un prototipo de caza de mediados de los años cincuenta,** de metal pulido. Es la época de los datos (NACA, 1952) y la forma que de verdad tiene lo que vuela: un cuerpo esbelto de revolución con un ala. No es la réplica de ningún avión real.
4. **Motor gráfico:** three.js con `WebGLRenderer` sobre WebGL 2. Es el camino maduro y el que un navegador sin pantalla dibuja sin trucos, que es como vas a revisar tu propio trabajo. `WebGPURenderer` es un Ticket; deja la creación del renderizador en un solo módulo para que cambiarlo sea barato.
5. **Escritorio primero.** Se diseña para 1360 px de ancho o más, con teclado y ratón.

## Alcance

Dentro:

- El hangar en 3D: el avión configurado, que se puede girar, y que cambia al elegir ala y tamaño.
- El vuelo en 3D: el mundo, la luz, dos cámaras, las lecturas sobre la escena y los avisos.
- Las fuerzas y el cono de Mach como capa que se enciende y se apaga.
- La capa "qué calcula el modelo".
- La lámina de perfil actual, conservada como segunda vista y como respaldo si no hay WebGL 2.
- El guion de capturas.

Fuera (a Tickets en el punto de control):

- Girar, alabear y volver a la misma pista. Es el escalón siguiente, y necesita física nueva y auditoría.
- Relieve real, rutas, clima, hora del día, objetivos y carga.
- Sonido, mando de juego, controles táctiles para la vista 3D y cualquier optimización para teléfono.
- `WebGPURenderer`.
- Postquemador, toberas y todo lo que dependa del motor del carril E.
- Alas que no sean las tres ensayadas, y aviones de otra época o configuración.
- Cualquier cambio en `packages/`, en la lección (`apps/web/src/lesson/`, `App.tsx`, `Bench.tsx`) o en `apps/web/src/i18n/`.

## Lo más riesgoso, primero

Antes de modelar nada bonito, prueba en un máximo de noventa minutos lo que puede tumbar el trabajo. Con una caja en lugar del avión:

1. **El bucle real mueve la escena.** La caja vuela el guion de la compuerta 1 de punta a punta, con el modelo de verdad, dentro de la página.
2. **Los 60 km no tiemblan.** Con el avión en `x = 60000`, ni él ni el suelo vibran respecto a la cámara.
3. **La profundidad aguanta.** Las marcas de la pista no parpadean contra el asfalto, ni a 2 m ni a 12 km de altura, con el horizonte a más de 150 km.
4. **Te puedes ver.** El guion de capturas saca un PNG de la escena en un navegador sin pantalla, y otro con la GPU real, y cada uno informa de qué renderizador usó.

Si algo de esto no sale, es una parada aceptable: súbelo, explícalo en el punto de control y espera. Si sale, sigue sin parar hasta la compuerta.

## La escena

### El avión

Tiene dos clases de piezas, y la diferencia importa:

- **Lo que el modelo calcula:** el cuerpo y el ala. Su geometría sale de `Aircraft`, exacta y a escala 1:1. El ala va a media altura, sin diedro, con la flecha, las cuerdas y la envergadura del ala elegida. El perfil del ala se dibuja con el 4 % de espesor, como ya hace `profile.ts`: es un dibujo, no la sección 65A ensayada, y así se dice.
- **El vestido,** que es dibujo y no pesa, no frena y no sustenta: cabina de burbuja con su marco, deriva en flecha y estabilizador horizontal, tomas de aire laterales, tobera al final del cuerpo, sonda de morro, tren triciclo y luces de navegación (roja a la izquierda, verde a la derecha). Sus tamaños salen del cuerpo por proporciones declaradas en una sola tabla del código.

Clase de referencia para el vestido: los prototipos de caza supersónico de 1953 a 1958, de cuerpo fino y metal desnudo. Míralos para entender proporciones, no para copiar uno.

Acabado: aluminio pulido con paneles que reflejan distinto, líneas de panel discretas, un panel antirreflejo negro mate delante de la cabina y una sola banda naranja en la deriva y en las puntas del ala. Matrícula inventada `JW-52` en la deriva. Ninguna escarapela, bandera, insignia ni logotipo real.

El tren baja en tierra y cerca del suelo, y sube tras el despegue. Es dibujo. Con `h = 0` las ruedas tocan la pista: el desplazamiento visual entre el punto del modelo y las ruedas es constante durante todo el vuelo, para que la sombra y el contacto cuadren al aterrizar.

### El mundo

- **El suelo** es llano en toda la ruta y a los lados: grava clara y matorral bajo, con ramblas secas y pistas de tierra que lo cruzan. No es una playa lisa: fuera de la pista no se puede aterrizar, y eso dice la física.
- **Las pistas** salen de `SCENARIO`, no de números escritos en la escena: dos, de 3000 m, sobre el eje de la ruta. Ancho de 45 m, que es dibujo. Marcas de eje, umbral, zona de contacto y número, con las proporciones de una norma pública que cites; si no la confirmas, son dibujo y lo anotas.
- **Las sierras** empiezan a no menos de 15 km a cada lado del eje, para que el suelo llano se vea llano. Entre 1000 y 2500 m de alto, con más cordilleras detrás que se pierden en la bruma.
- **El aire** es seco y limpio: visibilidad de unos 150 km. Nada del mundo termina en un borde visible, desde el suelo hasta los 15 km de altura.
- **La luz** es un solo sol a unos 30° de elevación, por detrás y a la izquierda de la ruta, para que la cámara de persecución vea la cara iluminada del avión y su sombra caiga delante y a la derecha. El cielo y la bruma salen de un modelo de atmósfera, no de un degradado pintado.
- **La sombra del avión sobre el suelo** es obligatoria. Es la señal principal de altura al despegar y al aterrizar.
- **Nubes:** algunos cúmulos sueltos entre 2500 y 3500 m, que cubran menos del 15 % del cielo, y sus sombras en el suelo. Si no alcanzan la vara, se quitan y queda un cielo con cirros altos. Es mejor ninguna nube que nubes de algodón.
- **Junto a la primera pista,** una plataforma, y como mucho una torre y dos hangares sencillos, a escala. Es lo último que se hace.

### Cámaras

- **Persecución,** la inicial: detrás y algo por encima, a unos dos largos y medio del avión. Sigue la dirección del vuelo con un pequeño retraso, de modo que al tirar de la palanca se ve al avión levantar el morro antes de que la cámara lo acompañe. Nunca atraviesa el suelo ni el avión.
- **Torre:** fija junto a la pista más cercana, siguiendo al avión con zoom. Sirve para ver el despegue y el aterrizaje.
- Con el botón derecho del ratón se mira alrededor; al soltar, la cámara vuelve.

### Lo que guía el modelo

Cada efecto visual sale de una variable del modelo, con una función pura y su prueba. Son dibujo, y la tabla va al punto de control:

| Efecto | Variable que lo guía |
| --- | --- |
| Polvo detrás del avión en la carrera | velocidad en tierra y empuje |
| Estela de condensación | temperatura del aire de `observe`, por debajo de un umbral declarado |
| Vibración de la cámara | aviso de pérdida, rodadura en pista y factor de carga |
| Apertura del campo de visión | velocidad |
| Cono de Mach, en la capa de fuerzas | `asin(1/M)`, calculado, solo por encima de Mach 1 |

La estela real depende también de la humedad, que el modelo no tiene: el umbral de temperatura es una regla sencilla, declarada como dibujo.

### Los fallos

El modelo se detiene en el instante del fallo y no hay física después. La vista hace una toma fija de dos segundos como mucho (polvo si tocó el suelo) y pasa al informe, que es quien cuenta el fallo.

## La página

Textos literales. Las llaves marcan cifras que calcula el código. Las cadenas nuevas van en `apps/web/src/flight/strings.ts`, con la misma clave en los dos idiomas. Las que ya existen se reutilizan sin cambiarlas.

### Hangar

Dos columnas. A la izquierda, ocupando unos dos tercios, el avión en la plataforma del campo de pruebas, con la misma luz que el vuelo; se gira arrastrando. A la derecha, los controles y las lecturas que ya existen, en el mismo orden y con el mismo texto.

| Elemento | Español | Inglés |
| --- | --- | --- |
| Pista bajo la escena | Arrastra para girar el avión | Drag to turn the aircraft |
| Botón de la capa del modelo | Qué calcula el modelo | What the model computes |
| Leyenda de esa capa | Sólido: lo que el modelo calcula. Translúcido: dibujo, sin efecto en el vuelo. | Solid: what the model computes. Translucent: drawing, with no effect on the flight. |
| Nota fija, bajo la que ya existe | El campo de pruebas es inventado. Su suelo es llano, como en el modelo. | The test range is invented. Its ground is flat, as in the model. |
| Mientras carga | Preparando el campo de pruebas | Preparing the test range |

Con la capa del modelo encendida, el cuerpo y el ala quedan sólidos y el vestido pasa a translúcido.

### Vuelo

La escena ocupa toda la ventana bajo la barra superior. Las lecturas van encima de la escena, sin paneles opacos:

- **Arriba a la izquierda:** velocidad en km/h, grande, y debajo el Mach.
- **Arriba a la derecha:** altura, y debajo la distancia a la pista de llegada.
- **Abajo a la izquierda:** gas, como una barra vertical fina con su porcentaje, y combustible.
- **Abajo a la derecha:** carga en g, y el estado de sustentación, resistencia, empuje y peso, con las cadenas que ya existen (`Comprobado con medidas`, `Estimado`, `Sin datos`). Debajo, la línea del motor provisional.
- **Arriba, en el centro:** los avisos, en una línea, solo cuando aplican.
- **En el centro de la escena:** una línea de horizonte y un marcador de trayectoria que señala hacia dónde va el avión. Salen de `theta` y del ángulo de trayectoria. Son los dos únicos símbolos, y sirven para aterrizar.
- **Abajo, en el centro:** la ayuda de teclas, que se va a los ocho segundos y vuelve con `H`.

| Elemento | Español | Inglés |
| --- | --- | --- |
| Descripción de la escena, para lectores de pantalla | Vuelo en 3D: el avión sobre el campo de pruebas. | Flight in 3D: the aircraft over the test range. |
| Cámara 1 | Cámara de persecución | Chase camera |
| Cámara 2 | Cámara de torre | Tower camera |
| Capa de fuerzas | Fuerzas | Forces |
| Segunda vista | Vista de perfil | Side view |
| Vuelta a la primera | Vista 3D | 3D view |
| Sin WebGL 2 | Este navegador no puede mostrar la vista 3D. Se muestra la vista de perfil. | This browser cannot show the 3D view. Showing the side view. |
| En la pausa, bajo los botones | Las estelas, el polvo y el movimiento de la cámara son dibujo guiado por el modelo. | Contrails, dust and camera motion are drawing driven by the model. |

Ayuda de teclas, como lista de dos columnas:

| Español | Inglés | Tecla |
| --- | --- | --- |
| Gas | Throttle | `W` `S` |
| Cabeceo | Pitch | flechas arriba y abajo |
| Cámara | Camera | `C` |
| Fuerzas | Forces | `F` |
| Modelo | Model | `M` |
| Perfil | Side view | `V` |
| Pausa | Pause | `P` |
| Ayuda | Help | `H` |

Las teclas de gas, cabeceo y pausa se quedan como están: flecha abajo sube el morro, y con mayúsculas el mando va a fondo.

**La capa de fuerzas** dibuja sobre el avión las cuatro fuerzas de `observe`, con longitud proporcional a la fuerza dividida por el peso, y una quinta, más gruesa, con la suma. Empieza apagada.

**La pausa** oscurece un poco la escena y muestra `En pausa`, `Seguir` y `Volver al hangar`, que ya existen.

**La vista de perfil** es la lámina actual, sin tocar. Se entra con `V` y es lo que se muestra si WebGL 2 no está disponible.

### Informe

Se queda como está.

## Dirección de arte

El atrevimiento se gasta en un solo sitio: el metal pulido del avión, que refleja el cielo y el desierto, con una única banda naranja. Todo lo demás es sobrio.

Colores de la escena. Son el punto de partida; si una captura pide otro valor, cámbialo, mantén el papel y anota el valor final:

| Token | Valor | Papel |
| --- | --- | --- |
| `aluminium` | #F5F6F6 | Color base del revestimiento, como metal. Rugosidad distinta por panel, de 0.25 a 0.45 |
| `antiglare` | #1B1D1F | Panel mate delante de la cabina y sonda de morro |
| `test-orange` | #FF4F00 | El único color saturado: banda de la deriva y puntas del ala |
| `asphalt` | #3A3C3F | Pistas y plataforma |
| `marking` | #ECECE6 | Marcas de pista |
| `desert` | #B8A58A | Grava del fondo del valle |
| `scrub` | #7D7A5C | Matorral |
| `rock` | #8C7B6B | Sierras, antes de la bruma |

El cielo, el sol y la bruma no tienen valor fijo: salen del modelo de atmósfera.

Colores de las lecturas sobre la escena:

| Token | Valor | Papel |
| --- | --- | --- |
| `hud-ink` | #F2F4F5 | Texto, símbolos y las cuatro fuerzas, con un filo oscuro fino (#15181C al 60 %) para leerse sobre cielo y sobre suelo |
| `hud-sum` | #6FB1FF | Solo la fuerza resultante |
| `hud-warn` | #E0A63C | Aviso de pérdida y avisos del motor |
| `hud-stop` | #E5533F | Límite del ala |

El hangar y el informe siguen con los tokens del brief 001. Tipografía: B612 con cifras tabulares, la que ya usa la aplicación, en toda la página.

El color es contenido: las lecturas son neutras, y el color se reserva para la resultante y para los avisos.

## Ingeniería

Lo que sigue son pistas **sin verificar**. Confirma cada una en la documentación de la versión que instales y anota en el punto de control lo que resulte distinto.

**Dependencias.** Este brief te autoriza a añadir a `apps/web/package.json`, con versión exacta como el resto del repositorio:

- `three` y `@types/three`. El 27 de noviembre de 2026 la última versión de los dos en npm es la 0.187.0.
- Solo si en la prueba de riesgo demuestran con una captura de antes y después que mejoran el cielo y la bruma: `postprocessing` (6.39.6) y `@takram/three-atmosphere` (0.19.1, licencia MIT; implementa la dispersión atmosférica precalculada de Bruneton), con el paquete base que exija. Su lista de dependencias pares nombra paquetes de React Three Fiber: comprueba si son opcionales. Si no lo son, no los instales: usa el cielo que trae three en `three/addons` y tu propia bruma.

Cualquier otro paquete es una parada.

**Estructura.**

- Un único adaptador puro convierte el estado del modelo en la pose 3D: `x` es la distancia sobre la ruta, `h` es la altura y `theta` es el cabeceo. Es el único sitio que sabe que el vuelo es plano; cuando lleguen los giros, cambiará solo ese archivo.
- El bucle de `Flight.tsx` se conserva: pasos fijos de `DT`, y la escena interpola entre los dos últimos estados. La física no depende de los fotogramas.
- La geometría del avión, las posiciones de las pistas, las cámaras y los efectos son funciones puras, sin WebGL, y se prueban con `pnpm test` en Node. Solo el módulo que crea el renderizador toca la GPU.
- three entra solo en la página de vuelo. La página de la lección no debe cargarlo.

**Trampas conocidas.**

- **Precisión a 60 km.** Los números de 32 bits de la GPU pierden milímetros a esa distancia, y el avión tiembla. Dibuja con origen flotante: el avión cerca del origen, y el mundo desplazado.
- **Profundidad.** Con un plano cercano de medio metro y un horizonte a más de 150 km, el búfer de profundidad normal parpadea. three trae un ejemplo de profundidad invertida para `WebGLRenderer` (`webgl_reverse_depth_buffer`); la profundidad logarítmica también existe, pero hay informes de que cuesta rendimiento y de errores en la línea del horizonte. Elige una, con la captura que lo justifique.
- **Planos enormes.** Un suelo hecho de dos triángulos gigantes da errores de precisión. Subdivídelo, o hazlo por anillos alrededor de la cámara.
- **Marcas de pista.** Si son geometría coplanar con el asfalto, parpadean. Si son textura, se emborronan en ángulo rasante sin filtrado anisótropo y mipmaps.
- **Sombras.** Un solo mapa de sombras no cubre 60 km. Las sombras nítidas hacen falta cerca del avión; lo lejano se resuelve con el sombreado del terreno.
- **React.** El bucle actual llama a `setState` en cada fotograma. Con una escena 3D, actualiza las lecturas escribiendo en el DOM o a una cadencia menor, y no vuelvas a montar la escena en cada render.
- **Fugas.** Al ir del vuelo al informe y de vuelta, libera geometrías, materiales y texturas. Tres vuelos seguidos no deben hacer crecer `renderer.info.memory`.
- **GitHub Pages.** La aplicación se sirve bajo `/jet-workshop/`. Todo recurso se carga con `import.meta.env.BASE_URL` o importándolo desde el código, nunca con una ruta que empiece por `/`.
- **Navegador sin pantalla.** El punto de control 006 midió que, con el panel del navegador de la aplicación oculto, `requestAnimationFrame` no corre. No dependas de ese panel: el guion de capturas lanza su propio Chromium con Playwright y dibuja un fotograma determinado sin esperar al bucle. En Chromium actual, WebGL por software pide activarlo de forma explícita (`--use-gl=angle --use-angle=swiftshader-webgl --enable-unsafe-swiftshader`), y la GPU en modo sin pantalla pide `--enable-gpu` o una ventana visible.
- **Capturar antes de tiempo.** Una captura al cargar la página sale en blanco. Espera a una señal de "escena lista" que ponga tu código.
- **Texturas de terceros.** Genera las texturas por procedimiento. Si usas alguna ajena, tiene que ser de dominio público (CC0), y su origen y licencia van en `apps/web/public/flight/CREDITS.md`. Ningún modelo 3D ajeno.

**Modo foto.** Solo en desarrollo, `flight.html?photo=<nombre>` coloca la escena en un instante concreto de un vuelo guionizado, con una cámara concreta, y dibuja un fotograma. Las mismas entradas dan la misma imagen. Es lo que usa el guion de capturas, y lo que usará el PM para auditar.

**Rendimiento.** 60 fotogramas por segundo a 1920 × 1080 en la GPU del dueño.

## Honestidad

- La escala es 1:1 en todo: el avión, las pistas, las alturas y las distancias. El tiempo corre a velocidad real.
- La posición y la actitud del avión en pantalla son las del modelo, interpoladas entre dos pasos y nada más. La cámara puede retrasarse; el avión, no.
- El estado de cada fuerza (`Comprobado con medidas`, `Estimado`, `Sin datos`) se ve siempre durante el vuelo, como hoy.
- La capa "qué calcula el modelo" separa en pantalla lo calculado del dibujo.
- El hangar dice que el campo de pruebas es inventado. La pausa dice que estelas, polvo y cámara son dibujo.
- Toda cifra en pantalla la calcula el modelo. Ninguna se escribe dentro de una cadena.
- En el punto de control: la tabla de piezas del vestido con sus proporciones, la tabla de efectos con su variable, y la lista de lo que no pudiste verificar.

## Prohibido

- Cambiar algo en `packages/` para que el vuelo "se sienta mejor". Si algo no se siente bien, se cambia la cámara o el mando, no la física.
- Velocidad falsa: suelo o nubes que pasan más deprisa de lo que corresponde a la velocidad del modelo.
- Escalar el avión, las sierras o la pista para que "se vean más".
- Suavizar o adelantar la posición del avión.
- Explosiones, fuego, destellos de lente, halos de resplandor y partículas de adorno. Los únicos efectos son los de la tabla.
- Cielo de degradado plano, niebla que hace de pared, nubes esféricas, texturas que se repiten a la vista o estiradas, colores primarios saturados y plástico uniforme donde debe haber metal.
- Insignias, banderas, logotipos y matrículas reales, y la réplica de un avión concreto.
- En la interfaz: tarjetas redondeadas, paneles flotantes opacos, sombras, degradados, emojis como iconos y etiquetas en mayúsculas espaciadas.
- Instrumentos de cabina de adorno. Cada símbolo sobre la escena sale de una variable del modelo.

## Prioridad

Si no alcanza, en este orden:

1. El vuelo completo en 3D de punta a punta, con el avión, el suelo, las pistas, la luz, la sombra y la cámara de persecución.
2. El avión, hasta que alcance la vara en el hangar.
3. El cielo, la bruma y las sierras.
4. Las lecturas, la capa de fuerzas y la capa del modelo.
5. Los efectos de la tabla y la cámara de torre.
6. Las nubes y los edificios.

Mejor un avión y una luz que alcancen la vara sobre un mundo sencillo que todo a medias. Lo que se quede fuera va a Tickets, dicho con claridad.

## Verificación

No entregues nada justo después de escribirlo. El ciclo es: dibujar, capturar, mirar las capturas, corregir y repetir.

**El guion de capturas.** `pnpm check:flight3d` (un guion nuevo en el `package.json` de la raíz, que llama a `apps/web/scripts/flight-captures.mjs`) compila o sirve la página, la abre con Playwright y deja:

- Las imágenes con nombre, a 1920 × 1080: el avión en el hangar con cada una de las tres alas y desde tres ángulos, la capa del modelo, el inicio en pista, la carrera, el instante de despegar con la sombra separándose, la subida, el crucero a 10 km, el paso por Mach 1 con la capa de fuerzas, la aproximación, la toma, la cámara de torre, un fallo y la vista de perfil.
- Dos tiras de movimiento: cinco fotogramas separados medio segundo, una a baja altura y otra en crucero a 10 km.
- Un JSON con los mensajes de consola, el renderizador que usó (`UNMASKED_RENDERER_WEBGL`), las llamadas de dibujo y los triángulos por captura, y los tiempos de fotograma de un vuelo guionizado de 60 s.

Al repositorio van como mucho 18 imágenes y 7 MB, en `docs/cp/img/008/`. El resto se queda en `.cache/`.

**La rúbrica.** Mira cada captura y contesta sí o no:

- A un segundo de vista, ¿el avión se lee como un prototipo de caza real, sin facetas a la vista ni huecos entre el ala y el cuerpo?
- ¿El metal refleja el cielo y el suelo, con paneles distintos, sin parecer cromo de espejo ni plástico?
- ¿Hay una sola luz coherente, con sombras que no son negras y un cielo que no se quema desde el suelo hasta los 12 km?
- ¿El suelo se ve sin repeticiones desde 2 m y desde 12 km, y las marcas de la pista se leen nítidas en ángulo rasante?
- ¿El horizonte se pierde en la bruma, sin borde del mundo?
- En las tiras de movimiento, ¿se nota el desplazamiento entre fotogramas, también a 10 km?
- ¿Las lecturas se leen sobre el cielo claro y sobre el suelo?
- ¿Hay algo que delate un juguete o una plantilla?

**El revisor.** Antes de la compuerta, un subagente de contexto limpio con Opus 5.5 recibe solo las capturas, la vara y la rúbrica, sin el código, y lista lo que no alcanza. Tres rondas como mucho; lo que quede sin resolver va al punto de control tal cual. Otro revisor pasa `REVIEW.md` sobre el código.

## Checks de aceptación

Cada uno con su salida real pegada en `docs/cp/008.md`.

1. **Física intacta.** `git diff --stat origin/main...HEAD -- packages/` no devuelve nada.
2. **Lo de siempre.** `pnpm test`, `pnpm typecheck` y `pnpm lint` pasan, `pnpm validate` no cambia el informe y la aplicación compila. Las pruebas que ya había en `apps/web/test/flight/` pasan sin haberlas tocado.
3. **Geometría.** Una prueba comprueba que la malla del ala y del cuerpo mide lo que dice `Aircraft` (envergadura, cuerdas, flecha, largo y diámetro) dentro de una parte en un millón, para las tres alas y para dos tamaños.
4. **Pose.** Una prueba comprueba que el adaptador lleva `x`, `h` y `theta` a la pose 3D con el signo correcto (morro arriba es morro arriba) y que, con origen flotante, el avión se dibuja a menos de 2 km del origen para cualquier `x` de 0 a 80 km.
5. **Pistas.** Una prueba comprueba que las pistas de la escena empiezan y terminan donde dice `SCENARIO`.
6. **Efectos.** Cada efecto de la tabla tiene su función pura y su prueba; el ángulo del cono es `asin(1/M)`.
7. **Cadenas.** Mismas claves en español e inglés, y ninguna cifra dentro de una cadena.
8. **Capturas.** `pnpm check:flight3d` termina sin error, con la consola limpia, y las imágenes están en el punto de control.
9. **Determinismo.** La misma captura, hecha dos veces con el renderizador por software, da la misma imagen píxel a píxel.
10. **Rendimiento.** En el vuelo guionizado de 60 s a 1920 × 1080, con la GPU real del portátil, el percentil 95 del tiempo de fotograma no pasa de 16.7 ms. El informe incluye el nombre del renderizador. Si solo pudiste medir por software, el check queda como "no medido", y así se escribe.
11. **Memoria.** Tres vuelos seguidos, con vuelta al hangar entre ellos, no hacen crecer el número de geometrías ni de texturas de `renderer.info.memory`.
12. **Respaldo.** Con WebGL desactivado, la página carga sin errores y muestra la vista de perfil con su mensaje. A 390 px de ancho, la página carga sin errores.
13. **Peso.** La página de la lección no carga three: su JavaScript no crece más de un 1 %. Anota el peso comprimido de la página de vuelo.

## Compuerta y autonomía

Es una sesión larga y autónoma, con **una sola compuerta al final**.

- Decide tú todos los detalles que este brief no fija, de forma coherente con la vara, y anótalos en el punto de control. No preguntes lo que puedas resolver.
- **Al terminar cada punto de la lista de prioridad:** commit, push y punto de control al día, con una sección "Siguiente" que permita a otra sesión continuar donde lo dejaste. Si se agota el límite de uso a mitad, no se pierde nada.
- **La compuerta, "Vuelo 3D":** el PR abierto con el CI en verde, el punto de control completo y el servidor de desarrollo en marcha, con la dirección escrita. Es una compuerta de producto: el dueño lo vuela en su portátil. El PM comprueba que la física está intacta y que las cifras en pantalla salen del modelo.

Paradas aceptables antes de la compuerta: que falle la prueba de riesgo, una dependencia que este brief no nombra, la necesidad de cambiar algo en `packages/` o en un archivo que no es de este carril, un recurso ajeno de licencia dudosa, o una decisión de dirección.

## Terminado cuando

- [ ] La prueba de riesgo pasó y está en el punto de control.
- [ ] Los trece checks están en `docs/cp/008.md` con su salida real.
- [ ] Las capturas y las dos tiras de movimiento están en `docs/cp/img/008/`.
- [ ] El revisor de capturas y el de `REVIEW.md` pasaron, y sus hallazgos están listados con lo que se hizo con cada uno.
- [ ] El punto de control tiene la tabla del vestido, la tabla de efectos, las decisiones de detalle, lo no verificado y los Tickets.
- [ ] El uso de tokens y el tiempo están anotados por fase.
- [ ] El PR está abierto, sin fusionar.

## Modelo y esfuerzo

Fable 5.2 con `/effort high`. Es una corrida larga sin supervisión y la primera pieza 3D del proyecto: las decisiones de estructura que tome se quedan. El esfuerzo no sube a `xhigh` porque aquí la calidad sale de las rondas de captura y corrección, no de pensar más cada paso, y una sesión anterior con Fable ya se cortó por límite de uso.

Los revisores, con Opus 5.5, para que no compartan puntos ciegos con quien construye. Las búsquedas de documentación, con Sonnet 5.5 o Haiku 5.5.

Si el límite de Fable se agota, la sesión que continúe puede ser Opus 5.5 con `/effort high`, desde el punto de control.

## Idioma

Respuestas al dueño en español. Código, commits y nombres en inglés. La interfaz, bilingüe.

## Cierre

Tiene que sentirse como una mañana de ensayos: aire limpio, metal al sol, una pista larga y un avión que pesa hasta que el ala lo levanta.

Prueba de aceptación, en primera persona: abro la página en mi portátil, elijo el ala de 47° y giro el avión en el hangar; parece un prototipo de verdad, no un dibujo. Despego y veo la sombra separarse de la pista. A 10 km noto que voy rápido sin mirar las cifras. Con más motor cruzo Mach 1, enciendo las fuerzas y veo el cono cerrarse. Aterrizo en la segunda pista. En ningún momento pienso que es un juguete.
