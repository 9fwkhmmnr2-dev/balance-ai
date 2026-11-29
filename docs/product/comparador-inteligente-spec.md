# FINANCE.TRACK — Comparador inteligente: especificación técnica

**Estado:** beta funcional con carga manual de La Canasta; no hay actualización automática ni persistencia.
**Rama de trabajo:** `feature/finance-plus-unification`.
**Alcance confirmado:** supermercados + marketplaces; zona ingresada manualmente como localidad o código postal.
**Decisión de producto:** comparación esencial disponible en todos los planes, incluido Free. Las capacidades avanzadas de VERA, historial ampliado y análisis profundo pueden diferenciar Premium, pero no bloquear la comparación básica.

## 1. Objetivo y límites

Comparar precios de productos equivalentes y ayudar a estimar el costo de una compra. El sistema debe separar:
- coincidencias exactas;
- alternativas similares;
- precios declarados por comercios;
- publicaciones de marketplaces;
- precios históricos o vencidos.

No prometer cobertura universal. No inventar precio, stock, envío, promoción ni disponibilidad. No hacer scraping ni reutilizar contenido de proveedores fuera de sus permisos.

## 2. Experiencia

### 2.1 Comparar un producto
Entrada: texto libre y, opcionalmente, EAN/GTIN.
Salida:
- coincidencias exactas en primer lugar;
- sección separada **Alternativas similares**;
- comercio/vendedor, presentación, precio, precio por unidad normalizada, envío si se conoce, moneda, fuente, fecha y enlace de origen;
- advertencias por datos faltantes o desactualizados.

### 2.2 Comparar mi lista
Entrada: lista de Modo Ahorro y zona manual.
Salida:
- total de artículos con precio disponible por comercio;
- cobertura (cantidad de artículos encontrados / total);
- total comparable solo para artículos disponibles en todos los comercios incluidos;
- estrategia de compra dividida solo cuando envío y demás costos conocidos permitan calcularla;
- alternativas similares separadas y opt-in, nunca sustituidas silenciosamente.

### 2.3 Zona
Aceptar localidad o código postal escrito por el usuario. No solicitar GPS ni dirección exacta por defecto. La localidad/CP filtra cobertura regional cuando la fuente soporte ese nivel. Si una fuente exige dirección exacta para devolver resultados cercanos, no enviar una dirección inventada ni inferirla: omitir esa función o pedir una dirección solo en una futura experiencia con consentimiento explícito.

## 3. Fuentes y estado de validación

### 3.1 SEPA / Precios Claros — fuente prioritaria para supermercados

**Estado: fuente pública identificada; disponibilidad actual de archivos y acceso automatizado pendientes de validación.**

Hechos confirmados en fuentes oficiales:
- Argentina.gob.ar enlaza una base de datos abiertos de precios SEPA y describe aproximadamente 12 millones de precios diarios.
- Precios Claros explica que los comercios informan precios por punto de venta, incluyendo precio de lista y hasta dos promociones comunicadas.
- Los datos son suministrados por comercios; el portal oficial aclara que el Gobierno no garantiza su veracidad. La interfaz debe usar la etiqueta **Informado por comercio (SEPA)**, no “precio verificado”.
- La ficha del dataset **Precios Claros - Base SEPA** en Datos Argentina declara **Creative Commons Attribution 4.0** para ese dataset.
- Por separado, el sitio web Precios Claros declara **Creative Commons Atribución 2.5 Argentina** para el contenido de su propio portal. No confundir la licencia del dataset descargable con la del sitio web, y no reutilizar logos, imágenes o marcas de terceros sin autorización.
- El portal permite ingresar dirección manualmente, pero el comparador de FINANCE.TRACK debe priorizar localidad/CP y no usar ubicación automática.

**Pendiente antes de integrar:**
1. Resolver el recurso mediante el catálogo oficial CKAN (sin hardcodear URLs de ZIP) y verificar su `last_modified`, tamaño y URL real.
2. Descargar una muestra autorizada y medir el tamaño completo. La publicación oficial de 2024 estimaba unos 4 GB diarios; por eso no se debe descargar ni procesar el paquete completo dentro de una petición web o una función serverless común.
3. La ficha del dataset muestra CC BY 4.0, pero confirmar el recurso concreto y las obligaciones de atribución antes del uso comercial, almacenamiento, transformación o redistribución.
4. Validar que los recursos se actualicen realmente: el catálogo consultado el 29/11/2026 aún mostraba recursos fechados 21–27/07/2026 y actividad de actualización de hace aproximadamente cuatro meses. La ficha declara frecuencia diaria, pero el listado visible no demuestra que la entrega diaria siga operativa.
5. El enlace ZIP y el PDF de metadata devolvieron 403 al navegador de consulta. Esto no demuestra por sí solo que el recurso esté bloqueado para todos los clientes, pero sí impide afirmar que ya tenemos descarga automatizada funcional.
6. Inspeccionar archivos, esquema, codificación, separadores, tamaños y frecuencia real.
7. Medir cobertura geográfica y campos disponibles para sucursal, localidad, CP, EAN, presentación y promociones.
8. Diseñar ingestión incremental y almacenamiento fuera de tablas transaccionales si el volumen lo exige.


### 3.1.1 Esquema SEPA conocido por la especificación técnica

El anexo técnico oficial define tres CSV dentro de cada paquete ZIP:
- `comercio.csv`: identificadores, razón social, nombre comercial, URL y versión/fecha del paquete.
- `sucursales.csv`: identificador, tipo, dirección, localidad, código postal, provincia y coordenadas; una tienda online también puede figurar como sucursal web.
- `productos.csv`: comercio, bandera y sucursal; `id_producto`; `productos_ean` para distinguir EAN/GTIN real de código interno; descripción, marca, presentación, unidad, precio de lista, precio de referencia y hasta dos promociones con leyendas/condiciones.

Formato documentado: UTF-8, delimitador pipe (`|`), encabezados y CSV dentro del ZIP. No asumir que `id_producto` es siempre un código de barras: solo usarlo como EAN/GTIN cuando `productos_ean = 1`. El precio de referencia del propio SEPA puede aprovecharse, pero debe conservarse la unidad de referencia informada y validarse antes de compararlo.

La especificación técnica disponible es de 2020 y debe cotejarse con la metadata/recurso actual antes de construir el parser.

No consumir el HTML de Precios Claros como si fuera una API pública ni automatizar el sitio mediante scraping.

### 3.1.2 La Canasta — fuente activa de la beta

**Estado: beta funcional con carga manual de CSV/GZ en el navegador; no hay conector automático ni persistencia.**

Comprobaciones públicas realizadas el 29/11/2026:
- El sitio declara recolección diaria de más de 20.000 precios online en cinco cadenas: Carrefour, Jumbo, ChangoMás, Día y Coto. El índice utiliza 1.018 productos de 45 tipos básicos en cuatro cadenas; Coto se recolecta pero no entra al índice por problemas de precios viejos.
- La metodología informa que la canasta contiene productos con código de barras y que los precios sin stock o considerados dudosos se excluyen, sin inventarlos.
- La página publica un CSV comprimido de precios diarios. Se inspeccionó una muestra real del archivo del 28/11/2026 y se validaron sus columnas y registros; el esquema no contiene localidad, CP ni sucursal física.
- La metodología declara uso libre para los archivos y explicita CC BY 4.0 para el ZIP histórico; la página ofrece además el CSV diario comprimido. La beta atribuye los datos a La Canasta. Antes de automatizar, almacenar o redistribuir, confirmar el alcance de la licencia aplicable al CSV diario.
- La cobertura es de precios online de grandes cadenas, principalmente del Gran Buenos Aires. No asumir cobertura nacional ni precios de sucursal física.
- La metodología advierte que el campo `list_price` de Jumbo no es confiable y no debe usarse.

**Pendiente antes de automatizar o ampliar el uso:**
1. Confirmar el alcance de licencia/uso comercial aplicable específicamente al CSV diario antes de almacenarlo, redistribuirlo o automatizar su consumo. La beta atribuye la fuente a La Canasta.
2. Comparar una muestra de registros contra las páginas públicas de los supermercados y documentar diferencias, sin scraping automatizado.
3. Validar la semántica de `unit` y `unit_multiplier` con el diccionario de columnas antes de calcular precio por kg/litro.
4. Identificar un endpoint de descarga diaria estable; la beta requiere que el usuario cargue el CSV/GZ manualmente.
5. Obtener un catálogo verificable de sucursales y localidades si se quiere filtrar por zona.
6. Mantener fuera de la comparación a Coto hasta que la fuente resuelva los precios antiguos que reconoce en su metodología.

La Canasta puede ser una fuente de precios online complementaria independiente de SEPA. No debe confundirse su índice agregado con una cotización individual ni atribuirle cobertura por sucursal si el CSV no la contiene.

**Resultado de inspección de muestra (29/11/2026):** se revisaron los archivos adjuntos con fecha 28/11/2026. El CSV contiene 24.030 filas de cinco cadenas; 17.540 figuran disponibles y con precio positivo, mientras que 6.490 figuran no disponibles. Se identificaron 2.522 precios no positivos, 23.636 EAN/GTIN válidos, 346 códigos que no pasan el dígito de control y 48 filas sin EAN. Hay 8 grupos de EAN repetidos dentro de una misma cadena; conservarlos sin deduplicación automática.

**Hallazgo específico de Coto:** sus 4.226 filas no tienen EAN en la columna principal, pero todas incluyen `extra.product_main_ean`; el validador recupera esos códigos. También contienen mapas de precios por ID de tienda (138.470 entradas agregadas), pero no hay un catálogo verificado ID→localidad/CP, así que esos importes no se pueden presentar como precios locales. El precio principal coincide con el ID de `web_store` en esta muestra.

El archivo no informa moneda, localidad ni CP en columnas dedicadas. Las unidades y `unit_multiplier` se conservan sin calcular precio unitario hasta validar su semántica. `list_price` de Jumbo no se utiliza. El índice trae 36 fechas, hasta el 28/11/2026, y sigue siendo un agregado, no una cotización individual.

El validador local `scripts/validate-la-canasta.mjs` lee CSV/GZIP, revisa encabezados y estructura, recupera el EAN de Coto, valida GTIN, detecta duplicados, excluye filas no disponibles o con precio no positivo y puede generar JSONL. La prueba con los archivos adjuntos produjo 17.540 filas elegibles. No guarda los archivos fuente en Git, no llama servicios externos y no modifica Supabase. Ver `docs/product/la-canasta-import-validation.md`.

### 3.1.3 Cuánto Cuesta / buscaprecios.online — fuente derivada de SEPA

**Estado: candidata secundaria para contraste y cobertura agregada; no es una medición independiente.**

La página de datos abiertos declara:
- Licencia Creative Commons Atribución 4.0 y obligación de citar “Cuánto Cuesta / buscaprecios.online”.
- Archivos JSON y CSV con resúmenes, ciudades, cadenas, productos, anomalías e histórico.
- Campos agregados por ciudad y cadena, y detalle por EAN con mediana nacional, mínimo y máximo por ciudad/cadena.
- Los precios de origen son los informados al SEPA; el procesamiento lo realiza buscaprecios.online.
- Última corrida visible al 29/11/2026: 15/11/2026.

**Uso posible:** contraste de agregados, detección de anomalías y referencia histórica cuando la fecha sea adecuada. No utilizar esos agregados como si fueran cotizaciones de una sucursal concreta ni mostrar la última corrida como precio actual. Verificar cada archivo, timestamp y origen antes de consumirlo.

### 3.1.4 Superprecios Claros y Ofertómetro — procesadores secundarios de SEPA

**Estado: auditoría pendiente; no contar como fuentes independientes.**

Son proyectos que procesan o redistribuyen datos derivados de SEPA. Antes de cualquier uso:
- confirmar procedencia y fecha de cada lote;
- comprobar licencia del dataset y del código por separado;
- verificar estabilidad, API, límites y permisos de uso comercial;
- contrastar registros con la fuente original;
- etiquetar siempre la procedencia SEPA y evitar duplicar observaciones.

No sumar sus resultados como votos o mediciones independientes al ranking de precios.

### 3.2 Marketplaces — fuente condicionada

**Estado: no habilitada para integración de comparación hasta validar autorización específica.**

Mercado Libre tiene documentación oficial de APIs de búsqueda y publicaciones, pero sus términos de desarrollador limitan el uso del contenido a facilitar el uso de sus propios servicios y prohíben usos competitivos, scraping y almacenamiento/distribución fuera de los permisos. Un comparador transversal de precios podría entrar en conflicto con esas condiciones.

Por lo tanto:
- No implementar todavía un conector de Mercado Libre para comparar sus precios contra supermercados u otros marketplaces.
- No crear ni solicitar credenciales para este uso.
- Solo reconsiderar una integración si existe autorización escrita o una modalidad/contrato que permita expresamente comparación transversal, almacenamiento, presentación y enlaces.
- Para otros marketplaces, revisar sus términos individualmente. Preferir feeds de afiliados/comercios o APIs con permiso explícito para comparación comercial.
- Sin permiso claro, ofrecer enlace externo de búsqueda cuando sea adecuado, sin extraer ni republicar sus precios.

### 3.3 Fuentes de terceros

Servicios comunitarios o APIs que reempaquetan datos SEPA pueden acelerar pruebas, pero no son fuente oficial. Antes de usarlos hay que validar licencia del código y los datos, procedencia, fecha, estabilidad, límites, costos, continuidad y derecho de uso comercial. No serán dependencia crítica de producción en esta fase.

## 4. Experiencia visual y navegación

La sección independiente vive en `/comparador`, protegida por los controles de autenticación y onboarding ya existentes. Se agrega al menú principal como **Comparador** y se enlaza desde Modo Ahorro. No depende del entitlement Plus: el comparador básico debe estar disponible en Free.

Primera beta implementada:
- Cabecera FINANCE.TRACK con título **Compará mejor. Comprá con información.**
- Dos modos: **Un producto** y **Mi lista**.
- Carga manual del CSV/GZ diario de La Canasta y descompresión local en el navegador.
- Zona manual opcional, claramente identificada como informativa: la fuente no tiene sucursal/CP, por lo que no filtra.
- Una fuente activa: Carrefour, Jumbo, ChangoMás y Día. Coto se excluye por la advertencia metodológica; marketplaces deshabilitados.
- Coincidencias cruzadas solo por EAN/GTIN válido, con productos de una sola cadena separados y alternativas sin EAN en otro bloque.
- Listas de hasta 30 productos con selección explícita de cada EAN y subtotales/cobertura por cadena.
- Fecha del archivo, antigüedad, atribución y aviso de límites visibles.
- El archivo se procesa en el dispositivo y no se sube ni se guarda. No se calculan precios unitarios ni envíos.

La beta permite cargar manualmente el CSV/GZ diario de La Canasta, descomprimirlo y procesarlo en el navegador. Compara EAN válidos entre Carrefour, Jumbo, ChangoMás y Día; separa resultados de una sola cadena y filas sin EAN; permite elegir coincidencias por EAN para listas de hasta 30 productos y calcula subtotales con cobertura visible. El archivo no se sube ni se persiste. No hay actualización automática, filtro geográfico, cálculo de precio unitario, envío ni marketplaces. La carga y las limitaciones deben quedar visibles.

## 5. Arquitectura lógica

`UI → API interna → orquestador de fuentes → adaptadores autorizados → normalizador → motor de equivalencia → motor de comparación → respuesta`

Módulos sugeridos:
- `comparator-search`: valida la entrada y coordina búsquedas.
- `comparator-providers`: interfaz común y adaptadores por fuente.
- `comparator-normalization`: cantidades, unidades, moneda y atributos.
- `comparator-matching`: coincidencia exacta y similitud.
- `comparator-ranking`: ranking por precio unitario y costo total conocido.
- `comparator-freshness`: antigüedad y vigencia.
- `comparator-location`: localidad/CP manual y cobertura.
- `comparator-audit`: procedencia y registro técnico de consultas.

Los proveedores deben ser reemplazables. Ningún proveedor debe filtrar sus campos particulares hacia la interfaz sin normalización.

## 6. Contrato normalizado de producto y precio

Producto:
- `canonical_id`
- `ean_gtin` nullable
- `name`, `brand`, `variant`
- `net_quantity`, `unit`
- `category`
- `match_type`: `exact` | `similar` | `unknown`

Observación de precio:
- `provider_id`, `provider_record_id`
- `merchant_name`, `store_name`, `seller_name`
- `locality`, `postal_code` nullable
- `price_amount`, `currency`
- `list_price_amount` nullable
- `promotion_price_amount` nullable
- `promotion_conditions` nullable
- `shipping_amount` nullable; `shipping_status`: `known` | `unknown` | `not_applicable`
- `availability_status`: `available` | `unavailable` | `unknown`
- `source_url`
- `source_published_at` nullable
- `observed_at`
- `freshness_status`: `fresh` | `stale` | `unknown`
- `provenance_label`

No persistir más contenido externo del que permita la licencia del proveedor.

## 7. Equivalencia y ranking

Orden de confianza:
1. EAN/GTIN exacto.
2. Marca + línea/modelo + variante + presentación exactas.
3. Atributos equivalentes con diferencias explícitas.
4. Similitud textual como sugerencia, nunca como equivalencia afirmada.

Precio unitario:
`unit_price = price_amount / normalized_quantity`

Comparar solo unidades compatibles (g/kg, ml/l, unidades). No mezclar unidades incompatibles ni ignorar packs, peso escurrido o contenido neto cuando la fuente los distinga.

Resultados exactos y similares se muestran en grupos separados. Las alternativas no reemplazan el resultado exacto sin una acción explícita del usuario.

## 8. Reglas de costo total

- Precio de producto y envío se muestran por separado.
- Sumar envío solo si está disponible y corresponde al carrito/zona.
- No inferir envío gratis, impuestos, descuentos ni mínimos.
- Una canasta con precios faltantes se etiqueta **comparación parcial**.
- Mostrar cobertura junto al total.
- No declarar “más barato” un comercio si los costos relevantes son desconocidos o si compara distinta cobertura sin aclararlo.
- Las promociones condicionadas no se aplican automáticamente: mostrar requisitos y permitir que el usuario indique si cumple la condición.

## 9. Persistencia propuesta — no migrar todavía

Entidades candidatas:
- `comparator_products`: catálogo normalizado.
- `comparator_merchants`: comercios y vendedores.
- `comparator_locations`: sucursales y cobertura geográfica.
- `comparator_price_observations`: observaciones fechadas.
- `comparator_promotions`: promociones y requisitos.
- `comparator_provider_status`: licencia, cobertura, cadencia, límites y última sincronización.
- `comparator_search_cache`: caché de consultas permitidas, con expiración.

Antes de crear tablas:
- inspeccionar el esquema Supabase actual y políticas RLS;
- definir retención y borrado;
- estimar tamaño/particionado e índices;
- confirmar si cada proveedor permite persistencia e historial;
- no almacenar datos personales innecesarios de ubicación.

## 10. API interna propuesta — no implementar todavía

- `POST /api/comparator/search`: buscar producto.
- `POST /api/comparator/compare`: comparar observaciones de un producto.
- `POST /api/comparator/basket`: comparar lista.
- `GET /api/comparator/product/:id`: detalle normalizado.
- `GET /api/comparator/history/:id`: historial autorizado y disponible.

Todas las rutas deben aplicar autenticación y límites de uso del servidor. La función de comparación esencial no debe depender del entitlement Plus. Los límites de abuso deben ser justos y no convertir la función Free en una demo inutilizable.

## 11. Seguridad, privacidad y calidad

- Credenciales solo en servidor y nunca en el cliente.
- Validar y limitar longitud de consultas, paginación y concurrencia.
- Cachear solo cuando la licencia lo permita.
- Aplicar timeout, backoff y circuit breaker por proveedor.
- Tratar títulos, descripciones y URLs externas como datos no confiables.
- No permitir que contenido de proveedores se interprete como instrucciones para VERA.
- No almacenar dirección exacta por defecto.
- Aislar listas privadas por usuario con RLS si se persisten.
- Registrar fecha y fuente; nunca etiquetar como actual un precio vencido.
- Probar con datos sintéticos antes de usar datos comerciales reales.

## 12. Etapas de entrega

1. **Muestra y validador local de La Canasta:** completado con los archivos del 28/11/2026.
2. **Comparador beta en navegador:** implementado para producto y lista, con coincidencia EAN y cobertura visible.
3. **Automatización diaria y persistencia:** pendiente de endpoint estable, revisión final de licencia y aprobación explícita para almacenamiento.
4. **Unidades y precio normalizado:** pendiente de validar el diccionario y la semántica de las columnas.
5. **Cobertura geográfica:** pendiente de catálogo de sucursales/localidades verificable.
6. **SEPA y otras fuentes:** continúan en auditoría; no activas en la beta.
7. **Marketplaces:** solo después de validar permiso explícito de cada plataforma.
8. **VERA e historial:** cuando la persistencia esté autorizada y el dato sea suficientemente trazable.

## 13. Criterios de aceptación

- No se mezclan exactos y similares.
- Cada precio muestra fuente, fecha, moneda y presentación.
- Cada resultado puede rastrearse hasta su fuente.
- Datos vencidos o incompletos se marcan claramente.
- Envío y promociones desconocidos no se inventan.
- La comparación parcial informa cobertura.
- La zona se ingresa manualmente; no se usa GPS.
- El comparador básico está disponible en Free.
- No hay scraping ni reutilización fuera de licencia.
- Ningún cambio de base de datos o producción se realiza sin revisión y aprobación explícita.
