# Política de privacidad

**Vigencia: 2026-12-09.** Se aplica a Escriba, la aplicación de escritorio para Windows publicada en
[github.com/Jhonatan-Sch/escriba](https://github.com/Jhonatan-Sch/escriba).

Escriba es un programa que se ejecuta en tu equipo. **No tiene servidor propio**: el proyecto no
recibe, almacena ni procesa tus archivos, tus textos ni tus códigos de acceso. Lo único que sale de
tu equipo es lo que tú decides enviar a un servicio en la nube (modo rápido) y las descargas del
motor local, ambos explicados abajo.

## Resumen

- En **modo local** (el predeterminado) tu audio **no sale de tu equipo**.
- En **modo rápido** el audio se envía al servicio en la nube que lo procesa, con **tu propia clave**.
- Escriba **no incluye telemetría, analíticas, anuncios ni informes de errores automáticos**.
- Tus códigos de acceso se guardan en el **Administrador de credenciales de Windows**.
- Tus transcripciones y tu historial se guardan **solo en tu equipo**, y puedes borrarlos.

## Qué datos maneja la app

| Dato                                                            | Para qué                                   | Dónde queda                                                  |
| --------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| Archivos de audio o video que eliges                            | Transcribirlos                             | Se leen desde donde están; no se copian ni suben al proyecto |
| Audio convertido (copia temporal)                               | Cortarlo en trozos y transcribirlo         | Carpeta de caché de la app; se borra al terminar             |
| Texto de la transcripción                                       | Mostrarlo, exportarlo, reanudar, historial | Carpeta de datos de la app (ver abajo)                       |
| Códigos de acceso de Groq, Cloudflare y Gemini                  | Autenticarte ante cada servicio            | Almacén seguro del sistema                                   |
| ID de cuenta de Cloudflare                                      | Construir la dirección de la API           | Ajustes de la app (no es un secreto)                         |
| Ajustes (modo, idioma, modelo local, aviso de Gemini aceptado…) | Recordar tus preferencias                  | Almacenamiento local de la app                               |

## Modo local

El audio se decodifica y se transcribe en tu equipo con [whisper.cpp](https://github.com/ggml-org/whisper.cpp).
No se envía a ningún servidor. La única conexión de este modo es la descarga única del modelo (ver
[Descarga de modelos](#descarga-de-modelos)).

## Modo rápido (nube)

Si activas el modo rápido, Escriba envía el audio (en trozos) al servicio que lo procesa. Tú eliges
qué servicios usar y aportas **tu propia clave**; las peticiones van **directamente desde tu equipo**
al servicio, sin pasar por ningún servidor del proyecto. El orden de uso es Groq, luego Cloudflare,
luego Gemini y, si todos fallan, el motor local.

| Servicio              | Dominio al que se conecta la app                                                                 | Política de privacidad                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Groq                  | `api.groq.com`                                                                                   | <https://groq.com/privacy-policy>                                                |
| Cloudflare Workers AI | `api.cloudflare.com`                                                                             | <https://www.cloudflare.com/privacypolicy/>                                      |
| Google Gemini (API)   | `generativelanguage.googleapis.com` (incluye la Files API, donde se sube el audio temporalmente) | <https://policies.google.com/privacy> y <https://aistudio.google.com/docs/terms> |

Detalles:

- Lo que envía Escriba a cada servicio es el audio del trozo, tu clave para autenticarte y, según el
  servicio, el idioma elegido. Qué hace cada proveedor con esos datos lo determina su política, no
  Escriba. Revísalas antes de activarlos.
- **Gemini:** el audio se sube a su Files API y Escriba intenta borrarlo en cuanto se transcribe
  (si no lo consigue, Google elimina los archivos de la Files API automáticamente a las 48 horas). En el plan
  gratuito, Google puede usar los datos para mejorar sus modelos. Por eso Escriba **no activa
  Gemini hasta que aceptas un aviso** de privacidad.
- Al comprobar un código, Escriba hace una petición de prueba al servicio (por ejemplo, listar
  modelos) sin enviar audio.
- Para pegar tu código, el asistente abre en tu navegador páginas de `console.groq.com`,
  `dash.cloudflare.com` y `aistudio.google.com`. Es un enlace normal: esas webs se rigen por sus propias políticas.

## Descarga de modelos

La primera vez que usas el modo local, Escriba descarga el modelo de Whisper desde **Hugging Face**
(`huggingface.co/ggerganov/whisper.cpp`). Hugging Face puede redirigir la descarga a su red de
distribución, así que tu conexión puede contactar también con dominios de esa red. La política de
Hugging Face está en <https://huggingface.co/privacy>. Escriba comprueba el tamaño y la huella SHA-256
del archivo descargado. Sólo se descarga el modelo; no se envía ningún dato tuyo, salvo lo que cualquier conexión web revela (tu dirección IP).

## Qué se guarda en tu equipo y dónde

- **Códigos de acceso:** en el almacén seguro del sistema (en Windows, el Administrador de
  credenciales), bajo el servicio `escriba`. No se guardan en archivos de texto de la app. Si el
  almacén seguro fallara, la app lo avisa y puede conservar temporalmente el código en el
  almacenamiento local de la aplicación hasta que se pueda guardar bien.
- **Trabajos a medias, historial y modelos:** en la carpeta de datos de la app
  (`%APPDATA%\io.github.escriba.app`, con las subcarpetas `jobs`, `history` y `models`). Un trabajo
  a medias guarda el texto ya transcrito y la ruta del archivo original para poder reanudarlo; el
  historial guarda el texto de la transcripción, el nombre del archivo, la duración y qué servicio
  procesó cada trozo. El historial se puede desactivar en Ajustes.
- **Ajustes:** modo, idioma, modelo elegido, ID de cuenta de Cloudflare, si aceptaste el aviso de
  Gemini y la hora hasta la que se pausa un servicio con cuota agotada, en el almacenamiento local
  de la aplicación (WebView2, dentro de `%LOCALAPPDATA%\io.github.escriba.app`).
- **Audio temporal:** la copia convertida se guarda en la carpeta de caché de la app y se borra al terminar o cancelar.

## Sin servidor propio, sin telemetría

Hemos revisado el código: las únicas conexiones de red de Escriba son las descritas en esta
política (los tres servicios en la nube, la descarga del modelo y el navegador cuando abres un
enlace). Escriba no contiene analíticas, informes de fallos, anuncios, actualizaciones automáticas
ni ninguna conexión a servidores del proyecto. El proyecto no recibe ningún dato sobre cómo usas la app.

Ten en cuenta que GitHub (donde se aloja el código y se descargan las versiones) y Windows
(SmartScreen, WebView2) tienen sus propias políticas, ajenas a la app.

## Portapapeles

Dentro del asistente del modo rápido, Escriba lee el portapapeles **solo en el paso de pegar el
código** y únicamente cuando la ventana recupera el foco o pulsas "Pegar". Si lo que hay copiado
no tiene el formato de un código de acceso, se descarta sin guardarlo, mostrarlo ni registrarlo. Si
lo parece, **te pregunta** ("¿Usarlo?") y no lo usa hasta que confirmas. La app no escribe en el portapapeles.

## Cómo borrar tus datos

- **Historial:** en Ajustes, "Borrar historial"; o borra una entrada con el icono de papelera de
  la lista de recientes.
- **Códigos de acceso:** vacía el campo del código en Ajustes y se elimina del almacén seguro. También puedes quitarlos
  en el Administrador de credenciales de Windows (busca entradas del servicio `escriba`).
- **Modelos descargados:** en Avanzado, "Eliminar" junto a cada modelo.
- **Desinstalar:** el desinstalador ofrece la casilla **"Borrar los datos de la aplicación"**. Si
  la marcas, borra las carpetas `%APPDATA%\io.github.escriba.app` (historial, trabajos a medias y
  modelos) y `%LOCALAPPDATA%\io.github.escriba.app` (ajustes y caché). Los códigos de acceso del
  Administrador de credenciales **no** se borran al desinstalar: vacíalos antes en Ajustes o
  quítalos a mano (entradas del servicio `escriba`).
- Los datos que ya enviaste a Groq, Cloudflare o Google se gestionan con cada uno de ellos.

## Menores

Escriba no recopila datos personales y no está dirigido específicamente a menores.

## Cambios en esta política

Los cambios se publicarán en este archivo, con una nueva fecha de vigencia, y quedarán en el
historial público del repositorio.

## Contacto

Abre un [issue en GitHub](https://github.com/Jhonatan-Sch/escriba/issues). Para temas de seguridad,
usa el [aviso privado de vulnerabilidades](SECURITY.md).
