# Política de seguridad

## Versiones soportadas

Solo se mantiene la **última versión publicada** en
[Releases](https://github.com/Jhonatan-Sch/escriba/releases/latest). Las correcciones de seguridad
se publican en una versión nueva; no se parchean versiones anteriores.

## Cómo reportar una vulnerabilidad

Por favor, **no abras un issue público** con los detalles de una vulnerabilidad. Usa el reporte
privado de GitHub:

1. Entra en la pestaña **Security** del repositorio
   ([github.com/Jhonatan-Sch/escriba/security](https://github.com/Jhonatan-Sch/escriba/security)).
2. Pulsa **Report a vulnerability** y describe el problema: qué ocurre, cómo reproducirlo, la
   versión afectada y el impacto que crees que tiene.

Si no puedes usar ese formulario, abre un issue público que diga solo que quieres reportar un
problema de seguridad, sin detalles técnicos, y se buscará otra vía.

## Qué esperar

Escriba lo mantiene una persona en su tiempo libre, así que no se prometen plazos estrictos. Lo
habitual es intentar acusar recibo en unos días y mantenerte al tanto del avance. Si el reporte es
válido, se corregirá lo antes posible y se te mencionará en las notas de la versión, si lo deseas.
Te pedimos que no publiques los detalles hasta que haya una corrección disponible.

## Alcance

Entra en el alcance:

- La aplicación de escritorio (interfaz, backend en Rust y manejo de claves y archivos).
- El instalador de Windows y el proceso de publicación en GitHub Actions (`.github/workflows`).

Queda fuera del alcance:

- Vulnerabilidades de los servicios de terceros (Groq, Cloudflare, Google, Hugging Face): repórtalas a sus responsables.
- Vulnerabilidades en dependencias sin un impacto demostrable en Escriba (para esas, avisa también a su proyecto).
- El aviso de SmartScreen de las versiones sin firma, que es un comportamiento esperado y está documentado en el README.
