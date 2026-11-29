# FINANCE.TRACK — Plan ahorro

**Estado:** primera interfaz creada en `feature/finance-plus-unification`; persistencia, IA, APIs automáticas y automatización AGENT pendientes.
**Nombre del módulo:** Plan ahorro.
**Navegación:** módulo único que reúne VERA:AHORRO y Comparador. Ruta canónica `/plan-ahorro`; las rutas anteriores redirigen a esta.

## 1. Principios de producto

- Free debe poder configurar su hogar, crear y editar listas, comparar precios básicos cuando existan fuentes autorizadas y consultar estimaciones básicas.
- Plus amplía la inteligencia, el análisis, el seguimiento y la automatización; no bloquea la administración básica de compras.
- El usuario puede completar preguntas avanzadas opcionales aunque sea Free. Si pasa a Plus, sus respuestas se reutilizan sin repetir el cuestionario.
- El cuestionario no exige nombres reales ni datos sensibles innecesarios.
- Toda propuesta generada automáticamente es un borrador que el usuario revisa. Ninguna modificación guardada por VERA AGENT se aplica sin aprobación.
- No se inventan precios, stock, promociones, cotizaciones, cobertura ni ahorro.

## 2. Configuración obligatoria del hogar

La primera entrada exige completar una configuración antes de utilizar el módulo. Se permite combinar dos métodos:

1. **Integrantes individuales:** identificador opcional y rango de edad.
2. **Cantidades por rango:** 0–5, 6–12, 13–17, 18–64 y 65+.

El usuario puede utilizar uno de los métodos o ambos.

### Preguntas esenciales — Free y Plus

- composición del hogar;
- frecuencia de compra;
- presupuesto aproximado y moneda;
- categorías habituales;
- productos que compra habitualmente;
- productos que prefiere evitar;
- localidad o código postal escrito manualmente para orientar la cobertura, sin GPS obligatorio.

### Personalización avanzada — opcional para todos

- marcas preferidas;
- comercios habituales;
- prioridades entre precio, calidad, marca y comodidad;
- aceptación de sustitutos;
- productos de reposición frecuente;
- hábitos y necesidades de compra por integrante, cuando el usuario quiera indicarlos.

Free puede responder estas preguntas. Plus puede utilizar esas respuestas para análisis avanzados y VERA AGENT. La actualización de plan no debe exigir volver a completar el cuestionario.

## 3. Lista de compras

Después de la configuración, el sistema prepara una propuesta inicial basada en las respuestas y productos habituales. Se presenta como borrador, no como compra obligatoria.

La tarjeta debe permitir:
- agregar, quitar y editar productos;
- cambiar cantidades y unidades;
- marcar productos comprados;
- guardar y reutilizar listas;
- ajustar presupuesto y moneda;
- revisar y aprobar las propuestas de VERA.

La lista debe persistir en la cuenta y sincronizarse entre dispositivos antes de considerarse funcionalmente terminada. La primera interfaz actual aún no persiste datos.

## 3.1 Selección visual de productos

- Las categorías se presentan como tarjetas seleccionables.
- Cada categoría ofrece sugerencias visuales de productos habituales y el usuario puede agregarlas con un toque.
- Se mantiene la opción de escribir un producto personalizado.
- Cada línea de la lista admite un código EAN opcional para identificar exactamente el producto y habilitar la consulta automática de precios.
- No se deben inventar códigos de barras ni asumir que dos productos con nombres similares son idénticos.

## 3.2 Buscador, lista y canastas

La experiencia principal pasa a un buscador único de productos. Los resultados y productos personalizados se agregan a la lista de compras; no se mantiene un catálogo de sugerencias separado como flujo principal.

La lista de compras contiene únicamente necesidad y cantidades:
- nombre, cantidad y unidad;
- estado comprado/no comprado, con alternancia reversible;
- EAN opcional;
- selección explícita de productos para preparar una canasta.

Una canasta es una simulación independiente que conserva una fotografía de los precios elegidos:
- producto, cantidad, unidad, comercio/marketplace, precio unitario, subtotal y enlace opcional;
- moneda, nombre y fecha de captura;
- los importes guardados no se actualizan cuando cambian los precios publicados.

Free puede conservar hasta 2 canastas; Plus no tiene límite de canastas guardadas. El límite de Free debe validarse también en servidor/DB, no solamente en la interfaz.

## 3.3 Presupuesto y proyección

El presupuesto se interpreta por período de compra, según la frecuencia seleccionada. Para proyectar a meses se utiliza una aproximación de 4,33 períodos semanales, 2,17 quincenales y 1 mensual. La frecuencia "según necesidad" se muestra como estimación de un período mensual y debe advertirse como supuesto.

Mostrar por separado:
- presupuesto del período;
- gasto de la canasta;
- diferencia disponible o exceso;
- proyección acumulada de 1 a 12 meses.

La diferencia positiva es potencial, no ahorro confirmado. El ahorro confirmado requiere registrar o verificar el precio real pagado. El dinero reservado para una meta continúa siendo una métrica separada.

Las recomendaciones automáticas de menor total solo se presentan cuando las canastas contienen exactamente los mismos productos, cantidades, unidades y moneda. VERA con análisis contextual (calidad, envío, preferencias, sustituciones) queda pendiente de integración real.

## 4. Comparador integrado

El comparador deja de ser una sección independiente y forma parte de Plan ahorro.

Free:
- búsqueda y comparación básica de productos y listas;
- coincidencias exactas separadas de alternativas;
- fuente, fecha, comercio, moneda y cobertura visibles;
- aviso cuando falten datos o estén desactualizados.

Plus:
- análisis avanzado de canastas;
- optimización entre comercios y alternativas;
- historial ampliado y seguimiento de precios;
- alertas y recomendaciones personalizadas.

La primera integración automática implementada en la rama consulta por EAN la API pública Superprecios Claros, que procesa datos SEPA diarios. Devuelve precio efectivo/lista, comercio, región y fecha. El servicio informa que actualiza diariamente y expone archivos JSON por EAN/región; no es una API oficial del Estado. La consulta se limita inicialmente a Argentina y necesita EAN válido. La fuente manual CSV/GZ queda como alternativa avanzada opcional, no como requisito del flujo principal.

La selección de país y ubicación ya está incorporada en la configuración inicial. Para países sin proveedor verificado, la interfaz informa que la consulta automática aún no está disponible y no mezcla precios de otros mercados.

La optimización debe incluir costos conocidos de envío, mínimos y traslado. Si esos costos no están disponibles, se muestran como desconocidos y no se afirma que una opción sea la más barata en costo total.

## 5. APIs y fuentes de precios

Arquitectura propuesta:

`Fuentes autorizadas → adaptadores → normalización → calidad/frescura → comparación → Plan ahorro`

Prioridades:
1. SEPA / Precios Claros: fuente prioritaria para supermercados argentinos, sujeto a validar el recurso concreto, frecuencia efectiva, licencia y uso comercial.
2. La Canasta: fuente complementaria; la beta actual requiere carga manual de CSV/GZ. Confirmar los permisos del archivo diario antes de automatizar o almacenar.
3. Procesadores derivados de SEPA: candidatos auxiliares, nunca contabilizados como fuentes independientes.
4. Marketplaces y feeds de comercios: solo con API/feed y términos que permitan expresamente comparación comercial, almacenamiento, presentación y enlaces.

Mercado Libre no se integra para comparación transversal sin autorización contractual o escrita aplicable. No scraping. No depender de una API comunitaria hasta auditar disponibilidad, límites, costos, licencia y continuidad.

Cada observación debe conservar fuente, fecha publicada, fecha de captura, comercio/sucursal o zona disponible, producto/presentación, moneda, disponibilidad y condiciones promocionales. Los precios vencidos no se presentan como actuales.

## 6. Ahorro y monedas

El módulo debe utilizar el catálogo de monedas del Conversor, no mantener una lista fija duplicada. Las conversiones deben usar las cotizaciones disponibles en FINANCE.TRACK y mostrar proveedor, fecha y advertencias.

Separar siempre:
- ahorro potencial/estimado;
- ahorro confirmado con precio real de compra;
- dinero efectivamente reservado para una meta.

Una equivalencia en otra moneda no constituye ahorro. Las proyecciones no son promesas ni predicciones.

## 7. VERA AGENT — Plus

Capacidades previstas:
- preparar listas según hogar, frecuencia y preferencias;
- revisar listas y presupuestos periódicamente;
- detectar variaciones de precios con datos recientes;
- proponer sustituciones y oportunidades;
- preparar escenarios de compra y reportes;
- mantener seguimiento de objetivos y presupuesto.

Puede analizar y preparar propuestas automáticamente. Toda modificación de listas guardadas, presupuestos, movimientos, cuentas u otros datos requiere aprobación explícita. No realiza compras ni transferencias.

## 8. Estado de implementación

- **Implementado en rama:** ruta `/plan-ahorro`, navegación unificada, redirecciones de rutas anteriores, configuración del hogar, buscador de productos con sugerencias y alta manual, lista separada de canastas, marcado reversible de productos comprados, selección de artículos para simular, captura manual de comercio/precio/enlace y fotografía de precios por canasta, límite visual de 2 canastas Free, proyección de diferencia por frecuencia y meses, y recomendación automática del menor total cuando las canastas son comparables.
- **Pendiente:** persistencia real por cuenta en Supabase (modelo, migración, RLS y validación server-side del límite Free), pruebas de build, conectar las cotizaciones automáticas al flujo de canastas, catálogo real de productos, VERA contextual, datos de marketplaces autorizados y verificación de ahorro pagado.
- **Importante:** las canastas creadas por la nueva interfaz todavía viven en el estado de la pantalla y se pierden al recargar. No se modificó la base de datos ni se desplegó producción.
- **No desplegado:** no hay cambios de producción ni modificaciones aplicadas a Supabase.
- No presentar las funciones pendientes como activas.

## 9. Criterios de aceptación

- La configuración inicial es obligatoria y puede combinar integrantes individuales y cantidades.
- Free puede usar listas y comparador básico.
- Las preguntas avanzadas son opcionales para Free y se conservan al pasar a Plus.
- La lista se genera como borrador y es editable.
- Lista y hogar persisten de forma segura y están protegidos por RLS antes del lanzamiento.
- El comparador distingue coincidencia exacta, alternativa, dato histórico y dato actual.
- Cada precio tiene fuente y fecha.
- Los cálculos de ahorro separan potencial, confirmado y reservado.
- VERA AGENT requiere aprobación para aplicar cambios.
