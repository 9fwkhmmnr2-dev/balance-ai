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

- **Implementado en rama:** ruta `/plan-ahorro`, navegación unificada, redirecciones de rutas anteriores, formulario inicial, ambas modalidades de integrantes, preguntas avanzadas opcionales, selector de país con campos de ubicación adaptados, categorías en tarjetas, sugerencias visuales de productos, lista editable en memoria con EAN opcional, endpoint de consulta automática por EAN para Argentina e integración visual del comparador. La carga manual queda como alternativa opcional.
- **Pendiente:** persistencia segura en Supabase, migraciones/RLS, generación real de lista con VERA, catálogo visual completo de productos con búsqueda por nombre y EAN, integración automática de fuentes para otros países, comparación de listas con resumen de totales por comercio, catálogo de monedas para proyecciones, análisis de ahorro y AGENT.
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
