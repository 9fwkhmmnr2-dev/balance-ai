# Comparador inteligente — primera versión beta

**Estado:** funcional con carga manual de CSV/GZ de La Canasta. No es una integración automática ni una cotización en tiempo real.
**Rama:** `feature/finance-plus-unification`.

## Alcance de esta versión

- Carga local de archivo CSV o GZ (máximo 25 MB).
- Descompresión GZIP en el navegador y procesamiento local; el archivo no se sube ni se guarda en FINANCE.TRACK.
- Comparación de productos idénticos usando EAN/GTIN válido.
- Resultados separados para productos sin EAN válido; no se presentan como equivalencias confirmadas.
- Comparación de listas de hasta 30 líneas. El usuario elige explícitamente el producto exacto antes de calcular subtotales.
- Subtotales por supermercado con cobertura visible; los faltantes no se imputan.
- Fecha del archivo y aviso de antigüedad.
- Fuentes activas limitadas a Carrefour, Jumbo, ChangoMás y Día.
- Coto se excluye de los resultados porque la metodología de La Canasta advierte que aún no lo incluye en su índice por problemas con precios viejos en su buscador.
- Jumbo `list_price` no se utiliza.
- Marketplaces deshabilitados hasta confirmar permisos de comparación comercial.

## Restricciones explícitas

- La Canasta publica precios online, principalmente del Gran Buenos Aires; el CSV no incluye localidad, código postal ni sucursal. El campo de zona es informativo y no filtra los resultados.
- El CSV no contiene una columna de moneda; la interfaz presenta importes en ARS por tratarse de precios de supermercados argentinos y por la presentación monetaria de la fuente.
- No se calcula precio por kg/litro: la semántica de `unit` y `unit_multiplier` varía y todavía no está validada.
- No se suman envíos, descuentos bancarios, promociones personales ni ofertas por pack.
- Los precios corresponden a la fecha del archivo. Con más de dos días se advierte que son históricos.
- EAN duplicados dentro de un mismo comercio se marcan ambiguos y no aportan precio para ese comercio.
- No hay persistencia, historial, backend, actualización programada ni conexión a Supabase.

## Prueba con el archivo del 28/11/2026

- 24.030 filas de origen.
- 13.314 registros elegibles después de excluir Coto, productos no disponibles y precios no positivos.
- 23.636 EAN/GTIN válidos en el archivo completo; el conjunto elegible contiene solo registros de las cuatro cadenas activas.
- 346 códigos inválidos y 48 registros sin EAN en la muestra completa.
- 8 grupos con EAN duplicado dentro de una cadena.
- 4.226 filas de Coto excluidas de la comparación.
- Fecha de la muestra: 28/11/2026.

## Próximas mejoras fuera de esta beta

1. Automatizar la descarga diaria desde un endpoint oficial estable, si el enlace directo y sus condiciones técnicas quedan verificados.
2. Obtener catálogo verificable de sucursales/localidades para cobertura geográfica.
3. Validar unidad y multiplicador con el diccionario oficial de columnas.
4. Evaluar persistencia de precios con política de retención y autorización explícita antes de tocar Supabase.
5. Habilitar marketplaces solo con permiso expreso para comparación transversal.
