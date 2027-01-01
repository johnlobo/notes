# Estado de Notes

Actualizado el **1 de enero de 2027**.

## Situación actual

La aplicación está desplegada en producción. La última versión publicada y desplegada es **[v0.1.18 · Tab del título al cuerpo](https://github.com/johnlobo/notes/releases/tag/v0.1.18)**, correspondiente al commit `ed06ceac8275dc5494c17dada4a8016d0de139e4`.

| Recurso | Ubicación |
| --- | --- |
| Aplicación | https://notes.dp360.eu/admin |
| API de LoboBase | https://notes.apps.vps1.digitalpartners.es |
| Repositorio público | https://github.com/johnlobo/notes |
| Directorio de trabajo | `/config/workspace/CloudNotes` |
| Despliegue en el VPS | `/home/ubuntu/docker/notes` |

El proyecto se llama **Notes**; el directorio de trabajo conserva el nombre anterior, CloudNotes.

## Funcionalidades completadas

- Identidad mediante LoboBase, PocketBase y el proveedor OIDC de Rauthy. El acceso se realiza en la misma pestaña, sin ventana emergente.
- Datos privados por usuario, sin credenciales de administrador en la aplicación.
- Crear y editar notas, guardado automático, búsqueda, favoritos, etiquetas, papelera y restauración.
- Notas rápidas mediante bookmarklet instalable desde la barra lateral, con título, URL y selección de la página, comentario, libreta de destino, guardado explícito y apertura directa en el editor. Captura conservada durante el inicio de sesión; sin artículos completos ni imágenes.
- Confirmación antes de mover una nota a la papelera: modal con el título, Cancelar, confirmación explícita, Escape y foco inicial en Cancelar. Cancelar no modifica la nota; confirmar conserva el contenido y permite restaurarla.
- Tab desde el título pasa directamente al cuerpo editable de la nota, saltando los botones de formato. Shift+Tab conserva la navegación habitual.
- Título vacío en las notas nuevas, con **Sin Titulo** como placeholder que desaparece al escribir y reaparece al borrar el título. Se conserva al guardar y volver a abrir.
- Libretas para agrupar notas y cambiar la libreta de una nota.
- Editor con negrita, cursiva, subrayado, tachado, títulos, listas, tareas, citas, enlaces y deshacer/rehacer.
- Tablas: insertar con dimensiones configurables, añadir y eliminar filas o columnas, alternar encabezados, combinar y dividir celdas, ajustar anchos y eliminar la tabla.
- Subida de archivos y pegado de imágenes desde el portapapeles, con almacenamiento privado.
- Selección de imágenes para copiar, cortar, pegar y borrar mediante botones o teclado. Las copias entre notas generan adjuntos independientes.
- Eliminación definitiva de adjuntos desde su papelera, con confirmación. Si el archivo sigue insertado en el texto, primero hay que quitar su imagen o enlace.
- Atajos Alt con nombres en inglés en los tooltips: Bold Alt+B, Italic Alt+I, Underline Alt+U, Strikethrough Alt+S, además de títulos, listas, citas, enlaces, tablas y deshacer/rehacer.
- Importación ENEX de Evernote con vista previa, conservación de fechas y etiquetas, adjuntos privados y detección de duplicados.
- Corregido el agotamiento de memoria al leer adjuntos base64 grandes durante la vista previa ENEX. Duplicados consultados por lotes y mensajes específicos para errores HTTP del servidor.
- Exportación de una nota, una libreta o todas las notas a ZIP con índice HTML, adjuntos locales y metadatos versionados; papelera opcional y guardado de cambios pendientes.
- Imágenes redimensionables mediante tirador y control de ancho proporcional, con tamaño original, persistencia y deshacer/rehacer.
- Gestión de libretas: renombrar, ordenar de forma persistente, eliminar las vacías y mover hasta 100 notas seleccionadas a otra libreta, con comprobación de versiones.
- Notas fijadas al principio de las listas, independientes de favoritos y persistentes entre dispositivos.
- Dictado directo en español con TinyASR: inicio desde el micrófono, barra con nivel y tiempo, parada manual o tras unos dos segundos de silencio, cancelación sin enviar si no hay voz en ocho segundos e inserción automática en el cursor. Sin modal de revisión; el texto se corrige en la nota, con deshacer, guardado automático y reintento sin volver a grabar. El audio no se guarda como nota ni adjunto.
- Interfaz adaptable a móvil, logo y favicon.

Las instrucciones de uso y la lista completa de atajos están en el [README](../README.md).

## Arquitectura y operación

- Next.js 15 y React 19, con Tiptap como editor; ejecución en Node 24.
- LoboBase aloja PocketBase y las colecciones `notebooks`, `notes` y `attachments`. Los datos y las copias de seguridad corresponden a este servicio.
- El contenedor web `notes` usa la red externa `proxy` y queda detrás de Caddy, sin publicar puertos en el host.
- GitHub Actions ejecuta CI en cada push y pull request. Publicar una release construye la imagen en GHCR y despliega mediante SSH.
- El despliegue usa el método común del VPS, `deploy-app notes`, con clave SSH limitada a ese comando. GitHub verifica la respuesta HTTPS pública. Los cambios de Compose, Caddy y esquema requieren aplicación previa en el VPS.
- El despliegue de la v0.1.12 añadió `notebooks.position` y `notes.pinned` automáticamente. Conservó los campos y reglas existentes, guardó una copia previa del esquema y eliminó el administrador temporal al terminar. Las instalaciones manuales deben actualizar el esquema con **Merge** antes de desplegar.

Las versiones desde v0.1.13 utilizan el servicio existente `tinyasr:8080` en la red `proxy`, mediante `TINYASR_URL` solo en el servidor. El dictado no añade colecciones ni campos. TinyASR elimina los archivos temporales al finalizar.

## Validación de la versión desplegada

- [CI de v0.1.18](https://github.com/johnlobo/notes/actions/runs/53145375628): completada correctamente, con lint, TypeScript, pruebas unitarias, compilación y pruebas de integración y navegador contra PocketBase local desechable.
- [Despliegue de v0.1.18](https://github.com/johnlobo/notes/actions/runs/53145631523): completado correctamente, incluida la comprobación de la web pública.
- Las pruebas cubren guardado y recarga, conflictos de versión, aislamiento entre usuarios, archivos privados, importación, imágenes, tablas, atajos y borrado de adjuntos con cancelación y errores.
- Regresión ENEX: vista previa de un archivo sintético de unos 27 MB con 145 notas y un adjunto de 20 MiB, con heap de Node limitado a 256 MB; la aplicación continúa respondiendo.
- Exportación validada con aislamiento entre usuarios, selección de papelera, verificación de bytes y metadatos del ZIP y apertura del HTML sin conexión con imágenes. Redimensionado probado con puntero, control de ancho, tamaño original, guardado, recarga y deshacer/rehacer.
- Organización validada con migración idempotente, permisos entre usuarios, guardas de borrado, movimientos con versiones y pruebas de navegador de renombrado, orden, selección múltiple, fijación/desfijación y recarga. La actualización del esquema de producción finalizó correctamente antes del despliegue.
- Dictado validado con permisos, propiedad de la nota, origen, formato y duración PCM, errores y concurrencia. Pruebas de navegador con micrófono simulado y servicio de transcripción local de prueba: denegación, captura, reintento, barra sin modal, parada manual, voz sintética seguida de silencio, silencio inicial sin petición ASR, inserción automática literal en el cursor, deshacer/rehacer, guardado, cancelación, reinicio inmediato durante el cierre de la captura y liberación de las pistas del micrófono. Conectividad y formato comprobados contra TinyASR real con silencio sintético; pendiente evaluar la calidad con voz real y dispositivos físicos.
- [Comprobación de TinyASR tras el despliegue](https://github.com/johnlobo/notes/actions/runs/52865276543): servicio accesible desde Notes, español disponible, petición WAV sintética correcta y limpieza temporal verificada en el servicio.
- Confirmación de borrado validada en navegador: título de la nota, foco inicial seguro, cancelación sin cambiar versión ni estado, Escape, retorno del foco, envío confirmado a la papelera con contenido intacto y restauración.
- Captura rápida validada con sesión, CSRF, propiedad de libreta, enlaces y límites, creación completa y texto literal. Navegador: bookmarklet real desde otro origen, fragmento retirado de la URL, ausencia de opener, metadatos/selección/comentario editables, guardado explícito, error y reintento, nota única, apertura directa y continuidad tras OAuth.
- Comprobación pública del 1 de enero de 2027: `/admin` responde HTTP 200; `/capture` responde HTTP 200 y los recursos públicos incluyen el acceso directo por Tab del título al cuerpo.

## Comportamientos y límites conocidos

- Quitar una imagen o un enlace del texto conserva el archivo en Adjuntos para permitir deshacer. El borrado definitivo es una operación separada, irreversible y reinicia el historial de deshacer de esa nota.
- La exportación ZIP permite consultar las notas fuera de Notes; todavía no hay restauración de estos ZIP desde la aplicación.
- Los atajos Alt actúan con el foco en el contenido de la nota; los botones muestran la combinación correspondiente.
- El bookmarklet necesita una página HTTP/HTTPS y que el navegador permita abrir la pestaña. Guarda selección en texto plano, sin imágenes ni contenido completo; el borrador temporal vive 30 minutos en sessionStorage de esa pestaña y se elimina al guardar o cancelar.
- El dictado requiere HTTPS y permiso de micrófono, admite español y hasta 60 segundos por grabación. Notes permite una transcripción simultánea y espera hasta 45 segundos al servicio. El audio para reintento se pierde al cancelar o recargar. La detección de silencio usa energía de sonido local; con ruido de fondo puede ser necesario detener manualmente.
- Los archivos están limitados a 20 MiB por adjunto. La importación admite hasta 50 MiB y 2000 notas por archivo ENEX.
- El importador avisa sobre contenido cifrado, imágenes remotas y enlaces internos de Evernote que requieren revisión manual.
- Las vistas previas de importación caducan y se pierden al reiniciar el contenedor. La importación no es una transacción global; una interrupción puede requerir revisar una nota incompleta.
- Las pruebas automáticas de identidad utilizan un proveedor local de prueba. La verificación del acceso real depende de una cuenta autorizada en Rauthy.

## Pendientes

No quedan cambios de funcionalidad aprobados pendientes de implementar o desplegar en esta conversación. Las siguientes mejoras quedan por definir con el usuario.

