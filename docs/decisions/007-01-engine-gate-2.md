# 007-01 · Motor, compuerta 2: lo que quedó decidido antes de calcular, el postquemador v0 y las trece preguntas

Fecha: 10 de diciembre de 2026. Decide: el PM, por delegación del dueño del 10 de diciembre de 2026. Lo escribe la sesión del carril E, con la carpeta cedida por el PM para este archivo. Las decisiones de las preguntas 1, 4 y 7 son **provisionales**: el dueño puede cambiarlas.

Partes `post hoc`: el apartado 2 (postquemador) y las respuestas del apartado 3 se escriben después de ver los resultados de la compuerta 2 y de las tres rondas de revisión. El apartado 1 solo deja en este archivo lo que ya estaba escrito y subido antes de calcular.

## Contexto

La compuerta 2 del brief 007 entregó el motor v0 en el PR 13. No reproduce el J47 dentro del criterio prerregistrado y queda entero como `estimated` (`docs/cp/007.md`, "Compuerta 2", "Resultado"). La sesión dejó trece preguntas para el PM ("Preguntas para el PM, compuerta 2"). Tres rondas de revisión de contexto limpio cerraron sus hallazgos; la tercera recomendó fusionar con condiciones y propuso una respuesta para cada pregunta (su sección 4). `docs/PROCESS.md` pide un archivo de decisión por cada decisión que cambie una regla, un método o el alcance; la pregunta 13 lo señaló.

## Decisión

### 1. Lo decidido el 21 de noviembre, antes de calcular ningún `E` (pregunta 13)

Se mueven aquí, sin cambiar una palabra de su contenido, tres decisiones que vivían solo en el punto de control. El texto completo sigue en `docs/cp/007.md`.

- **La regla de región** ("Regla de región"). Una condición de vuelo cae en una región ensayada del J47 si su Mach está a 0.05 o menos, su presión ambiente a un 10 % o menos y su temperatura ambiente a un 3 % o menos del centro de la región. `validated` exige además diseño cerca del J47, sin postquemador, región comparada con acierto y vueltas entre el 85 % y las mayores ensayadas allí. Escrita y subida (commits 0550826 y c7d9faf) antes de ejecutar el modelo en ninguna condición de ensayo.
- **El cierre del ancla** ("Decisiones tomadas al leer los informes, antes de calcular", puntos 1 a 8). Ancla en la corrida 1 de RM E9G09; el ciclo se cierra con la temperatura medida a la salida de la turbina; trece valores medidos y tres de texto tomados del ancla; un solo coeficiente de tobera, el del ancla; incertidumbres fijadas antes de calcular.
- **El nivel 1 pasa a la compuerta 3.** El cierre del ciclo en cada punto con los rendimientos medidos pide transcribir enteras las tablas de RM E9G28, RM E9L02 y RM E9K10. Se hace en la compuerta 3, y es lo primero que se hace en ella.

### 2. El postquemador v0 (hallazgo N5 de la ronda 2 y pregunta 6)

- **El motor v0 no enciende el postquemador hasta la compuerta 3**, cuando lleguen sus fuentes (RM E50G13, RM E53F10, RM E51E08) y su límite de apagado. Con el postquemador pedido sigue en seco y devuelve `afterburnerLit: false`.
- **Se implementa como primer commit de la compuerta 3**, con sus pruebas reescritas: las dos de N5 y "lights the afterburner of a windmilling engine…".
- **El código de hoy queda como está, y así se declara.** En a9e7d24 el postquemador v0 se enciende en cualquier punto en equilibrio, también en molinete. Sus consecuencias, comprobadas: con gas 0 a Mach 3 el J47 a 11 km da 62.1 kN; al encenderse con poca presión en la tobera el empuje puede caer hasta un 16.2 % del empuje a fondo con postquemador; y en el borde de la sobrevelocidad se apaga de golpe (J47 a 11 km: de +73.1 kN a Mach 4.29 a −137.9 kN a Mach 4.30).
- **Hasta ese commit, ningún carril de vuelo conecta el postquemador del motor v0.**

### 3. Las trece preguntas de la compuerta 2

Las técnicas las decide el PM según la tabla del revisor. Las que piden cambio de código o de contrato quedan como tareas de la compuerta 3; en la pasada del 10 de diciembre no se cambió código.

| # | Pregunta | Decisión | Dónde queda |
| --- | --- | --- | --- |
| 1 | Qué hacer con el fallo del candidato A | **Provisional, del dueño:** fusionar v0 como `estimated` y seguir a la compuerta 3 empezando por el nivel 1. No se adelanta el candidato C por separado. Se da el OK a las descargas del grupo 3 a `.cache/` (117 MB) y a pyCycle en su entorno virtual ignorado por git | Compuerta 3 |
| 2 | `validated` también entre regiones vecinas | No. Se queda "cae en una región": es lo que dice el plan fusionado, y la alternativa supone que el error no crece entre medidas, que es lo que v0 desmiente | Sin cambio |
| 3 | `gas-model-range`: ¿cuarta razón de rechazo y entrada en `limits`? | Cuarta razón de rechazo, `outside-model-range`, y el identificador de fallo documentado en el contrato, versión 3. Sin entrada en `limits`: no es un límite físico con valor y umbral | Tarea de la compuerta 3. El contrato lo cambia el PM |
| 4 | La regla de daño: el J47 calculado se rompe a unos 10 minutos a fondo | **Provisional, del dueño:** se acepta. La regla sigue `estimated` y el límite no se mueve: es texto del informe. La fuente de fluencia se busca en la compuerta 3 | Sin cambio |
| 5 | ¿Sirve este molinete al vuelo? | Sí, como `estimated`. En la compuerta 3 se contrasta con las corridas de pocas vueltas de la tabla I (44 y 45, con empuje neto negativo medido) y con las figuras 8 y 9 de RM E9G09 | Compuerta 3 |
| 6 | ¿Postquemador en v0? | No se enciende hasta la compuerta 3 (apartado 2) | Primer commit de la compuerta 3 |
| 7 | Los rangos de las decisiones no tienen fuente | **Provisional, del dueño:** se aceptan en v0 como juicio declarado. En la compuerta 3 se acotan por donde el modelo tiene soporte (gas sin disociación, turbina sin refrigerar). Cuánto más allá de 1949 puede ir el jugador es alcance del producto y lo decide el dueño | Compuerta 3 y dueño |
| 8 | Masa y tamaño por semejanza geométrica | Se aceptan como `estimated`. Para la compuerta 3 (TM X-2406, CR-159481) quedan dos defectos: ni la compresión ni la temperatura ni el postquemador pesan nada | Compuerta 3 |
| 9 | Incertidumbres propias de empuje y combustible | Se aceptan. Se fijaron antes de calcular y no deciden nada: `u_val` queda por debajo del umbral en los 129 pares de punto y magnitud (comprobado). Según la sonda del revisor, ni con `u_D` cuatro veces mayor acierta una región; esa cifra no la reprodujo la sesión | Sin cambio |
| 10 | El ralentí es la menor velocidad de la tabla I | Se acepta el valor. La etiqueta cambia a "menor velocidad ensayada, tomada como ralentí (juicio)"; no es `measured` | Tarea de la compuerta 3 |
| 11 | Qué es `measured` en la tabla I | Vale la convención: `measured` por fila y la clase de cada columna en la ficha, como ya hacen los coeficientes de las alas. Sin clase nueva | Sin cambio |
| 12 | Las dos desviaciones declaradas | Se aceptan las dos. Ninguna cambia el resultado: 0 regiones aciertan a iguales vueltas y 0 a igual temperatura, y `u_val` no decide ningún punto | Sin cambio |
| 13 | Archivos de decisión | Este archivo (apartado 1) | Hecho |

## Evidencia

- `docs/cp/007.md`: "Compuerta 2", "Compuerta 2, ronda 3" y "Revisión de contexto limpio, ronda 3", con las cifras de arriba reproducidas por la sesión antes de escribirlas.
- Informe de la tercera revisión de contexto limpio sobre a9e7d24, sección 4, del que sale la tabla.
- `docs/studies/002-engine-cycle.md`, generado por `studies/002-engine-cycle/run.ts`.

## Alternativas descartadas

- **Postquemador encendido también en molinete**, como quedó en a9e7d24. No inventa ningún umbral, pero extiende las únicas cifras del motor sin ninguna fuente (1900 K, rendimiento 0.9, 5 % de pérdida, tobera ideal) al régimen donde menos se sostienen, y deja los dos escalones.
- **Declarar fuera de rango solo la combinación de molinete y postquemador.** Devuelve el salto de 1.47 kN en un borde que es un artefacto del modelo, y el contrato no puede decir "fuera de rango": `Evidence` solo tiene dos valores.
- **`validated` entre regiones vecinas** (pregunta 2): descartado arriba.
