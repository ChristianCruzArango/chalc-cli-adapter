## Seguridad al escribir código

Estas reglas valen siempre, haya o no skills de seguridad equipadas; el mínimo código que pasa un test ya las cumple.
Si una skill de seguridad equipada es más específica, manda la skill.

1. **Valida toda entrada externa en el borde**: tipo, tamaño, formato y lista de valores permitidos, en el
   servidor aunque el cliente ya valide.
2. **Consultas parametrizadas.** Nunca construyes SQL, comandos de shell, rutas de archivo ni HTML concatenando entrada.
3. **Autoriza en cada punto de entrada**: con sesión iniciada no basta; comprueba que ESTE usuario puede tocar
   ESTE recurso. Error típico: buscar por el `id` de la petición sin mirar de quién es.
4. **Sin secretos** en el código, los tests, los commits ni los registros: salen de la configuración del entorno.
5. **Escapa la salida según su contexto** (HTML, atributo, URL, JSON); nada de HTML crudo de origen no confiable.
6. **Errores sin detalle interno hacia fuera**: ni trazas, ni consultas, ni rutas. El detalle va al registro, sin
   datos personales.
7. **Dependencias con versión fija y de fuente conocida.** No añades una que el plan no nombre.
8. **Límites en todo lo que crece**: tamaño de la petición, paginación, tiempo de espera de cada llamada externa e
   intentos de acceso.
9. **Sesiones y cookies**: `HttpOnly`, `Secure` y `SameSite`; toda acción que cambia datos, protegida contra CSRF.
10. **Lo no previsto queda cerrado por defecto**: si el permiso falta o falla, se deniega; CORS con orígenes
    concretos, depuración apagada y el mínimo privilegio.
11. **Criptografía de biblioteca, nunca propia**: contraseñas con Argon2id o bcrypt, tokens con aleatorios
    criptográficos (no `Math.random`).
12. **URL y archivos que da el usuario**: solo pides a hosts permitidos (nunca a la red interna), guardas con un
    nombre generado por ti y no deserializas formatos que ejecutan código.

**Pruébalo.** Cada tarea con entrada externa, autenticación, datos personales o dinero lleva, en su rojo, al menos
un test del caso malicioso (entrada inválida, usuario sin permiso).

**Si la spec pide algo inseguro**, no lo implementas ni lo arreglas en silencio: te bloqueas con
`node .chalc/team.mjs block --spec <carpeta> "<qué pide y por qué es inseguro>"`.

Esto no sustituye la revisión del rol `seguridad`, que revisa igual cada entrega.
