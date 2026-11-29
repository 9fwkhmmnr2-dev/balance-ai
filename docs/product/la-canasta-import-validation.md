# La Canasta — validación de importación

**Estado:** validador local implementado y probado con una muestra real. No hay conector remoto, persistencia, API ni despliegue.
**Fuente:** archivos adjuntos por el usuario, con fecha 28/11/2026.
**Licencia declarada por la metodología:** CC BY 4.0. Atribución: La Canasta (lacanastaindex.com).

## Archivos de entrada

- CSV diario comprimido `.csv.gz`: precios individuales.
- CSV del índice: serie diaria agregada.
- No guardar ni versionar archivos de datos comerciales en el repositorio.

## Ejecución

Desde la raíz del repositorio:

```bash
node scripts/validate-la-canasta.mjs \
  --prices /ruta/la-canasta-precios-2026-11-28.csv.gz \
  --index /ruta/la-canasta-indice-diario.csv \
  --out ./tmp/la-canasta-normalized.jsonl
```

El comando informa métricas de calidad en JSON y, opcionalmente, genera JSONL con filas disponibles y precios positivos. El archivo de salida debe mantenerse fuera del repositorio. Solo usa módulos nativos de Node.js.

## Resultado de la muestra inspeccionada

| Control | Resultado |
|---|---:|
| Filas del CSV diario | 24.030 |
| Cadenas | 5 |
| Disponibles | 17.540 |
| No disponibles | 6.490 |
| Precios positivos | 21.508 |
| Precios no positivos | 2.522 |
| Filas exportables al JSONL de prueba | 17.540 |
| Índices diarios | 36 |
| Última fecha del índice y precios | 28/11/2026 |

### Códigos EAN / GTIN

- 19.756 códigos vienen en la columna principal `ean`.
- Coto trae otros 4.226 códigos en `extra.product_main_ean`; el validador los recupera.
- 48 filas no tienen código.
- 23.636 códigos pasan la validación de longitud y dígito de control; 346 no la pasan.
- Se detectaron 8 grupos con EAN repetido dentro de la misma cadena. Se conservan las filas: no se deduplican automáticamente porque pueden representar variantes o registros distintos.
- Solo los códigos válidos se escriben como `eanGtIn`; el valor original se conserva en `eanRaw` para auditoría.

### Coto y sucursales

Las 4.226 filas de Coto contienen mapas de precios por identificadores de tienda dentro de `extra.stores`, con 138.470 entradas en total. También contienen `web_store`; el precio de la fila coincide con el precio de ese identificador en la muestra.

No se convierten esos identificadores en localidad o código postal porque no se adjuntó un catálogo verificable que relacione cada ID con una ubicación. El validador conserva el conteo de entradas, pero no presenta esos valores como precios locales.

### Controles y límites

- Solo se exportan filas con `available = true` y `price > 0`.
- No se usa `list_price` de Jumbo.
- Se conservan las unidades y multiplicadores originales; no se calcula precio por kg/litro todavía porque primero hay que validar su semántica y presentaciones.
- El CSV no incluye una columna de moneda, localidad ni CP; esos campos quedan nulos, no se inventan.
- EAN repetidos no se colapsan.
- El índice se conserva como dato agregado y no se usa como cotización de producto.
- La fecha de muestra es 28/11/2026; no equivale a una consulta en tiempo real.

## Estado de implementación

- [x] Lectura CSV y GZIP con módulos nativos.
- [x] Validación de encabezados y estructura de filas.
- [x] Recuperación de EAN de Coto desde el JSON `extra`.
- [x] Validación GTIN y detección de duplicados.
- [x] Filtro de disponibilidad y precio positivo.
- [x] Reporte por cadena, fecha, unidades e índice.
- [x] Exportación JSONL normalizada sin deduplicar.
- [ ] Validar la semántica de unidades y multiplicadores.
- [ ] Resolver el catálogo de sucursales de Coto y su geografía.
- [ ] Confirmar moneda y enlace de origen para cada observación.
- [ ] Comparar una muestra contra la página del comercio y documentar cobertura.
- [ ] Diseñar el adaptador de proveedor y la actualización programada.
- [ ] Revisar persistencia, permisos y retención antes de cualquier base de datos.

**Importante:** este validador es una herramienta local de desarrollo. No descarga datos, no hace scraping, no llama APIs, no escribe en Supabase y no habilita precios en la interfaz.
