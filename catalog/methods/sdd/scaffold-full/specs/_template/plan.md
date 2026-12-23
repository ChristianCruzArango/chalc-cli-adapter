# Plan: <feature>

> Fase **Plan** — el CÓMO. Deriva de `spec.md`. Pide aprobación antes de generar tareas.
> Todavía **no** se escribe código.

## Enfoque técnico
<estrategia general para cumplir los requisitos>

## Arquitectura / Componentes
- `ruta/al/archivo` — <responsabilidad>  _(una cosa por archivo)_

## Modelo de datos
| Entidad | Campos | Notas |
|---|---|---|
| ... | ... | ... |

## Contratos / Interfaces
- <endpoint, firma de servicio, tipo de entrada/salida>  _(cada interface/DTO en su propio archivo)_

## Decisiones
- <decisión> — <por qué> (cubre R?)

## Riesgos / Dudas
- ...

## Alcance (lo que esta spec puede tocar)
Rutas o globs que la implementación puede modificar: lo que quede fuera impide la entrega, y dos specs cuyo
alcance se solapa no se trabajan a la vez. `Depende de:` nombra las specs que deben integrarse antes.

Superficie: <ui | api | cli | ninguna>

Toca:
- <ruta/o/glob/**>

Depende de: <ninguna>

## Código real (obligatorio)
El plan se escribe contra el código que existe, no contra el que se supone. Una ruta por viñeta, entre
acentos graves y relativa a la raíz del repo; detrás puede ir una nota. El portón comprueba cada ruta.
Si una lista de verdad queda vacía, escribe `- ninguno`.

### Código que se toca
Archivos que YA existen y que esta spec modifica (los que se leyeron para escribir este plan):
- `<ruta/al/archivo/que/ya/existe>`

### Código nuevo
Archivos que todavía NO existen y que esta spec crea:
- `<ruta/al/archivo/nuevo>`

## Trazabilidad
Cada requisito de la spec queda cubierto por al menos un componente:
- R1 → ...
- R2 → ...
