# backsAIde Home (beta)

Notas en tu propio ordenador: archivos Markdown normales en una carpeta que tú eliges, sin cuenta y sin servidor.

[Deutsch](README.md) · [English](README.en.md) · [Français](README.fr.md) · **Español**

> **Esto es una beta.** Se ha comprobado mucho, pero no todo en todos los ordenadores. Guarda una copia de seguridad de tus notas. [Qué se ha probado y qué no](#qué-se-ha-probado)

**Descargar:** [Releases](https://github.com/backsAIde/backsAIde-Home/releases) · **Página:** [backsaide.github.io/backsAIde-Home](https://backsaide.github.io/backsAIde-Home/es/) · **Manual (inglés, alemán):** [PDF en la release](https://github.com/backsAIde/backsAIde-Home/releases)

## Qué hace

- **Escribir y encontrar notas:** Markdown con vista previa, `[[enlaces]]`, etiquetas, plantillas, notas diarias, notas al pie, esquema y grafo. «/» abre un menú para insertar mientras escribes. Imágenes, sonido, vídeo y PDF aparecen en la nota. Ctrl K busca en todas las notas y encuentra cada función.
- **Ver las relaciones:** Un árbol de carpetas que muestras y ocultas junto a la nota. Una vista previa cuando el ratón queda sobre un enlace. Debajo de cada nota ves adónde lleva, qué enlaza con ella y dónde aparece su nombre sin enlace. Una sección puede convertirse en nota propia y dos notas pueden unirse. Las funciones nuevas tienen su propio interruptor en Ajustes, Módulos.
- **Ordenar:** varios espacios como «Privado» o «Recetas», cada uno con su nombre, color y carpeta. Las palabras clave aparecen solas, sin cambiar tus notas.
- **Planificar:** tareas con fecha y recordatorio, calendario, tableros con tarjetas y notas rápidas desde cualquier programa.
- **Encontrar texto en imágenes y PDF**, en tu propio ordenador.
- **Lienzo y dibujo:** coloca tarjetas, notas y bocetos con libertad, en el formato abierto JSON Canvas.
- **Guardar páginas web** como notas, por su dirección o con la extensión para Chrome y Edge.
- **Copias de seguridad** en memoria USB, disco o NAS, automáticas y cifradas si quieres. Una nota o todo vuelve byte a byte.
- **Correo** por IMAP y SMTP; un correo se convierte en nota con un clic.
- **Agentes de IA:** Claude Code, OpenAI Codex, Gemini (Google Antigravity), GitHub Copilot CLI o un modelo en tu ordenador trabajan con tus notas. Los cambios esperan tu clic, salvo que decidas otra cosa.
- **Importar** desde Obsidian, Evernote, Joplin, Google Keep, HTML y ZIP. El origen no se toca.

El programa habla alemán, inglés, francés y español.

## Instalar

| Sistema | Archivo | Cómo |
| --- | --- | --- |
| Windows 10/11, x64 | `backsAIde-Home-Setup-<versión>.exe` | Ábrelo. No hace falta ser administrador. |
| Linux, x64 | `…-Linux-amd64.deb` | `sudo apt install ./<archivo>` en Ubuntu, Debian y derivados |
| Linux, x64 | `…-Linux-x86_64.AppImage` | Hazlo ejecutable y ábrelo |
| macOS, chip de Apple o Intel | `…-Mac-arm64.dmg` o `…-Mac-x64.dmg` | Arrástralo a Aplicaciones, ver abajo |

**Los paquetes aún no están firmados con un certificado comprado.** Compara primero la suma de comprobación con `SHA256SUMS.txt`.

- **Windows** muestra «Windows protegió su PC». Si la suma coincide, elige «Más información» y «Ejecutar de todas formas». Con Smart App Control activado, Windows no abre el programa.
- **macOS** rechaza el primer inicio. Abre Ajustes del Sistema, Privacidad y seguridad, baja y elige «Abrir igualmente».

### La entrada de voz se instala aparte

El dictado y los comandos de voz no vienen en el paquete. Si los quieres, instala tú mismo una de estas opciones:

- el módulo «Nota de voz» en Ajustes, Módulos (unos 405 MB, Windows y Linux; todo se queda en tu ordenador), o
- un programa de dictado propio, por ejemplo Wispr Flow o el dictado de macOS.

## Qué se ha probado

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Pruebas automáticas y recorrido por el programa | sí | sí, en un ordenador de prueba | sí, en un ordenador de prueba |
| Instalar y abrir | sí | sí, en un ordenador de prueba | sí, en un ordenador de prueba |
| Uso diario por personas | un poco | no | no |

Sin probar todavía: lápiz y pantalla táctil, muchos tipos de NAS, lectores de pantalla, ordenadores muy antiguos y el acceso a cada proveedor de IA. [Avisa](https://github.com/backsAIde/backsAIde-Home/issues) de lo que no funcione.

## Privacidad y seguridad

**Tal como se entrega, backsAIde Home no accede a internet, solo cuando tú lo pides.** Sin cuenta, sin telemetría. Busca una versión nueva solo cuando haces clic, o una vez al día si lo activas. Solo hay conexiones para lo que activas o pulsas; [PRIVACY.md](PRIVACY.md) (inglés) y la [página](https://backsaide.github.io/backsAIde-Home/es/#privacy) las enumeran. Lo que lee un agente de IA va a su proveedor. Informa de fallos de seguridad en privado, ver [SECURITY.md](SECURITY.md).

## Compilarlo tú mismo

Node.js 22.13 o posterior:

```
npm install
npm run check
npm run installer
```

## Licencia

Software libre bajo la [GNU AGPL 3.0 o posterior](LICENSE.txt), © 2026 Timo Kaepplinger. Sin garantía, en la medida en que la ley lo permita. Origen de las partes de terceros: [HERKUNFT.md](HERKUNFT.md).

Obsidian, Evernote, Joplin, Windows, macOS, Claude, Codex, ChatGPT, Gemini, Antigravity, Wispr Flow, GitHub Copilot, Cursor, LM Studio y Ollama son marcas de sus propietarios. backsAIde Home no tiene relación con ellos.
