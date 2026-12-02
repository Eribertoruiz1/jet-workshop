# Brief 009 · Pulido del vuelo 3D

Carril G. Rama `lane/flight-polish`, creada desde `main` con el PR 14 ya fusionado. Punto de control: `docs/cp/009.md`.
Lee antes `CLAUDE.md`, `docs/PROCESS.md`, `docs/decisions/0007-flight-in-3d.md`, `docs/briefs/008-flight-3d.md` y `docs/cp/008.md`, sobre todo sus secciones "Lo que no alcanza" y "Hallazgos de los revisores". Decisiones que este brief aplica: `0003`, `0005` y `0007`.

Si `origin/main` no contiene `apps/web/src/flight/view3d/`, el PR 14 no está fusionado: para y dilo.

## Resultado

El vuelo 3D existe y al dueño le gusta. El revisor de capturas del brief 008, en tres rondas, dio el conjunto por debajo de la vara, y el PM, que miró las capturas, coincide: el aire y el hangar están a la altura, y cinco cosas delatan la escena. Este brief arregla esas cinco y nada más.

Al terminar:

1. A 10 km de altura se nota que el avión va rápido.
2. El ala es del mismo metal que el fuselaje.
3. Un fallo se lee como un fallo en un segundo.
4. La cámara de torre enseña el cielo, el horizonte y algo que da escala.
5. El cono de Mach es una superficie, no un alambre.

Se entrega: los cambios en `apps/web/src/flight/**`, las capturas nuevas en `docs/cp/img/009/`, el punto de control y un PR contra `main`, abierto y sin fusionar.

No cuenta como entrega: un plan, una lista de ideas, ni un arreglo que solo cambie el encuadre de una captura sin cambiar lo que ve quien juega.

## La vara

La misma del brief 008: una captura cualquiera tiene que pasar por la de un simulador de sobremesa serio a 1080p, o por una foto de ensayos en vuelo de los años cincuenta. Se mide con la misma rúbrica, más cinco preguntas nuevas (en "Verificación").

## Contexto

- La vista 3D está en `apps/web/src/flight/view3d/`. El punto de control 008 tiene la tabla de qué hace cada archivo. Los que más vas a tocar: `camera.ts` y `view.ts` (cámaras), `effects.ts` y `symbols.ts` (efectos y cono de Mach), `aircraft/paint.ts` y `aircraft/model.ts` (el ala), `world/sky.ts` (nubes), `world/layout.ts` y `world/ground.ts` (plataforma), `photo.ts` y `scripts.ts` (fotos y guiones) y `apps/web/scripts/flight-captures.mjs`.
- `pnpm check:flight3d` ya mide capturas, consola, determinismo, rendimiento, memoria, respaldo y peso. Lo amplías; no lo reescribes.
- El modelo de vuelo se detiene en el instante del fallo: después no hay física. `Flight.tsx` mantiene hoy la última imagen 2 s (`END_HOLD_S`).
- Hay margen de rendimiento: el brief 008 midió un percentil 95 de 4.9 ms por fotograma, con un límite de 16.7 ms.
- Lo que cuenta el punto de control 008 y aquí pesa: los cirros se dejan de dibujar cerca del avión porque de cerca eran una mancha borrosa; la cámara de torre se bajó a 9 m para que entrara el horizonte, y aun así no cabe el cielo; el ala refleja un solo trozo de cielo porque es casi plana.

## Alcance

Dentro: las cinco piezas de "Resultado", en el orden de "Prioridad".

Fuera (a Tickets):

- Girar, relieve real, rutas, clima, hora del día, objetivos y carga.
- Sonido, mando de juego, controles táctiles para la vista 3D y teléfono.
- `WebGPURenderer`, postquemador y todo lo que dependa del motor del carril E.
- Compuertas del tren y patas con forma.
- Cualquier cambio en `packages/`, en la lección o en `apps/web/src/i18n/`.
- Dependencias nuevas. Este brief no autoriza ninguna: si crees necesitar una, es una parada.

## Las cinco piezas

### 1 · Velocidad en altura

A 10 km el suelo casi no se mueve, y eso es lo real. No se arregla falseando nada: se arregla poniendo cerca del avión algo que esté quieto en el mundo.

- **Cámara de paso,** la tercera cámara. Se planta en un punto fijo del aire, por delante del avión y algo a un lado, y lo ve llegar, pasar y alejarse a su velocidad real. Cuando el avión se aleja, se planta de nuevo por delante. No se mueve entre un plante y otro: esa es la regla que la hace honesta. Su posición es una función pura del estado de la vista, con su prueba.
- **Nubes.** Cúmulos sueltos de buen tiempo, con la base entre 2500 y 3500 m, que cubran menos del 15 % del cielo, con volumen y con su sombra en el suelo. Y, a la altura de crucero, jirones finos entre 9 y 11 km que se puedan cruzar de cerca sin que se vean como una mancha. Las nubes están quietas en el mundo: no hay viento.
- **Orden de sacrificio dentro de esta pieza.** La cámara de paso es obligatoria y va primero. Las nubes son lo más difícil de este brief: si tras dos rondas del revisor no alcanzan la vara, se quitan, se dice, y quedan los cirros de hoy. Mejor ninguna nube que nubes de algodón.

### 2 · El ala es metal

Hoy el ala se lee como una plancha de plástico azulado junto a un fuselaje de aluminio. La causa es que es casi plana y refleja un solo trozo de cielo.

- El ala y el fuselaje tienen que leerse como el mismo material bajo la misma luz, desde arriba, desde atrás y desde abajo.
- Lo que rompe el reflejo único en un ala real: la curvatura del perfil, el ligero abombado de cada chapa entre costillas, las líneas de remaches, las juntas de alerones y flaps, y un borde de ataque de otro acabado. Todo eso es dibujo sobre una geometría que no cambia: la envergadura, las cuerdas, la flecha y el espesor siguen siendo los de `Aircraft`, y la prueba de geometría del brief 008 tiene que seguir pasando sin tocarla.
- Comprueba que lo que el metal refleja por debajo es el suelo del desierto y no un cielo que sigue bajo el horizonte.
- Prohibido resolverlo pintando el ala de gris mate o bajándole el metal: tiene que seguir siendo aluminio pulido.

### 3 · El fallo se lee como fallo

Hoy un choque deja el avión entero, sobre sus ruedas, dentro de una nube de polvo, con 450 km/h en pantalla.

- **Choque contra el suelo.** La toma final enseña restos, no un avión aparcado: el avión partido en pocas piezas grandes (morro, alas, cola), repartidas hacia delante sobre una marca en el suelo, con polvo, una columna de humo oscuro y fuego solo si quedaba combustible. Cuánto se reparten los restos sale de la velocidad del impacto; el fuego, del combustible que quedaba. Son funciones puras, con su prueba.
- **Rotura del ala en vuelo.** Las semialas se separan y quedan atrás durante la toma final.
- **Aterrizaje duro.** El avión queda sobre la panza, con el tren roto y polvo.
- **Las lecturas** dejan de parecer en vivo cuando el modelo se ha detenido: sobre ellas aparece `En el momento del fallo`, y arriba, en el centro, el título del resultado, con las cadenas del informe que ya existen.
- **La cámara** se suelta del avión y queda fija, en tres cuartos, a una distancia desde la que se vea el conjunto.
- **La toma final** puede durar hasta 4 s y se salta con cualquier tecla.
- Todo esto es dibujo y no toca el estado: el modelo ya terminó. La frase de la pausa lo dice (abajo, en "Cadenas").
- Prohibido: una onda expansiva, destellos, trozos que rebotan como goma, el piloto, y cualquier cosa que sugiera que la vista calculó la rotura.

Si no alcanza: primero el choque contra el suelo, después la rotura del ala, después el aterrizaje duro.

### 4 · La torre y la escala en tierra

- **Una torre de control y dos hangares** junto a la plataforma, a escala real, con su sombra en el suelo. Formas sencillas y materiales sobrios: chapa, hormigón, vidrio. Sin rótulos.
- **En la plataforma,** lo que da escala y uso: líneas de rodaje, un puesto de estacionamiento marcado, manchas y huellas. Que no acabe en un borde recto y limpio.
- **La cámara de torre** va a la cabina de la torre. Regla de encuadre: con el avión por debajo de 300 m, el horizonte queda siempre dentro del cuadro, con cielo por encima. Tiene su prueba. El zum deja de perseguir un tamaño fijo del avión si para eso pierde el horizonte.
- El hangar de la página gana con esto: el avión ya no está en una explanada vacía.

### 5 · El cono de Mach

Una superficie translúcida y fina, con el borde más marcado que el interior, en lugar de la elipse con doce radios. El ángulo sigue siendo `asin(1/M)`, calculado, solo por encima de Mach 1 y solo con la capa de fuerzas encendida. Justo por encima de Mach 1 es casi un disco: que se lea como un frente, no como una rueda.

## Cadenas

Nuevas, con la misma clave en los dos idiomas, en `apps/web/src/flight/strings.ts`:

| Elemento | Español | Inglés |
| --- | --- | --- |
| Cámara 3 | Cámara de paso | Fly-by camera |
| Sobre las lecturas, tras un fallo | En el momento del fallo | At the moment of the failure |
| En la pausa, sustituye a la frase actual | Las estelas, el polvo, las nubes, los restos de un fallo y el movimiento de la cámara son dibujo guiado por el modelo. | Contrails, dust, clouds, the wreckage of a failure and camera motion are drawing driven by the model. |

La tecla `C` recorre ahora las tres cámaras: persecución, paso y torre.

## Dirección de arte

Los tokens del brief 008, con los valores finales que anota el punto de control 008. Añade solo estos, como punto de partida:

| Token | Valor | Papel |
| --- | --- | --- |
| `concrete` | #9C9A94 | Torre y zócalos de los hangares |
| `sheet-metal` | #A9ADB0 | Chapa de los hangares, mate |
| `smoke` | #2A2826 | Humo de un choque |
| `cloud` | — | Sin valor fijo: blanco iluminado por el sol y el cielo del modelo de atmósfera, con la base más oscura |

El atrevimiento sigue gastándose en un solo sitio: el metal del avión.

## Ingeniería

Pistas **sin verificar**; confírmalas y anota lo que resulte distinto.

- **Nubes con volumen.** Lo habitual es marchar un rayo por una capa de densidad hecha de ruido, a media resolución, y componerla con la profundidad de la escena. Tienes unos 10 ms de margen por fotograma. Las nubes tienen que recibir la misma luz y la misma bruma que el resto (el modelo está en `world/atmosphere.ts`), o se verán pegadas encima.
- **La sombra de las nubes y de los edificios** en el suelo: el suelo ya lee una máscara para la sombra del avión. Lo que está quieto en el mundo se puede hornear al cargar.
- **Trampa de la cámara de paso:** si se planta según el reloj de pared, una foto de un instante deja de ser repetible. Guárdala en el estado de la vista, que avanza con los pasos fijos del modelo, como el polvo y la estela.
- **Trampa de los restos:** que salgan del último estado del modelo y de constantes declaradas, no de números al azar distintos cada vez. La misma caída da siempre la misma foto.
- **Trampa del ala:** un mapa de normales demasiado fuerte convierte el metal en papel de aluminio arrugado. El abombado real de una chapa es de décimas de grado.
- **Trampa del peso:** las texturas se siguen generando por código. Ninguna imagen ni modelo de terceros.
- **El rendimiento se mide con la máquina libre.** La última medida del brief 008 salió el doble de lenta porque la GPU se usaba a la vez para mirar fotos.

## Honestidad

Todo lo del brief 008 sigue en pie. En particular:

- Escala 1:1 y tiempo real. La cámara de paso no acelera nada: enseña la velocidad que hay.
- Las nubes y los edificios no existen para el modelo: no frenan, no chocan y no tapan la pista. Colócalos de modo que el avión no pueda atravesar un edificio en un vuelo normal: ninguno a menos de 150 m del eje de una pista.
- Los restos de un fallo son dibujo, y la pausa lo dice.
- En el punto de control: la tabla de efectos del 008, ampliada con los nuevos y la variable que guía cada uno.

## Prohibido

Lo del brief 008, y además:

- Velocidad falsa de cualquier tipo: nubes que corren, suelo que se desliza, cámara de paso que se mueve hacia el avión.
- Arreglar una captura cambiando solo su encuadre.
- Edificios con rótulos, banderas o insignias, y vehículos de juguete.
- Tocar la prueba de geometría del brief 008 para que pase.

## Prioridad

1. La cámara de paso.
2. El choque contra el suelo.
3. El ala.
4. La torre, los hangares y la cámara de torre.
5. El cono de Mach.
6. La rotura del ala y el aterrizaje duro.
7. Las nubes.
8. La plataforma con marcas y huellas.

Lo que se quede fuera va a Tickets, dicho con claridad.

## Verificación

El ciclo del brief 008: dibujar, capturar, mirar, corregir y repetir.

**Capturas.** `pnpm check:flight3d` rehace las del brief 008 y añade: una tira de la cámara de paso a 10 km, el choque, la rotura del ala, el aterrizaje duro, la torre con el avión en la carrera, el ala desde arriba y desde abajo, el cono de Mach a Mach 1.05 y a Mach 1.3, y una foto cruzando la capa de nubes si las hay. Al repositorio van como mucho 20 imágenes y 8 MB, en `docs/cp/img/009/`. Las del 008 se quedan como están: son el antes.

**La rúbrica** del brief 008, más cinco preguntas:

- En la tira de la cámara de paso, ¿se ve el avión cruzar el cuadro?
- ¿El ala y el fuselaje son el mismo metal?
- ¿El fallo se entiende en un segundo, sin leer?
- Desde la torre, ¿hay cielo, horizonte y algo que dé escala?
- ¿El cono de Mach parece un frente en el aire y no una ayuda de depuración?

**El revisor.** Un subagente de contexto limpio recibe solo las capturas, la vara y la rúbrica, y lista lo que no alcanza. Que sea un modelo distinto del que construye si está disponible (Fable 5.2); si no, Opus 5.5. Tres rondas como mucho. Otro revisor pasa `REVIEW.md` sobre el código.

## Checks de aceptación

Cada uno con su salida real en `docs/cp/009.md`.

1. **Física intacta.** `git diff --stat origin/main...HEAD -- packages/` no devuelve nada.
2. **Lo de siempre.** `pnpm test`, `pnpm typecheck` y `pnpm lint` pasan, `pnpm validate` no cambia el informe y la aplicación compila. Si una prueba del brief 008 comprueba algo que este brief cambia a propósito (la altura de la cámara de torre, la duración de la toma final), se actualiza y se lista en el punto de control con el motivo. La prueba de geometría no se toca.
3. **Cámara de paso.** Una prueba comprueba que entre dos plantes su posición en el mundo no cambia, que solo se vuelve a plantar cuando el avión ya pasó, y que nunca queda bajo el suelo. En la tira a 10 km, el centro del avión recorre al menos el 40 % del ancho del cuadro; la cifra sale del informe.
4. **Fallos.** Para cada tipo de fallo que dibujes: su función pura y su prueba. Sin combustible no hay fuego; a más velocidad de impacto, más lejos llegan los restos; el estado del modelo es idéntico antes y después de la toma final.
5. **Torre.** Una prueba comprueba la regla del horizonte para un avión en la pista y para uno a 300 m.
6. **Cono de Mach.** El ángulo sigue siendo `asin(1/M)`.
7. **Nubes,** si se quedan: una prueba comprueba que cubren menos del 15 %, que no se mueven en el mundo y que su sombra cae donde manda la dirección del sol.
8. **Edificios.** Una prueba comprueba que ninguno está a menos de 150 m del eje de una pista.
9. **Cadenas.** Mismas claves en los dos idiomas, y ninguna cifra dentro de una cadena.
10. **`pnpm check:flight3d`** termina sin error: consola limpia, determinismo, memoria estable en tres vuelos, respaldo sin WebGL y a 390 px, y la lección sin cargar three.
11. **Rendimiento.** Percentil 95 del tiempo de fotograma de 16.7 ms como mucho a 1920 × 1080, con la GPU real y la máquina libre, en el vuelo guionizado y en un vuelo que cruce las nubes. Si solo pudiste medir por software, queda como "no medido".

## Compuerta y autonomía

Una sesión autónoma con **una sola compuerta al final**, igual que el brief 008.

- Decide tú los detalles que este brief no fija y anótalos en el punto de control.
- Al terminar cada punto de la lista de prioridad: commit, push y punto de control al día, con su sección "Siguiente".
- La compuerta, "Pulido 3D": el PR abierto con el CI en verde, el punto de control completo y el servidor de desarrollo en marcha, con la dirección escrita. Es de producto: el dueño lo vuela. El PM comprueba que la física sigue intacta y mira las capturas.

Paradas aceptables antes de la compuerta: que el PR 14 no esté en `main`, una dependencia nueva, la necesidad de cambiar algo en `packages/` o en un archivo que no es de este carril, un recurso ajeno de licencia dudosa, o una decisión de dirección.

## Terminado cuando

- [ ] Los once checks están en `docs/cp/009.md` con su salida real.
- [ ] Las capturas están en `docs/cp/img/009/`, con las del 008 intactas.
- [ ] Los dos revisores pasaron y sus hallazgos están listados con lo que se hizo con cada uno.
- [ ] El punto de control dice, pieza por pieza, qué alcanza la vara y qué no, y lista los Tickets.
- [ ] El uso de tokens y el tiempo están anotados por pieza.
- [ ] El PR está abierto, sin fusionar.

## Modelo y esfuerzo

Opus 5.5 con `/effort high`. La estructura ya existe y el trabajo es acotado, de varios archivos, con trampas de signo y de orden de dibujo donde importa que el modelo cace sus propios errores. Fable hizo la pieza nueva; para pulir sobre ella se vuelve a Opus.

Las búsquedas de documentación, con Sonnet 5.5 o Haiku 5.5.

## Idioma

Respuestas al dueño en español. Código, commits y nombres en inglés. La interfaz, bilingüe.

## Cierre

Tiene que sentirse igual que hoy, sin las cinco cosas que rompían el encanto.

Prueba de aceptación, en primera persona: subo a 10 km, cambio a la cámara de paso y veo mi avión cruzar la pantalla como una bala. Miro el ala desde atrás y es metal. Lo estrello a propósito y no me hace falta leer nada para saber qué pasó. Cambio a la torre en el siguiente despegue y veo el avión contra el cielo, con la torre y los hangares dando la medida de todo.
