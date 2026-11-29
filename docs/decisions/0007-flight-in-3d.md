# 0007 · El vuelo se ve en 3D

Fecha: 27 de noviembre de 2026. Decide: el dueño. Los detalles (mundo, aspecto del avión y motor gráfico) los propone el PM por encargo suyo; el dueño puede cambiar cualquiera.

## Contexto

El primer vuelo (brief 006) se fusionó hoy en `main` con el PR 12. Su física está auditada: el PM la rehízo entera con código propio y coincidieron las siete cifras del vuelo guionizado.

La compuerta de producto no pasó. El dueño lo voló el 21 de noviembre y dijo que "deja mucho pero mucho que desear" y que "inclusive es hasta en 2D". El PM lo voló también, en un navegador sin pantalla, y vio lo mismo: un tubo con flechas sobre un fondo gris, y un tramo central de tres o cuatro minutos en que nada se mueve.

La causa es del brief 006, no de quien lo construyó. La vista de perfil con aspecto de lámina técnica, y su lista de prohibidos (sin partículas, sin estelas, sin movimiento de cámara), fueron propuesta del PM. Sirvieron para tener en una semana una física que se puede comprobar. No sirven como producto.

El dueño pide un producto profesional en toda regla, y que no se dedique esfuerzo al teléfono por ahora.

## Decisión

1. **El vuelo y el hangar se ven en 3D.** La lámina de perfil se conserva como segunda vista y como respaldo.
2. **La física no cambia.** El modelo sigue siendo el de la decisión 0005: una masa con sus cuatro fuerzas en un plano vertical. La vista 3D solo lee su estado. Por eso este paso no necesita una auditoría nueva de la física.
3. **Tres escalones, de uno en uno.** Primero verlo en 3D (brief 008). Después, girar: alabeo y viraje, con física nueva y su auditoría. El vuelo completo, con momentos y barrenas, queda para más adelante, porque casi todo sería estimado.
4. **El mundo es un campo de pruebas inventado,** un valle desértico de fondo llano. El modelo vuela sobre suelo llano a altura cero, y ese mundo lo es de verdad. La página dice que es inventado.
5. **El avión se viste como un prototipo de caza de mediados de los años cincuenta.** Es la época de los datos y la forma real de lo que vuela. Lo que el modelo no calcula (cola, cabina, tomas, tobera, tren) se dibuja, y la página deja ver qué es cálculo y qué es dibujo.
6. **Los efectos visuales se permiten si los guía una variable del modelo** y se declaran como dibujo. Esto sustituye, para la vista 3D, la lista de prohibidos del brief 006. Sigue prohibido cambiar la física para que "se sienta mejor".
7. **Motor gráfico:** three.js con `WebGLRenderer` sobre WebGL 2.
8. **Escritorio primero.** La vista 3D se diseña para el portátil. En el teléfono basta con que la página cargue.
9. **Carril F,** con el brief 008. Hereda la página de vuelo del carril D, que está cerrado, y puede añadir las dependencias que su brief nombra. Corre con Fable 5.2 y `/effort high`, con revisores en Opus 5.5.
10. **Fechas.** La del 29 de noviembre (taller de motor, rutas y objetivos) queda sin efecto. Se pone fecha nueva cuando el dueño haya volado el 3D. El carril E sigue en pausa en su compuerta 2.

## Evidencia

- La prueba de producto del dueño del 21 de noviembre, y la del PM con capturas a tamaño de teléfono y de escritorio.
- El PR 12: 128 pruebas en verde y siete cifras rehechas por el PM.
- Los cuatro navegadores principales dibujan WebGL 2, y three.js mantiene `WebGLRenderer` como camino estable mientras centra las novedades en `WebGPURenderer` (manual de three.js, "WebGPURenderer").
- En modo sin pantalla, Chromium no expone WebGPU por defecto; WebGL sí se puede dibujar y capturar. La sesión que construye revisa su trabajo con capturas, así que esto pesa.
- Ya hay simuladores de vuelo que corren enteros en el navegador con three.js.

## Alternativas descartadas

- **Pulir la vista de perfil.** Añadir nubes, paralaje y reloj acelerado mejora el tramo central, pero no cambia lo que el dueño rechazó.
- **Relieve real de Panamá.** Es gratis y está publicado como datos abiertos. Pero el modelo no conoce el relieve: el avión atravesaría los cerros o habría que alterar el terreno real. Y un lugar real sin su ciudad ni sus edificios se lee como un error. Tiene sentido cuando el avión pueda girar y el modelo conozca el suelo; queda como Ticket.
- **Un avión de aspecto furtivo.** Es el gusto del dueño, pero lo que hoy vuela es un cuerpo de revolución con un ala. Vestirlo de otra cosa sería dibujar un avión que el modelo no calcula. Llegará cuando el taller permita otras configuraciones.
- **`WebGPURenderer` desde el principio.** Es el futuro de three.js, pero hoy complica justo la revisión con capturas. El renderizador queda aislado en un módulo para cambiarlo después.
- **Empezar por los giros.** Añade física sin resolver la queja, que es de aspecto.

## Riesgos aceptados

- **Que el avión generado por código no alcance la vara.** Es la pieza más difícil sin un artista. Se compensa con capturas, una rúbrica y un revisor que solo ve las imágenes.
- **Vestir el avión con piezas que el modelo no calcula.** Se compensa con la capa "qué calcula el modelo" y con la nota del hangar.
- **Una sesión larga con un solo punto de parada.** Se compensa con commit, push y punto de control al día al final de cada fase.

`post hoc`: no aplica. No es una decisión sobre datos ni sobre métricas.
