# 0008 · Arena de drones: armas tu dron y peleas contra bots

**PROPUESTA. No está decidida.** Borrador del carril de estudio, 10 de diciembre de 2026, para que el dueño lo acepte, lo cambie o lo descarte. Decide: el dueño. Los detalles los propone el estudio `docs/studies/003-drone-arena.md` (entregado como `studies/003-drone-arena.md`; el 002 ya es del carril E).

## Contexto

El vuelo en 3D (brief 008) se fusionó con el PR 14. El dueño lo voló y le gustan el vuelo y la física. El 30 de noviembre dijo que el taller de drones es lo siguiente, y el 1 de diciembre cómo lo imagina: armas tu dron, saltas a pelear de inmediato y, a fuerza de derribos, llegas a los jets.

Con el PM quedó acordado el orden: primero contra bots; después tu diseño contra diseños de otros pilotados por la máquina; PvP en vivo solo si lo anterior engancha. Y dos reglas: las estadísticas salen de la física, y las armas son mecánica de juego genérica.

El estudio probó en aislado lo más arriesgado (un cuerpo rígido con seis grados de libertad en el bucle del repositorio) y buscó datos medidos, productos parecidos y costes.

## Decisión

1. **Se abre el carril G, "Arena de drones", con el brief 010.** Su resultado es el escalón 1: taller, una arena, partidas de 3 minutos contra tres bots y progreso por derribos.
2. **El primer aparato es un multirrotor.** El ala fija llega después, junto con el modelo de viraje que también necesitan los jets.
3. **Ninguna estadística de juego es una tabla.** Masa, autonomía, empuje sobre peso, viraje y velocidad salen de las piezas (batería, motor, hélice y bastidor) a través del modelo, y cada una tiene su prueba. Las hélices que el jugador puede elegir son hélices medidas.
4. **El dron que se vuela es pequeño y se muestra como `estimated`.** El modelo se valida con la clase de dron para la que hay medidas de aparato entero (alrededor de 1.3 a 1.5 kg con hélices de unas 10 pulgadas), con el criterio de la decisión 0001 y con datos reservados como en la 0004. Lo que caiga fuera de lo comparado se ve como estimado (regla de evidencia 9).
5. **Derribar es una regla de juego.** Un marcador genérico de corto alcance, con alcance, cadencia y puntos de impacto de una tabla declarada. Su módulo pesa y consume, y eso sí es física. Quedan fuera, siempre: armas reales, guiado, cabezas de guerra, contramedidas y cómo burlar defensas. Es la misma frontera de la decisión 0005, punto 5.
6. **La arena es un recinto inventado, y la página lo dice.** Como el campo de pruebas de la decisión 0007.
7. **Los bots vuelan la misma física con las mismas cuatro palancas que el jugador.** Ni fuerzas propias ni información que el jugador no tenga.
8. **El jet es una meta visible y bloqueada.** No entra a la arena hasta que exista el escalón de alabeo y viraje de la decisión 0007 (punto 3), que es un carril aparte con su auditoría.
9. **Web primero.** Steam, si acaso, como envoltorio posterior. Los escalones 2 y 3 no se abren con esta decisión: cada uno tendrá la suya, con datos de uso del anterior.
10. **Dos compuertas.** Una técnica, con el modelo, sus pruebas y el prerregistro de la validación; la audita el PM. Otra de producto, con la arena jugable; la prueba el dueño.

## Evidencia

- **La prueba de riesgo** (`spike/README.md`, salida en `cp/010-study.md`): 22 pruebas nuevas contra resultados conocidos y las 201 anteriores intactas. Un giro sostenido de 60 s queda a 1.3e-9 m del círculo exacto, con orden observado 4.007. La batería se vacía a los 822.017 s frente a los 822.014 s del balance de energía. Una página de three.js vuela una caja a tiempo real en un navegador sin pantalla.
- **El intercambio que promete el producto existe en el modelo:** con la batería de 0.45 a 3.0 A h, la autonomía en sostenido va de 8.5 a 25.5 min y el empuje sobre peso de 3.28 a 1.69. A plena potencia las baterías pequeñas duran entre 114 y 215 s: una partida de 3 minutos cae donde la batería decide.
- **Datos medidos:** la base de datos de hélices de UIUC y el ensayo de multicópteros de la NASA en Ames (estudio, sección 4).
- **Comparables:** siete juegos de combate de drones en Steam, cinco de ellos con 20 reseñas o menos. Ninguno deriva sus estadísticas de piezas con física comprobable, y ninguno de los que se abrieron se juega en el navegador (estudio, sección 7).

## Por qué

- Es lo que el dueño pidió, en el orden que reduce el riesgo: no hace falta ni un servidor ni un solo jugador más para saber si engancha.
- Lo que distingue al proyecto (física con medidas detrás y honestidad sobre lo estimado) es justo lo que los parecidos no tienen.
- La pieza difícil ya está probada en pequeño.

## Alternativas descartadas

- **Empezar por el PvP en vivo.** Es el escalón más caro y el de mayor riesgo, y el riesgo no es técnico: los juegos parecidos no llenan salas.
- **Empezar por el ala fija.** Necesita una arena mucho mayor, no se sostiene quieta y comparte con el jet una física, el viraje, que todavía no existe.
- **Un dron mediano "validado" como protagonista.** Es lento y pesado para una arena pequeña. Se usa como banco de validación.
- **Estadísticas de tabla "para equilibrar".** Rompe la promesa del proyecto, igual que el motor con fórmulas de juego que descartó la decisión 0006.
- **Hacer girar primero al jet y meterlo a la arena.** Deja sin drones lo que el dueño pidió como siguiente paso. Queda como el carril siguiente.
- **Un motor de física de terceros para el vuelo.** Las ecuaciones dejarían de ser nuestras y de poder comprobarse una a una. Puede servir para los choques.

## Riesgos aceptados

- **Que volar no se sienta bien.** Nadie ha tenido la prueba de riesgo en las manos. Es la compuerta de producto.
- **Que casi todo lo que se vuela sea `estimated`.** El dron pequeño gira más rápido de lo que cubren las corridas de hélice leídas. Se dice en pantalla.
- **Que las tablas de la NASA no se consigan.** La validación del dron entero se quedaría en lo que se pueda leer de las figuras, con dos lecturas.
- **Un género con mucha oferta y poca demanda demostrada.** Se compensa con que el escalón 1 cuesta poco y no necesita a nadie más.
- **Tres carriles vivos** (motor en pausa, este, y el de viraje cuando se abra). El reglamento del dueño pide dos de construcción: hay que decir cuál se pausa.
- **Redistribuir filas de datos de UIUC** en un repositorio público sin una licencia explícita en su página.

## Lo que el dueño tiene que contestar antes de firmar

Las ocho preguntas de la sección 9 del estudio. Las que cambian este texto: dron pequeño estimado o mediano validado (punto 4); liga deportiva inventada o estética militar (no cambia la frontera del punto 5); y si el jet queda como meta bloqueada o el carril de viraje va antes (punto 8).

`post hoc`: no aplica. No es una decisión sobre datos ni sobre métricas. El criterio de validación y sus umbrales los fija el prerregistro del carril, antes de abrir los datos reservados.
