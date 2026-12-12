/**
 * help.js - Contextual help: a small "?" button next to each feature opens a short explanation of how
 * to use it (a popover, so the user keeps working). F1 opens the help of the current screen.
 *
 * Topic text uses a tiny markup: **bold**, `code`, [[key]] (keyboard key). A body item that is an
 * array becomes a bullet list.
 */

import { el } from '../util/dom.js';
import { showGuide } from './guide.js';

const T = {
  // ------------------------------------------------------------------ files and start
  files: { t: 'Paso 1 \u00b7 Archivos', b: [
    'Pulse una casilla o arrastre a ella el archivo: a la izquierda el **original** (ingl\u00e9s o franc\u00e9s) y a la derecha la **traducci\u00f3n** (espa\u00f1ol).',
    ['Formatos: DOCX, PPTX y XLSX exportados de eLUNa. Tambi\u00e9n un **bitexto TXT** (como los que exporta el Editor de COMeT: cada l\u00ednea con el original, un tabulador y la traducci\u00f3n): en cualquiera de las dos casillas, trae los dos lados y se abre como un proyecto, cada segmento como un p\u00e1rrafo; las copias que se exportan son DOCX.',
      'UMBRA empareja los p\u00e1rrafos de los dos documentos, enmascara al momento y pasa al paso 2.',
      'Para cambiar un archivo, vuelva a pulsar su casilla.',
      '**Nuevo proyecto** empieza otro documento; **Abrir proyecto (.umbra)** carga uno guardado en un archivo; **Banco de pruebas** abre el documento de prueba.',
      'El proyecto se guarda solo en este navegador: est\u00e1 en **Proyectos recientes** y en **Proyectos**, al pie de la barra de pasos.',
      'Los archivos no salen de su ordenador: a una IA solo llega texto enmascarado (y, con Nombres oficiales, la lista de nombres de organismos, \u00f3rganos, cargos, pa\u00edses y lugares), salvo que marque **Sin enmascarar**.'] ] },
  compare: { t: 'Comparar con la versi\u00f3n final', b: [
    'Cuando el texto ya est\u00e1 revisado y entregado, cargue aqu\u00ed la **versi\u00f3n final** de la traducci\u00f3n (el mismo documento, con el formato de la traducci\u00f3n). UMBRA la compara, p\u00e1rrafo a p\u00e1rrafo, con la traducci\u00f3n que revis\u00f3 y con sus hallazgos. No se env\u00eda nada a ninguna IA.',
    ['**Acertado probable**: el revisor cambi\u00f3 algo donde UMBRA se\u00f1al\u00f3; **con la misma correcci\u00f3n**, si escribi\u00f3 lo que UMBRA propon\u00eda.',
      '**Espurio probable**: el revisor no cambi\u00f3 nada ah\u00ed.',
      '**Posible**: un hallazgo sin lugar exacto (una omisi\u00f3n) en un p\u00e1rrafo que el revisor cambi\u00f3.',
      '**Omitido probable**: un cambio de palabras del revisor que UMBRA no se\u00f1al\u00f3. Los cambios solo de forma (espacios, puntuaci\u00f3n, may\u00fasculas) o solo de cifras se cuentan aparte: no son tarea de UMBRA.',
      '**Descartados por el Verificador donde el revisor s\u00ed cambi\u00f3**: para ver si el Verificador tira hallazgos buenos.'],
    'Es probable, no seguro: un revisor tambi\u00e9n cambia por preferencia. **Copiar el resumen** da el texto para pegar en el chat y ajustar UMBRA; **Descargar Excel**, el detalle; **Crear banco**, un banco de pruebas con este trabajo real (sus cambios como esperados y los p\u00e1rrafos intactos para medir el ruido).',
    'Para poder comparar, no borre el proyecto ni vac\u00ede sus hallazgos antes: la comparaci\u00f3n usa la traducci\u00f3n que se revis\u00f3 y los hallazgos (tambi\u00e9n los descartados).'] },
  'project-reset': { t: 'Reiniciar el proyecto', b: [
    'Deja el proyecto como qued\u00f3 al cargar los documentos, que no cambian. Se elige qu\u00e9 deshacer:',
    ['**Ajustes de enmascarado**: lo enmascarado a mano (Alt+E, Se\u00f1alar su pareja, Ampliar), los emparejamientos, lo que se dej\u00f3 sin enmascarar y las categor\u00edas elegidas en \u00abQu\u00e9 enmascarar\u00bb.',
      '**Hallazgos**: todos, tambi\u00e9n los aceptados y rechazados (como \u00abVaciar\u00bb en Corregir).'],
    'No se tocan: su **diccionario personal** (vale para todos los documentos) ni las **respuestas guardadas** de la IA (el plan de ejecuci\u00f3n deja preguntar de nuevo).'] },
  project: { t: 'El proyecto abierto', b: [
    'Arriba, junto al t\u00edtulo de cada paso: el proyecto abierto y sus dos archivos. Al pulsarlo:',
    ['**Nuevo proyecto**: cierra este (queda guardado) y vuelve a Archivos para cargar otros documentos.',
      '**Abrir otro proyecto**: la lista de los guardados en este navegador.',
      '**Reiniciar este proyecto** (tambi\u00e9n el bot\u00f3n **Reiniciar**, siempre a la vista junto al nombre): vuelve al proyecto reci\u00e9n cargado.',
      '**Cerrar este proyecto**: lo cierra sin borrarlo; sigue en Proyectos recientes.',
      '**Borrar este proyecto**: borra sus documentos, entidades y hallazgos de este navegador. La papelera de Proyectos recientes hace lo mismo.'],
    'Qu\u00e9 no se borra con un proyecto: las **respuestas guardadas** de la IA (se reutilizan en cualquier proyecto con el mismo texto; el plan de ejecuci\u00f3n deja preguntar de nuevo) ni el **registro de uso y gasto** (Ajustes \u203a Uso de IA).'] },
  'review-done': { t: 'Revisi\u00f3n terminada', b: [
    'Al acabar una revisi\u00f3n (tambi\u00e9n una diferida, aunque est\u00e9 en otro paso) UMBRA lo dice en esta ventana: los hallazgos nuevos, los que descart\u00f3 el Verificador, lo que queda pendiente, el coste y los errores, si los hubo.',
    ['Mientras una revisi\u00f3n diferida sigue en curso, la barra de pasos dice cu\u00e1ntas respuestas han llegado y Corregir lo avisa: espere a que termine antes de exportar, porque faltan hallazgos y lo que descarte el Verificador.',
      '**Coste desconocido**: el modelo no tiene precio. P\u00f3ngaselo en Ajustes \u203a Proveedores y modelos (US$ por mill\u00f3n de tokens) y UMBRA lo calcular\u00e1.',
      'En un banco de pruebas, tambi\u00e9n su resultado.'] ] },
  doctype: { t: 'Tipo de documento', b: [
    'Dice a los revisores qu\u00e9 clase de texto es, para que no se\u00f1alen como errores sus convenciones. Se a\u00f1ade una sola l\u00ednea a las instrucciones.',
    ['**Acta resumida**: el espa\u00f1ol narra en presente lo que el original cuenta en pasado (said: \u00abdice\u00bb) y \u00abhis delegation\u00bb puede darse con el nombre del pa\u00eds.',
      '**Acta literal**: lo dicho tal cual, en primera persona y en el tiempo del orador.',
      '**Resoluci\u00f3n o decisi\u00f3n**: el pre\u00e1mbulo con gerundio o participio y la parte dispositiva con el verbo en presente.',
      '**Informe**, **Estados financieros o presupuesto** y **Carta o nota verbal**: solo el tipo, como contexto.',
      'UMBRA lo deduce del s\u00edmbolo en el nombre del archivo (SR: acta resumida; PV: acta literal; RES o DEC: resoluci\u00f3n); c\u00e1mbielo si no acierta. Es el mismo en Archivos y en Revisar.',
      'Un banco propio puede traerlo en su banco.json (\u00abdocType\u00bb: sr, pv, res, report, fin o letter).'] ] },
  unmasked: { t: 'Sin enmascarar', b: [
    'Para un texto **ya publicado** (por ejemplo, un original que ya est\u00e1 en la web): la IA recibe el texto real de los dos documentos, sin etiquetas, y no hace falta el paso Enmascarar.',
    ['Solo para este proyecto: cada proyecto nuevo empieza enmascarado. Al marcarlo, UMBRA lo pregunta.',
      'Mientras est\u00e1 marcado, la barra de pasos lo dice bajo el nombre del proyecto, Revisar lo avisa y el plan de ejecuci\u00f3n lo repite antes de enviar; el informe de revisi\u00f3n dice que se revis\u00f3 sin enmascarar.',
      'Con el texto real, los revisores ven lo que las etiquetas ocultan (el g\u00e9nero de un cargo, un nombre propio, una cifra en su frase).',
      'Nombres oficiales sigue enviando su lista de nombres, como siempre.',
      'Para volver a enmascarar, desm\u00e1rquelo en Archivos.'] ] },

  // ------------------------------------------------------------------ Pretraducir (app/pretrad.html)
  pretrad: { t: 'Pretraducir', b: [
    'Una traducci\u00f3n inicial con su estilo, antes de revisar: la IA traduce el documento por tandas con su manual, sus normas, su parte ya revisada, sus referencias y las coincidencias de su Legacy.',
    ['**Documento**: pegue el original (un segmento por l\u00ednea) y, si la tiene, su parte ya traducida; Pretraducir lo divide en tandas. Cada tanda tiene tres pasos: pretraducir, revisar (pegue o escriba su versi\u00f3n) y aprender.',
      '**Aprender**: compara la pretraducci\u00f3n con su revisi\u00f3n y propone normas nuevas, que usted acepta o descarta en **Normas**. Las aceptadas se usan en las tandas siguientes.',
      '**Normas**: lo aprendido de sus revisiones, como una bandeja: **Por decidir** y **Aceptadas** (con su tipo); las descartadas y Consolidar, en **M\u00e1s**. El **Manual** que usa la IA est\u00e1 en la misma pesta\u00f1a.',
      '**Referencias** (con **Legacy**): lo que la IA consulta. Legacy y el manual se guardan en este navegador.',
      '**Ajustes**: **Gasto** (lo que ha costado cada llamada; tambi\u00e9n en Ajustes \u203a Uso de IA), **Calidad** y **Datos** (la copia de seguridad de Pretraducir, que no viaja en el archivo de sincronizaci\u00f3n).',
      '**Revisar en UMBRA** abre el documento como un proyecto de revisi\u00f3n.'],
    'El proveedor y el modelo de cada tarea se eligen en **Ajustes de IA** o en Ajustes \u203a M\u00f3dulos.'] },
  'pretrad-privacy': { t: 'Qu\u00e9 recibe la IA al pretraducir', b: [
    ['**El documento que traduce y sus revisiones, enmascarados**: los nombres van como etiquetas ({PAIS1}, {PER2}\u2026) y Pretraducir repone las formas espa\u00f1olas al recibir la traducci\u00f3n. Antes de enviar, comprueba que no se escapa ning\u00fan nombre: si se escapa, no env\u00eda nada y le pregunta.',
      '**Su Legacy, sus referencias y sus modelos de estilo, tal cual** (excepci\u00f3n elegida por usted): para que la IA imite c\u00f3mo traduce. Las coincidencias de Legacy se buscan con el texto ya enmascarado, para que no delaten los nombres ocultos.',
      '**Las citas de sus bitextos, tal cual, como las referencias**: con la casilla \u00abBuscar citas en mis bitextos\u00bb de DeepL Assistant (7.28.0 o posterior), antes de cada tanda DeepL Assistant busca en su ordenador los pasajes de sus bitextos que reutilizan sus segmentos (lo que le ense\u00f1ar\u00eda su secci\u00f3n Citas) y la IA recibe cada pasaje con su traducci\u00f3n oficial. Si una cita repite casi entero un segmento, deja ver sus nombres. Desde DeepL Assistant 7.29.0 tambi\u00e9n consulta esos bitextos con los nombres y t\u00e9rminos de la tanda, buscados en el texto ya enmascarado, como las referencias.',
      '**Su manual y sus normas**: tal cual; lo aprendido de un documento, enmascarado.',
      '**Traducir nombres**: solo la lista de nombres de organismos, \u00f3rganos, cargos, pa\u00edses y lugares, desordenada y con nombres de relleno; nunca personas ni el texto.',
      '**Sin enmascarar**: un documento ya publicado puede ir con su texto real. Cada documento nuevo empieza enmascarado y se pregunta antes de desactivarlo.'],
    'Con cada tanda va tambi\u00e9n la terminolog\u00eda de sus glosarios de DeepL Assistant que aparece en ella (le\u00edda con \u00abTraer los t\u00e9rminos de mis glosarios\u00bb; desde DeepL Assistant 7.28.0, tambi\u00e9n los t\u00e9rminos en min\u00fascula, que nunca se enmascaran), enmascarada como el resto. Debajo de la tanda, \u00abLa IA recibi\u00f3\u00bb dice cu\u00e1nto llev\u00f3 de cada cosa.',
    'Cada tanda pretraducida lo dice en una l\u00ednea verde (\u00abEnviado enmascarado: la IA no vio N datos ocultos\u00bb) o roja (sin enmascarar). \u00abVer lo enviado\u00bb muestra el texto exacto; tambi\u00e9n est\u00e1 en Lo enviado a la IA.'] },
  'pretrad-models': { t: 'Modelos de Pretraducir', b: [
    'Se eligen en la l\u00ednea **IA** de la cabecera del documento (\u00abPretraduce\u00bb y \u00abaprende\u00bb, cada uno con su men\u00fa) o en **Ajustes de IA**; el de aprender, tambi\u00e9n junto a cada bot\u00f3n **Aprender**. El esfuerzo, el contexto y el env\u00edo est\u00e1n en **Ajustes de IA**.',
    ['**Pretraducir con**: el modelo que traduce las tandas; el m\u00e1s fuerte que tenga. Con Claude, en el contexto **Completo**, la IA puede buscar en su Legacy y en sus referencias.',
      '**Aprender con**: el que compara su revisi\u00f3n con la pretraducci\u00f3n y redacta normas; tambi\u00e9n consolida normas y corrige avisos.',
      '**Traducir nombres con**: el que propone la forma espa\u00f1ola de los nombres sin propuesta.',
      'Sin modelo propio, cada tarea usa el general de Ajustes \u203a Proveedores y modelos. Los proveedores y las claves son los de UMBRA.',
      '**Esfuerzo**: cu\u00e1nto razona el modelo (se cobra como salida). **Contexto econ\u00f3mico**: de Legacy, las referencias y las tandas revisadas, solo lo relevante para la tanda; su traducci\u00f3n modelo del documento va siempre entera (hasta unos 150 KB) y, con Claude, se guarda una hora en la cach\u00e9 del proveedor: desde la segunda tanda se cobra a una d\u00e9cima parte. **Env\u00edo diferido**: la mitad de precio, pero tarda (hasta 24 horas); Pretraducir lo recoge sola mientras est\u00e1 abierta. Con Claude no se puede desde el navegador (su API de lotes no acepta llamadas de una p\u00e1gina web): se env\u00eda de forma inmediata.'] ] },
  'pretrad-uses': { t: 'Lo que usa la IA', b: [
    'Todo lo que la IA recibe con cada tanda de este documento, en un solo sitio y con su cifra.',
    ['**Tu traducci\u00f3n modelo**: la parte del documento que ya tradujiste; va entera en cada tanda (guardada una hora en la cach\u00e9 del proveedor). **A\u00f1adir m\u00e1s** suma m\u00e1s bitexto (original TAB traducci\u00f3n) delante de las tandas por traducir.',
      '**Tus revisiones**: cada tanda revisada y guardada pasa a ser modelo de las siguientes, sin gastar tokens.',
      '**Manual y normas aceptadas**: las propuestas que aprende la app no cuentan hasta que las aceptas; **Aceptar todas** las acepta como lo que son (norma, t\u00e9rmino o preferencia).',
      '**Glosarios de DeepL Assistant**: van los t\u00e9rminos que aparecen en la tanda, enmascarados como el resto.',
      '**Citas de tus bitextos**: con la casilla \u00abBuscar citas en mis bitextos\u00bb de DeepL Assistant, cada tanda lleva los pasajes de tus bitextos que reutiliza, con su traducci\u00f3n oficial. En la tanda se ven en rosa en el original; si el borrador no reproduce una, sale el aviso \u00abCita oficial\u00bb (sin IA). Con DeepL Assistant 7.29.0, tambi\u00e9n los segmentos de esos bitextos que contienen los nombres, t\u00e9rminos y citas cortas de la tanda (sin repetir las citas); una frase entre comillas que no aparece en ellos se se\u00f1ala a la IA como cita sin confirmar. \u00abComprobar\u00bb vuelve a preguntar a DeepL Assistant qu\u00e9 permite.',
      '**Referencias y Legacy**: van las coincidencias con la tanda. Adem\u00e1s, cuando un segmento de Legacy se parece mucho a uno de la tanda, va el pasaje entero que lo rodea (dos l\u00edneas antes y dos despu\u00e9s), como modelo de estilo: la IA ve c\u00f3mo escribe usted un p\u00e1rrafo seguido, no solo una frase. Unos pocos pasajes, con un tope fijo (menor en el contexto econ\u00f3mico).'],
    'Debajo de cada tanda pretraducida, **La IA recibi\u00f3** dice cu\u00e1nto llev\u00f3 de cada cosa.'] },
  'pretrad-adapt': { t: 'Adaptar una traducci\u00f3n existente', b: [
    'Para una traducci\u00f3n hecha en otro sitio (otra persona, un motor, una versi\u00f3n anterior): la IA la adapta a su estilo en lugar de traducir desde cero.',
    ['En una tanda sin pretraducir, **Adaptar una traducci\u00f3n existente\u2026**: pegue el bitexto o solo la columna en espa\u00f1ol, una l\u00ednea por segmento, y **Guardar**.',
      '**Adaptar al estilo** env\u00eda lo mismo que una pretraducci\u00f3n (manual, normas, su parte revisada, sus modelos, Legacy y referencias) m\u00e1s esa traducci\u00f3n, **enmascarada** como el original. La IA cambia solo lo que no sigue su estilo o no dice lo mismo; lo que ya est\u00e1 bien queda igual.',
      'El resultado es el borrador de la tanda: se revisa, se guarda y se aprende de \u00e9l como siempre. **Quitarla** vuelve a la pretraducci\u00f3n normal.'] ] },
  'pretrad-pend': { t: 'T\u00e9rminos sin traducir', b: [
    'Un nombre \u00abPor decidir\u00bb (sin forma espa\u00f1ola en la tabla de etiquetas) vuelve en la pretraducci\u00f3n tal como est\u00e1 en el original. Se marca en \u00e1mbar; al pasar el rat\u00f3n se ve su etiqueta.',
    ['**Aviso de la tanda**: cu\u00e1ntos t\u00e9rminos quedan sin traducir; cada nombre lleva a su fila en la tabla de etiquetas.',
      '**Se actualiza solo**: en cuanto escribe la forma espa\u00f1ola en la tabla (o se aprende de su revisi\u00f3n), se pone en cada segmento de las pretraducciones que a\u00fan no ha revisado. Sin IA y sin coste.',
      '**Lo que haya editado a mano no se toca**. Las tandas pretraducidas antes de este cambio reciben una propuesta de sustituci\u00f3n, que usted acepta o no.',
      '**Al copiar, descargar o enviar a DeepL Assistant** con t\u00e9rminos pendientes, Pretraducir pregunta antes; puede seguir igualmente.'] ] },
  'pretrad-tags': { t: 'Tabla de etiquetas', b: [
    'Cada nombre que se oculta a la IA, con su forma espa\u00f1ola. Lo \u00abPor decidir\u00bb no tiene forma todav\u00eda: escr\u00edbala aqu\u00ed, con su art\u00edculo si lo lleva (\u00abla Oficina\u2026\u00bb da g\u00e9nero y n\u00famero).',
    ['**Por decidir**: cada fila tiene tres salidas: **Aceptar** la forma espa\u00f1ola (si hay una sugerencia, de su glosario, de DeepL Assistant o de su traducci\u00f3n, ya est\u00e1 escrita), **Despu\u00e9s** (la pretraducci\u00f3n deja el original, marcado en \u00e1mbar, para decidirla en contexto) o **No enmascarar**. El tipo, el art\u00edculo y el original est\u00e1n en \u22ef.',
      '**M\u00e1s**: copiar los nombres para DeepL y pegar sus traducciones, que investigue DeepL Assistant o preguntar a una IA (solo la lista de nombres).',
      '**Desenmascarar**: pulse una etiqueta en el texto de la tanda y elija \u00abNo enmascarar\u00bb. Lo desenmascarado queda en \u00abNo se enmascaran\u00bb, con \u00abvolver a enmascarar\u00bb.',
      '**Enmascarar algo m\u00e1s**: selecci\u00f3nelo con el rat\u00f3n en el texto.',
      'Lo que escribe se guarda solo, pasa a su glosario de etiquetas y se aplica a las pretraducciones que a\u00fan no ha revisado (sin IA).',
      'Al guardar su revisi\u00f3n, Pretraducir aprende las formas espa\u00f1olas que puso a los nombres (tambi\u00e9n a los que estaban por decidir) y las aplica igual; puede deshacerlo.',
      '**Sin pretraducir**: si traduce una tanda usted mismo, p\u00e9guela en \u00abTu traducci\u00f3n\u00bb. Pretraducir lee en ella, sin IA, la forma espa\u00f1ola de cada nombre etiquetado y la deja en la tabla **por confirmar**.'] ] },
  'pretrad-review': { t: 'Revisar en UMBRA', b: [
    'Abre el documento en UMBRA como un proyecto de revisi\u00f3n: el original y, de cada segmento, su versi\u00f3n m\u00e1s reciente (la revisada o, si no, la pretraducci\u00f3n). No se env\u00eda nada a la IA.',
    ['El proyecto nuevo empieza enmascarado, como todos: pase por Enmascarar y luego por Revisar.',
      'Pretraducir sigue abierta en su pantalla, con sus tandas.'] ] },

  // ------------------------------------------------------------------ step 2: mask
  'mask-tools': { t: 'Paso 2 \u00b7 Enmascarar', b: [
    ['Si hay **cifras sin pareja** (una cifra que no est\u00e1 igual en las dos lenguas: posible error), un aviso rojo dice cu\u00e1ntas. Cu\u00e1ntas entidades hay y cu\u00e1ntas tienen problemas se ve en la lista de la izquierda y en el paso 2 de la barra.',
      '**Qu\u00e9 enmascarar**: las categor\u00edas (Cifras, Fechas, Organismos\u2026); pulse una para dejar de enmascararla o para volver a hacerlo. El men\u00fa sigue abierto para cambiar varias.',
      '**Opciones**: la lengua del original (ingl\u00e9s o franc\u00e9s), n\u00fameros en letra, siglas desconocidas y deshacer lo hecho a mano.',
      '**Ver original / Ver etiquetas**: alterna entre las etiquetas y el texto real.',
      '**Enmascarar selecci\u00f3n** ([[Alt+E]]): enmascara lo que haya seleccionado en una hoja.',
      '**Exportar enmascarado**: documentos censurados, tabla biling\u00fce, texto para una IA externa y mapa de claves.',
      '**Siguiente: revisar**: el paso 3, elegir qu\u00e9 revisa la IA.'] ] },
  'mask-options': { t: 'Opciones de enmascarado', b: [
    ['**Lengua del original**: ingl\u00e9s o franc\u00e9s (cambia c\u00f3mo se reconocen las entidades y se cortan las oraciones).',
      '**N\u00fameros escritos en letra** (\u00abdoscientos\u00bb, \u00abthree\u00bb\u2026): se enmascaran como cifras.',
      '**Siglas desconocidas presentes en ambos textos**: una sigla que no est\u00e1 en las listas pero aparece igual en el original y en la traducci\u00f3n se enmascara.',
      '**Volver a enmascarar todo lo que se quit\u00f3 a mano**: anula los \u00abNo enmascarar\u00bb.',
      '**Deshacer todos los emparejamientos**: separa las entidades que se emparejaron a mano.',
      '**Volver a mostrar lo marcado como \u00abEst\u00e1 bien as\u00ed\u00bb o \u00abNo son la misma\u00bb**: lo devuelve a la lista Por resolver.',
      '**Quitar los t\u00e9rminos a\u00f1adidos a mano en este proyecto**: borra lo enmascarado con [[Alt+E]] (su diccionario personal no cambia).'] ] },
  'mask-export': { t: 'Exportar enmascarado', b: [
    ['**Original / Traducci\u00f3n enmascarada**: el mismo documento, en su formato, con etiquetas en lugar de los datos. Sirve para enviarlo a una IA o a otra persona sin datos sensibles.',
      '**Tabla biling\u00fce (XLSX o HTML)**: original y traducci\u00f3n enmascarados, p\u00e1rrafo a p\u00e1rrafo.',
      '**Copiar para IA externa**: el texto enmascarado con las instrucciones de revisi\u00f3n, para pegarlo en ChatGPT, Gemini, Claude\u2026',
      '**Importar respuesta de IA externa**: convierte la respuesta de esa IA en hallazgos de Revisar.',
      '**Mapa de claves**: la lista etiqueta \u2192 texto real. Contiene los datos reales: p\u00f3ngale contrase\u00f1a y gu\u00e1rdelo aparte.'] ] },
  entities: { t: 'Entidades del documento', b: [
    'Una entidad es un dato que UMBRA tapa con una etiqueta (`{CARGO1}`, la misma en las dos lenguas): cifras, fechas, s\u00edmbolos y direcciones (por su forma), organismos, \u00f3rganos, pa\u00edses, lugares y cargos (por sus listas triling\u00fces), personas (tras \u00abMr.\u00bb, \u00abSra.\u00bb, \u00abM.\u00bb\u2026; una vez reconocida, tambi\u00e9n su nombre o su apellido solos en el resto del documento, salvo si son tambi\u00e9n una palabra corriente del texto), siglas presentes en las dos lenguas y lo que usted a\u00f1ada.',
    'Si un organismo aparece con su nombre y con su sigla, las dos formas llevan el mismo n\u00famero y la sigla, adem\u00e1s, una \u00abs\u00bb: **ORG5** y **ORG5s**. Es una sola entidad con un solo recuento; la IA ve qu\u00e9 es nombre y qu\u00e9 es sigla, y la sigla vuelve en la forma de cada lengua (UNDP / PNUD).',
    '**Por resolver**: arriba, solo lo que no cuadra, una l\u00ednea por problema, y cu\u00e1ntas etiquetas cuadran ya. Lo que resuelve desaparece de la lista.',
    ['**\u00abX\u00bb no est\u00e1 en la traducci\u00f3n** (o en el original): est\u00e1 en una lengua y no en la otra. **Se\u00f1alarla en la traducci\u00f3n**: UMBRA va al p\u00e1rrafo y espera a que seleccione en la otra hoja (arrastrando el rat\u00f3n o con doble clic) el texto que le corresponde, que queda con la misma etiqueta. [[Esc]] o el mismo bot\u00f3n cancelan. Si la selecci\u00f3n pisa una etiqueta de color, pulse antes **Ver original**.',
      '**\u00abX\u00bb y \u00abY\u00bb parecen la misma**: una etiqueta solo en el original y otra solo en la traducci\u00f3n que UMBRA cree que son la misma entidad (en el mismo p\u00e1rrafo o con la misma sigla). **Unir** las deja con una sola etiqueta; **No son la misma**, no vuelve a proponerlas juntas.',
      '**4 en el original, 3 en la traducci\u00f3n**: no aparece el mismo n\u00famero de veces; debajo, en qu\u00e9 p\u00e1rrafo falta o sobra. **Se\u00f1alar la que falta** funciona como arriba.',
      '**Una vez \u00abX\u00bb (5 veces \u00abY\u00bb)**: la traducci\u00f3n la nombra de varias maneras. **Ver \u00a7n** lleva a cada p\u00e1rrafo.',
      '**Est\u00e1 bien as\u00ed**: la deja como est\u00e1 y deja de salir entre lo pendiente (se deshace en su men\u00fa \u00ab\u2026\u00bb o en Opciones).'],
    '**Pulse una l\u00ednea**: las dos hojas van al lugar; la oraci\u00f3n sale en amarillo en las dos lenguas y la etiqueta, con un anillo rojo muy visible que late unos segundos. Otra pulsaci\u00f3n: el lugar siguiente.',
    'El men\u00fa **\u2026** de cada l\u00ednea: lugar anterior y siguiente, **Es la misma que\u2026** (Emparejar), **Categor\u00eda**, **A mi diccionario** (se enmascarar\u00e1 en todos los documentos) y **No enmascarar**.',
    '**Todas las etiquetas**: plegada debajo, la tabla completa (etiqueta, original, traducci\u00f3n y estado), con el filtro de categor\u00eda; la fila elegida tiene su men\u00fa \u00ab\u2026\u00bb.'] },
  sheets: { t: 'Las dos hojas', b: [
    'A la izquierda, el original; a la derecha, la traducci\u00f3n, con las etiquetas en color.',
    ['**Clic en una oraci\u00f3n**: se resalta en amarillo con su pareja en la otra hoja, que se desplaza hasta ponerla a la misma altura. Si las oraciones no se corresponden una a una, UMBRA las empareja por su longitud y sus etiquetas; si no hay pareja, marca el p\u00e1rrafo m\u00e1s cercano.',
      '**Rat\u00f3n sobre una etiqueta**: se ve lo que oculta, y su pareja en la otra hoja brilla.',
      '**Clic en una etiqueta**: la entidad se selecciona y se rodea de un anillo rojo en las dos oraciones; en la lista sale su l\u00ednea (o su fila de Todas las etiquetas).',
      '**Clic derecho en una frase \u203a Desenmascarar**: muestra el texto real de esa frase y de su pareja hasta que pulse otra frase.',
      '**Para enmascarar algo que UMBRA no ha detectado**: selecci\u00f3nelo y pulse [[Alt+E]], o clic derecho \u203a **Enmascarar la selecci\u00f3n\u2026**',
      '**Clic derecho en una etiqueta \u203a Ampliar con \u00abpalabra\u00bb**: cuando a la etiqueta le falta la palabra de antes o de despu\u00e9s (\u00absouthern\u00bb en \u00absouthern Africa\u00bb), abre **Enmascarar la selecci\u00f3n** con el texto ampliado y su misma categor\u00eda; elija all\u00ed su pareja en la otra lengua (UMBRA la sugiere).',
      '[[\u2190]] / [[\u2192]]: oraci\u00f3n anterior y siguiente. **Buscar\u2026**: lleva al primer texto que coincide.',
      '[[Ctrl]]+rueda del rat\u00f3n sobre las hojas ampl\u00eda el texto.'] ] },
  'mask-selection': { t: 'Enmascarar una selecci\u00f3n', b: [
    'Se enmascaran todas las apariciones del texto en esa hoja.',
    ['**Categor\u00eda**: la que mejor encaje; si ninguna, Personalizada. Si elige una entidad de la lista, toma su categor\u00eda.',
      '**Es la misma entidad que**: la tabla de la otra lengua (Original, Traducci\u00f3n y por qu\u00e9), con buscador y filtros. Primero van las m\u00e1s probables (en el mismo p\u00e1rrafo, sin pareja, con la misma sigla o una forma parecida) y la mejor viene marcada como **Sugerida**. Elija \u00abNo\u00bb si es una entidad nueva.',
      '**Forma en la otra lengua**: c\u00f3mo aparece en el otro documento, para enmascararla tambi\u00e9n.',
      '**Mi diccionario personal**: se enmascarar\u00e1 en todos los documentos (y viaja en el archivo de sincronizaci\u00f3n).'],
    'Si se equivoca: Opciones \u203a Quitar los t\u00e9rminos a\u00f1adidos a mano.'] },
  'external-copy': { t: 'Copiar para IA externa', b: [
    'Para usar una IA de chat (ChatGPT, Gemini, Claude\u2026) sin configurar ninguna clave.',
    ['Marque qu\u00e9 revisar. Con **Incluir el original** la revisi\u00f3n es biling\u00fce.',
      'Pulse **Copiar** (o Descargar .txt) y pegue el texto en la IA.',
      'Copie su respuesta entera y use **Importar respuesta de IA externa**.'],
    'Solo sale texto enmascarado. La red de seguridad tambi\u00e9n mira este texto: si un nombre se hab\u00eda escapado, va con su etiqueta y un aviso lo dice.'] },
  'external-import': { t: 'Importar respuesta de IA externa', b: [
    'Pegue la respuesta completa de la IA. UMBRA reconoce las l\u00edneas con el formato que se le pidi\u00f3 (`12 | OMI | MAY | cita | sugerencia | motivo`) y descarta el resto.',
    'Las etiquetas se convierten en el texto real y los hallazgos aparecen en Revisar con el origen \u00abIA externa\u00bb.'] },
  sent: { t: 'Lo enviado a la IA', b: [
    'Lo que de verdad ha salido de este navegador hacia la IA, llamada por llamada, tal como lo registra la puerta de salida.',
    ['**Ver lo enviado** (en el hallazgo elegido de Corregir): ese p\u00e1rrafo exactamente como sali\u00f3, con las etiquetas en color.',
      '**Todas las llamadas** (men\u00fa M\u00e1s): hora, revisor, modelo y tama\u00f1o de cada una; p\u00falsela para ver el texto y, plegadas, las instrucciones que lo acompa\u00f1aron.',
      '**Red de seguridad**: antes de enviar un texto enmascarado, UMBRA busca en \u00e9l las palabras reales de lo que ha enmascarado en el documento (nombres, organismos, cargos, lugares, s\u00edmbolos...). Si alguna se hab\u00eda escapado, la cambia por su etiqueta y avisa; la llamada lo indica aqu\u00ed.',
      'No mira: la tabla de **Nombres oficiales** (que env\u00eda nombres a prop\u00f3sito), un proyecto **Sin enmascarar**, las cifras sueltas ni una palabra que tambi\u00e9n aparezca en min\u00fascula en el texto.'],
    'El registro se guarda solo en memoria: se borra al recargar la p\u00e1gina o al abrir otro proyecto. Lo que viene de la cach\u00e9 o de una IA externa no pasa por aqu\u00ed; entonces se ve c\u00f3mo se enviar\u00eda hoy el p\u00e1rrafo.'] },
  merge: { t: 'Emparejar entidades', b: [
    '**Para qu\u00e9 sirve**: a veces UMBRA da dos etiquetas distintas a una sola entidad, porque en cada lengua se escribe de otra forma. Por ejemplo, \u00abUNDP\u00bb en el original queda como `{ORG4}` y \u00abPNUD\u00bb en la traducci\u00f3n como `{ORG7}`: las dos salen como \u00abSin pareja\u00bb.',
    'Muchas veces UMBRA ya lo propone en **Por resolver** (\u00abparecen la misma\u00bb, bot\u00f3n **Unir**). Si no, en el men\u00fa \u00ab\u2026\u00bb de una de ellas, **Es la misma que\u2026**.',
    '**La tabla**: cada etiqueta de la otra lengua con su forma en el **Original** y en la **Traducci\u00f3n** (\u00ab\u2014\u00bb si no est\u00e1) y **Por qu\u00e9** se propone. Empieza por las m\u00e1s probables y la mejor viene marcada como **Sugerida**. Arriba, el buscador y los filtros **Mismo p\u00e1rrafo**, **Sin pareja** y **Solo** su categor\u00eda; debajo, en qu\u00e9 etiqueta quedar\u00e1. Desde ese momento llevan la misma etiqueta y dejan de salir como problema.',
    'Para deshacerlo: Opciones \u203a Deshacer todos los emparejamientos.'] },

  // ------------------------------------------------------------------ steps 3 and 4: review and correct
  'review-tools': { t: 'Paso 4 \u00b7 Corregir', b: [
    'Una fila por segmento con hallazgos: n\u00famero de p\u00e1rrafo, el **original**, la **traducci\u00f3n** con lo se\u00f1alado subrayado y, a la derecha, cada hallazgo con su gravedad y su m\u00f3dulo. A la derecha de la pantalla, el hallazgo elegido.',
    ['El resumen cuenta los hallazgos pendientes por gravedad: cr\u00edticos, mayores, menores y sugerencias.',
      '**Segmentos / Documento**: filas alineadas o las dos hojas completas, como en Final Check.',
      '**Tabla**: los hallazgos en una ventana aparte (como la de Transformations de Final Check).',
      '**Vaciar**: borra los hallazgos para empezar de cero.',
      '**M\u00e1s**: el Verificador, decisiones en bloque, la IA externa y el banco de pruebas.',
      '**Exportar**: pasa al paso 5.'],
    'Teclas: [[J]] / [[K]] siguiente y anterior, [[A]] aceptar, [[R]] rechazar, [[E]] editar la propuesta.'] },
  modules: { t: 'Paso 3 \u00b7 Revisar', b: [
    'Tres revisores con IA. Marque los que necesite y pulse **Revisar ahora**: antes de gastar nada, UMBRA ense\u00f1a el plan con el coste estimado.',
    ['**Sentido**: la revisi\u00f3n de fondo. Compara cada p\u00e1rrafo con el original y se\u00f1ala lo que la traducci\u00f3n dice distinto, lo que falta y lo que sobra, aunque sea una palabra que cambie el alcance. Conviene darle el modelo m\u00e1s fuerte (Ajustes \u203a M\u00f3dulos).',
      '**Redacci\u00f3n**: lee solo el espa\u00f1ol, como un revisor de la ONU: gram\u00e1tica que afecta a la sintaxis, la coma de los incisos y el estilo institucional (calcos, pasivas, gerundios, registro). La ortograf\u00eda la corrige Word.',
      '**Nombres oficiales**: denominaci\u00f3n oficial y coherencia de organismos, \u00f3rganos, cargos, pa\u00edses y lugares; solo env\u00eda la lista de esos nombres, sin el texto. Tambi\u00e9n los nombres del original que la traducci\u00f3n de su p\u00e1rrafo no muestra (un nombre mal traducido no se reconoce y queda \u00abSin pareja\u00bb): la IA da la denominaci\u00f3n oficial y, si no est\u00e1 en esa traducci\u00f3n, sale un hallazgo.'],
    'Despu\u00e9s, el **Verificador** repasa los hallazgos y descarta los falsos positivos.',
    '**Modelo** de cada tarjeta: \u00abGeneral\u00bb (el elegido en Ajustes) o cualquier modelo de un proveedor con clave; es el mismo ajuste que en Ajustes \u203a M\u00f3dulos. Si un modelo no tiene precio, la tarjeta dice **Sin precio** y el coste no se puede calcular hasta que se lo ponga en Ajustes \u203a Proveedores y modelos.',
    '**Exigencia** de cada tarjeta: **Solo lo importante** (lo que cambia lo que se entiende, aunque sea una palabra), **Normal** (tambi\u00e9n lo menor) o **Exhaustiva** (tambi\u00e9n las mejoras opcionales). Debajo, el modelo y el coste estimado; mientras revisa, el avance. El modelo se cambia en Ajustes \u203a M\u00f3dulos.'] },
  'review-more': { t: 'Men\u00fa M\u00e1s', b: [
    ['**Banco de pruebas** (o su **Resultado**, si est\u00e1 abierto): medir lo que detecta cada m\u00f3dulo.',
      '**Lo enviado a la IA**: cada llamada desde que abri\u00f3 el proyecto, con el texto exacto que sali\u00f3.',
      '**Copiar para IA externa / Importar respuesta**: revisar con una IA de chat sin clave.',
      '**Comparar con la versi\u00f3n final** (en Corregir): la traducci\u00f3n ya revisada y entregada frente a los hallazgos de UMBRA: acertados, espurios y omitidos probables, un resumen para ajustar UMBRA y un banco de pruebas con ese trabajo.',
      '**Verificar los hallazgos pendientes de la IA** (en Corregir): los manda al Verificador, que descarta los falsos positivos. Cuesta poco: solo env\u00eda los hallazgos con su contexto.',
      '**Los hallazgos que se ven** (en Corregir): aceptar, rechazar o volver a pendientes todos los que pasan los filtros.',
      '**Configurar m\u00f3dulos y modelos** (en Revisar): atajo a Ajustes \u203a M\u00f3dulos.'] ] },
  'review-export': { t: 'Paso 5 \u00b7 Exportar', b: [
    ['**DOCX con control de cambios y comentarios**: los hallazgos ACEPTADOS entran como cambios controlados (que acepta o rechaza en Word) y los dem\u00e1s, como comentarios de Word.',
      '**Sin comentarios**: solo los cambios.',
      '**Con los cambios aplicados**: documento limpio. Es la opci\u00f3n de PPTX y XLSX, que no tienen control de cambios.',
      '**Informe HTML o Excel**: todos los hallazgos, salvo los descartados por el Verificador.',
      '**Hallazgos para valorar (Excel)**: una fila por hallazgo con columnas para su opini\u00f3n; v\u00e9ase su propia ayuda.',
      '**Documentos enmascarados** y **Proyecto (.umbra)**: lo mismo que en Enmascarar y para seguir otro d\u00eda.'],
    'Si quedan hallazgos por revisar, **Volver a Corregir** le lleva a ellos.'] },
  findings: { t: 'Filtros de Corregir', b: [
    'Qu\u00e9 hallazgos se ven: por **m\u00f3dulo** (botones con su n\u00famero), por **estado** (lo que usted ya decidi\u00f3) y por **gravedad**, y el cuadro **Buscar en el texto** (busca en la cita, la propuesta, el motivo y los dos p\u00e1rrafos).',
    ['Gravedad: **Cr\u00edtica** cambia el sentido, **Mayor** es un error claro, **Menor** un detalle y **Sugerencia** una mejora opcional.',
      '**Pulse una fila**: elige el hallazgo de la oraci\u00f3n pulsada (o el primero de la fila); la oraci\u00f3n y su pareja del original se marcan en amarillo y el texto exacto, en amarillo intenso. Pulse otra vez para pasar al siguiente de la fila.',
      '**Segmentos**: una fila por segmento con hallazgos. **Documento**: las dos hojas completas, con la navegaci\u00f3n por oraciones de Final Check.'],
    'Solo lo ACEPTADO se aplica al exportar.'] },
  'findings-reset': { t: 'Vaciar los hallazgos', b: [
    ['**Todos** o **solo los pendientes**: los aceptados y rechazados se pueden conservar.',
      'Solo borra hallazgos de este proyecto: los documentos y las entidades no se tocan.'],
    'Las **respuestas guardadas** de la IA no se borran aqu\u00ed. UMBRA guarda lo que contest\u00f3 para no pagar dos veces por el mismo p\u00e1rrafo (con el mismo modelo y las mismas instrucciones, en cualquier proyecto). Al revisar, el plan dice cu\u00e1ntos p\u00e1rrafos se reutilizan y su bot\u00f3n **Preguntar de nuevo a la IA** hace que los lea otra vez.'] },
  feedback: { t: 'Hallazgos para valorar', b: [
    'Un Excel para decir qu\u00e9 hallazgos son buenos y cu\u00e1les no, y as\u00ed ajustar las reglas y las instrucciones de los m\u00f3dulos.',
    ['Una fila por hallazgo: lugar, m\u00f3dulo, gravedad, cita, propuesta, motivo, origen y la oraci\u00f3n del original y de la traducci\u00f3n.',
      '**Su valoraci\u00f3n** (lista desplegable): Correcto, Falso positivo, Gravedad excesiva, Gravedad insuficiente, Propuesta mejorable o Dudoso.',
      '**Gravedad correcta** y **Comentario**: lo que habr\u00eda que cambiar.',
      '**Enmascarado**: sin datos reales, para compartirlo sin riesgo.'],
    'No cambie las columnas ID ni \u00a7: sirven para encontrar cada hallazgo.'] },
  bench: { t: 'Banco de pruebas', b: [
    'Un documento de prueba hecho con su informe de revisi\u00f3n: p\u00e1rrafos con errores conocidos (de sentido, omisiones, adiciones, nombres oficiales y gram\u00e1tica) y p\u00e1rrafos correctos.',
    ['**Cargar**: se abre como un proyecto aparte; el que ten\u00eda abierto queda guardado (en Proyectos).',
      'En Revisar, marque los revisores con los modelos y la exigencia que quiera probar y pulse **Revisar ahora**.',
      '**Resultado**: cu\u00e1ntos errores detecta cada m\u00f3dulo, cu\u00e1les se le escapan, cu\u00e1les descart\u00f3 el Verificador y cu\u00e1nto **ruido** mete (hallazgos que no corresponden a ning\u00fan error).',
      '**Copiar el resumen**: p\u00e9guelo en el chat para ajustar las instrucciones de los m\u00f3dulos.',
      'Antes de repetir una prueba, use **Vaciar** (en Corregir) con \u00abOlvidar las respuestas guardadas\u00bb.',
      '**Cargar un banco propio (.zip)**: el mismo tipo de prueba con sus propios p\u00e1rrafos, por ejemplo traducciones ya aprobadas de su corpus (todo lo que se se\u00f1ale en ellas es ruido). El .zip lleva banco.json y los dos documentos, banco_en.docx (o banco_fr.docx) y banco_es.docx; se queda en este equipo.'],
    'Sirve para comparar modelos, exigencias e instrucciones con datos, y no a ojo.'] },
  'review-sheets': { t: 'Vista Documento', b: [
    ['La traducci\u00f3n lleva subrayados los hallazgos visibles, con el color de su gravedad.',
      '**Clic en una oraci\u00f3n**: se resalta con su pareja en el original y, si tiene hallazgos, se elige el primero (pulse otra vez para ver el siguiente).',
      'Una marca \u00ab+ omisi\u00f3n\u00bb al final de un p\u00e1rrafo indica algo que falta.',
      '[[\u2190]] / [[\u2192]]: oraci\u00f3n anterior y siguiente. Al pasar el rat\u00f3n por un p\u00e1rrafo, su pareja se recuadra.',
      'Solo se marcan los hallazgos que pasan los filtros.'] ] },
  inspector: { t: 'El hallazgo elegido', b: [
    'A la derecha de Corregir, el hallazgo elegido: gravedad, m\u00f3dulo y lugar (\u00a7 p\u00e1rrafo.oraci\u00f3n).',
    ['**Dice**: el texto se\u00f1alado en la traducci\u00f3n (o \u00abFalta algo\u00bb, si es una omisi\u00f3n).',
      '**Propuesta**: la correcci\u00f3n que se aplicar\u00e1. Puede cambiarla antes de aceptar ([[E]] la abre; [[Ctrl+Intro]] acepta desde ella).',
      '**Aceptar** [[A]]: se aplicar\u00e1 al exportar (si la propuesta est\u00e1 vac\u00eda en una adici\u00f3n, **Suprimir**). **Rechazar** [[R]] e **Ignorar** lo apartan; **Deshacer** lo devuelve a pendiente.',
      'Despu\u00e9s de decidir, pasa solo al siguiente. Las flechas de arriba, o [[J]] / [[K]], van al siguiente y al anterior.'],
    'Si la cita no se encontr\u00f3 en el texto, Aceptar no puede aplicarla: corr\u00edjalo en Word.'] },
  plan: { t: 'Plan de ejecuci\u00f3n', b: [
    'Lo que se va a enviar, antes de gastar nada:',
    ['Lotes por m\u00f3dulo (dos m\u00f3dulos \u00abfusionados\u00bb comparten llamada), el modelo del cribado y el de la pasada a fondo.',
      'P\u00e1rrafos **en cach\u00e9** (respuestas guardadas): ya revisados con el mismo texto, el mismo modelo y las mismas instrucciones, en este u otro proyecto; no se pagan otra vez. **Preguntar de nuevo a la IA** rehace el plan sin ellos (con su coste) para que la IA los lea otra vez. **Repetidos**: se revisan una vez.',
      'Total aproximado de llamadas, tokens y coste (precios de lista). El gasto real queda en Uso de IA.',
      '**Presupuesto m\u00e1ximo**: UMBRA deja de enviar al llegar a esa cifra (vac\u00edo = sin l\u00edmite).',
      '**Modo diferido (lotes)**: la primera pasada cuesta la mitad, pero tarda de minutos a horas.'],
    'Solo sale texto enmascarado.'] },
  deferred: { t: 'Lotes diferidos', b: [
    'Revisiones enviadas en **modo diferido**: el proveedor las procesa a mitad de precio cuando tiene capacidad (de minutos a 24 horas).',
    ['UMBRA pregunta por ellas cada minuto mientras la p\u00e1gina est\u00e1 abierta, y al volver a abrir el proyecto.',
      '**Comprobar**: preguntar ahora. **Cancelar**: anularlas en el proveedor. **Quitar**: borrar la tarjeta.',
      'Cuando llegan las respuestas, UMBRA termina sola la revisi\u00f3n (la pasada a fondo y el Verificador, al precio normal) y a\u00f1ade los hallazgos.'],
    'Puede cerrar la p\u00e1gina mientras tanto.'] },

  // ------------------------------------------------------------------ step 5: export
  'export-corrected': { t: 'Traducci\u00f3n revisada', b: [
    ['Aplica los hallazgos **ACEPTADOS** en Corregir.',
      '**DOCX con control de cambios y comentarios**: cada correcci\u00f3n es un cambio controlado de Word (puede aceptarlo o rechazarlo en Word) y los hallazgos sin aplicar van como comentarios.',
      '**Con los cambios aplicados**: documento limpio, sin marcas. Es lo que se obtiene en PPTX y XLSX.'],
    'El archivo original no se modifica: se descarga una copia.'] },
  'export-reports': { t: 'Informes', b: [
    ['**Informe HTML**: para leer o imprimir, con cada hallazgo, su estado y su contexto.',
      '**Informe Excel**: una fila por hallazgo, para filtrar u ordenar.',
      '**Hallazgos en JSON**: los datos en bruto, para guardarlos o procesarlos.'],
    'No incluyen los hallazgos descartados por el Verificador. Para valorar los hallazgos, use Hallazgos para valorar (Excel), en este mismo paso.'] },
  'export-masked': { t: 'Exportar enmascarado', b: [
    'El documento con etiquetas en lugar de los datos (mismo formato) o la tabla biling\u00fce enmascarada. Las mismas opciones est\u00e1n en el paso 2, Enmascarar, en **Exportar enmascarado**.'] },
  'project-file': { t: 'Proyecto (.umbra)', b: [
    ['Un archivo **.umbra** guarda los dos documentos, las entidades y los hallazgos, para seguir otro d\u00eda o en otro equipo.',
      'Contiene el texto REAL: use **Guardar proyecto cifrado** si va a salir de su ordenador (la contrase\u00f1a no se puede recuperar).',
      'Se abre en el paso 1, Archivos, con **Abrir proyecto (.umbra)**, y queda como estaba.'],
    'Los proyectos tambi\u00e9n se guardan solos en este navegador (**Proyectos**, al pie de la barra de pasos).'] },

  // ------------------------------------------------------------------ settings: modules
  'module-settings': { t: 'M\u00f3dulos de revisi\u00f3n', b: [
    ['**Activo**: si se desactiva, el m\u00f3dulo no se ejecuta aunque est\u00e9 marcado en Revisar.',
      '**Modelo**: el proveedor y el modelo de cada revisor. **Sentido** lee todo el texto con el modelo que elija: conviene el m\u00e1s fuerte. **Redacci\u00f3n** y **Nombres oficiales** pueden ir con uno econ\u00f3mico; el **Verificador**, con uno bueno.',
      '**Exigencia**: **Solo lo importante** (errores cr\u00edticos o mayores; recomendado para Sentido), **Normal** (tambi\u00e9n los menores; Redacci\u00f3n, de serie) o **Exhaustiva** (tambi\u00e9n matices y mejoras opcionales). Lo que quede fuera de la exigencia se descarta aunque la IA lo devuelva.',
      '**Verificar**: los hallazgos del m\u00f3dulo pasan por el Verificador, que descarta falsos positivos y lo que no sea de la tarea del m\u00f3dulo.',
      '**Pistas** (solo en la tarjeta de Redacci\u00f3n de Revisar): un programa local marca los p\u00e1rrafos con una palabra repetida cerca o muchos nombres en -ci\u00f3n (si el original no los tiene) y se lo dice a la IA, que decide. No es una comprobaci\u00f3n sin IA y cuesta muy pocos tokens. Est\u00e1 desactivada de serie: compruebe con el Banco de pruebas y la comparaci\u00f3n con la versi\u00f3n final si le ayuda.'],
    'Lo dem\u00e1s est\u00e1 en **Opciones avanzadas**: no hace falta tocarlo.'] },
  'module-advanced': { t: 'Opciones avanzadas', b: [
    ['**Razonamiento**: cu\u00e1nto \u00abpiensa\u00bb el modelo antes de responder. M\u00e1s razonamiento = mejor juicio, pero se cobra como salida.',
      '**Palabras por lote**: tama\u00f1o de cada env\u00edo. \u00abAuto\u00bb va bien.',
      '**Presupuesto**: tope de gasto por ejecuci\u00f3n del m\u00f3dulo.'] ] },
  'module-prompts': { t: 'Instrucciones de cada m\u00f3dulo', b: [
    'Lo que se le pide a la IA en cada m\u00f3dulo. Puede ampliarlas o cambiarlas (por ejemplo, para insistir en algo) y volver a las de serie con **Restaurar las de serie**.',
    'El formato de respuesta y la explicaci\u00f3n de las etiquetas se a\u00f1aden siempre por su cuenta.'] },

  // ------------------------------------------------------------------ settings: providers
  providers: { t: 'Proveedores de IA', b: [
    'Cada proveedor es un perfil con su clave y sus modelos.',
    ['**Editar**: escriba o cambie la clave de API y la lista de modelos.',
      '**Probar conexi\u00f3n**: comprueba la clave y si el proveedor admite llamadas desde una p\u00e1gina web (CORS).',
      '**+ A\u00f1adir proveedor**: cualquier servicio compatible con OpenAI (OpenAI, OpenRouter, Groq, DeepSeek, Ollama\u2026), Azure o Anthropic.',
      '**Ocultar / Restaurar**: los de serie no se borran; se ocultan o vuelven a su estado inicial.'],
    'Las claves se guardan solo en este navegador. D\u00f3nde conseguirlas: en la web de cada proveedor (Google AI Studio para Gemini, console.mistral.ai para Mistral\u2026). El modelo de cada m\u00f3dulo se elige en Ajustes \u203a M\u00f3dulos.'] },
  'general-provider': { t: 'Proveedor general', b: [
    'El modelo que usa todo m\u00f3dulo que no tenga uno propio (o cuyo proveedor no tenga clave). Si no elige ninguno, se usa el primer proveedor con clave.'] },
  'provider-edit': { t: 'Perfil de proveedor', b: [
    ['**Tipo**: Gemini, Mistral, Anthropic, Azure o compatible con OpenAI (la mayor\u00eda de servicios). En los proveedores de serie est\u00e1 fijo (un perfil de Gemini es siempre Gemini): para otro servicio, use **+ A\u00f1adir proveedor**.',
      '**Clave de API**: se guarda solo en este navegador.',
      '**URL base**: la direcci\u00f3n de la API (por ejemplo, `https://api.openai.com/v1`); las plantillas la rellenan.',
      '**Confianza**: \u00abExterno\u00bb = servicio en Internet (solo recibe texto enmascarado); \u00abLocal\u00bb = un modelo en su propio equipo (Ollama, LM Studio\u2026).',
      '**Modelos**: escriba el nombre exacto de la API del modelo y pulse A\u00f1adir.',
      '**API de lotes** (compatibles con OpenAI): permite el modo diferido a mitad de precio.',
      '**Probar con**: comprueba la conexi\u00f3n con el modelo elegido.'] ] },
  'model-add': { t: 'A\u00f1adir un modelo', b: [
    'Escriba el nombre exacto que usa la API (est\u00e1 en la documentaci\u00f3n del proveedor, por ejemplo `gemini-2.5-flash`). El nombre visible y los precios son opcionales: sin precios, UMBRA busca los de la lista p\u00fablica.'] },

  // ------------------------------------------------------------------ settings: lists
  lists: { t: 'Listas de entidades', b: [
    'Deciden qu\u00e9 se enmascara (no se usan para revisar).',
    ['**Listas de serie**: unas 670 entidades (organismos, \u00f3rganos, pa\u00edses, lugares y cargos) en ingl\u00e9s, franc\u00e9s y espa\u00f1ol. Se pueden editar y restaurar.',
      '**Mi diccionario**: lo que usted a\u00f1ade (desde aqu\u00ed, con \u00abA mi diccionario\u00bb en una entidad o al enmascarar con [[Alt+E]]). Viaja en el archivo de sincronizaci\u00f3n.',
      'Cada entrada: categor\u00eda y sus formas (una por l\u00ednea: nombre completo, forma corta y siglas).',
      '**Exportar / Importar**: copia de seguridad o compartir el diccionario.'] ] },

  // ------------------------------------------------------------------ settings: sync
  'sync-file': { t: 'Archivo de sincronizaci\u00f3n', b: [
    'Lleva sus ajustes (proveedores y modelos, m\u00f3dulos, listas, diccionario, gasto\u2026) de un equipo a otro a trav\u00e9s de un archivo, por ejemplo en OneDrive.',
    ['**Crear archivo** la primera vez; en los dem\u00e1s equipos, **Elegir archivo** (el mismo).',
      'Con **Autoguardar**, UMBRA guarda unos segundos despu\u00e9s de cada cambio. **Guardar ahora** / **Traer del archivo** lo hacen a mano.',
      'Al traer, los datos se combinan con los de este equipo. Si no era la copia buena: **Deshacer lo tra\u00eddo**.',
      'Sin Chrome o Edge: **Descargar** aqu\u00ed y **Cargar** en el otro equipo.'],
    'Los documentos y proyectos no viajan; las claves de API, solo cifradas y si lo activa.'] },
  'sync-keys': { t: 'Claves de API en el archivo', b: [
    'Por defecto, las claves no viajan: se escriben una vez en cada equipo. Si activa la casilla, viajan cifradas con una contrase\u00f1a que en otro equipo se pide una sola vez. Nunca viajan en claro.'] },
  'sync-what': { t: 'Qu\u00e9 viaja y qu\u00e9 no', b: [
    'Al guardar o traer, los datos se combinan: en los ajustes gana el cambio m\u00e1s reciente, las listas se unen y los borrados se propagan. La tabla dice qu\u00e9 va en el archivo y qu\u00e9 se queda en este navegador.'] },
  'sync-device': { t: 'Este equipo', b: [
    'Un nombre para reconocer de d\u00f3nde viene cada copia (\u00ablo guard\u00f3 Oficina, ayer\u00bb). Sirve para no traer por error una copia vieja que OneDrive a\u00fan no ha actualizado. No viaja.'] },

  // ------------------------------------------------------------------ settings: usage, privacy
  usage: { t: 'Uso de IA y coste', b: [
    ['Lo que ha gastado cada llamada a la IA, por periodo y equipo.',
      'Las tarjetas dan los totales; debajo, el reparto por m\u00f3dulo, proyecto, modelo y d\u00eda.',
      '**Exportar a Excel**: el detalle, llamada a llamada.',
      'Lo enviado en **modo diferido** aparece como \u00ab(lotes \u221250 %)\u00bb.',
      'Una nota (\u270e) junto a un proyecto le ayuda a reconocerlo.'],
    'El coste se calcula con precios de lista: puede diferir algo de la factura del proveedor.'] },
  prices: { t: 'Precios', b: [
    'US$ por mill\u00f3n de tokens de cada modelo: entrada, en cach\u00e9 y salida. Vienen de la lista p\u00fablica de LiteLLM: UMBRA busca sola el precio de un modelo que no lo tenga al ir a Revisar (como mucho una vez al d\u00eda), y **Buscar precios** actualiza todos. Si un modelo no est\u00e1 en la lista, sale **Sin precio**: escriba el suyo, que manda sobre la lista.'] },
  privacy: { t: 'Privacidad', b: [
    ['Los documentos se procesan en este navegador; la web solo sirve el programa.',
      'A una IA solo llega texto ENMASCARADO: la salida rechaza el texto sin enmascarar, salvo hacia un proveedor marcado como local.',
      'Tres excepciones, elegidas por usted: **Nombres oficiales** (y Traducir nombres de Pretraducir) env\u00eda solo la lista de nombres de organismos, \u00f3rganos, cargos, pa\u00edses y lugares (nunca personas, cifras, fechas ni el texto); un proyecto o un documento **Sin enmascarar** env\u00eda su texto real; y en **Pretraducir** su Legacy y sus referencias van tal cual (el documento, enmascarado).',
      'Red de seguridad: antes de que salga un texto enmascarado, UMBRA busca en \u00e9l las palabras reales de lo que ha enmascarado en el documento; si alguna se ha escapado, la sustituye por su etiqueta y avisa.',
      '**Lo enviado a la IA** (men\u00fa M\u00e1s de Revisar y Corregir) ense\u00f1a el texto exacto de cada llamada.',
      'Enmascarar reduce el riesgo, pero no lo elimina: el contexto puede delatar de qu\u00e9 se habla.'] ] },
  'browser-data': { t: 'Datos de este navegador', b: [
    ['**Vaciar la cach\u00e9 de resultados**: la pr\u00f3xima revisi\u00f3n de los mismos p\u00e1rrafos se volver\u00e1 a pagar.',
      '**Borrar todos los proyectos**: los guardados en este navegador (no los archivos .umbra).',
      '**Borrar todos los datos de UMBRA**: proyectos, ajustes, reglas, claves y gasto. Si tiene archivo de sincronizaci\u00f3n, podr\u00e1 traerlos de nuevo.'] ] }
};

export const HELP_TOPICS = T;

// ------------------------------------------------------------------ rendering

function _rich(s) {
  const out = [];
  for (const part of String(s).split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/)) {
    if (!part) continue;
    if (part.startsWith('**')) out.push(el('b', part.slice(2, -2)));
    else if (part.startsWith('`')) out.push(el('code', part.slice(1, -1)));
    else if (part.startsWith('[[')) out.push(el('kbd', part.slice(2, -2)));
    else out.push(document.createTextNode(part));
  }
  return out;
}

let _open = null;   // { pop, anchor, off }

export function closeHelp() {
  if (!_open) return;
  document.removeEventListener('mousedown', _open.off, true);
  window.removeEventListener('keydown', _open.key, true);
  _open.pop.remove();
  _open = null;
}

/** Opens the explanation of `topic` next to `anchor` (an element), or centred when there is none. */
export function showHelp(topic, anchor) {
  const h = T[topic];
  if (!h) return null;
  if (_open && _open.anchor && _open.anchor === anchor) { closeHelp(); return null; }   // second click closes
  closeHelp();
  const body = el('div.hb');
  for (const item of h.b) {
    if (Array.isArray(item)) body.appendChild(el('ul', item.map(li => el('li', _rich(li)))));
    else body.appendChild(el('p', _rich(item)));
  }
  const pop = el('div.help-pop', { role: 'dialog', 'aria-label': h.t, 'data-topic': topic },
    el('div.hh', el('span', '? ', h.t), el('span.grow'), el('button.icon-btn', { title: 'Cerrar', onclick: closeHelp }, '\u00d7')),
    body,
    el('div.hf', el('button.btn.link', { onclick: () => { closeHelp(); showGuide(); } }, 'Gu\u00eda completa'),
      el('span.muted', el('kbd', 'F1'), ' ayuda de esta pantalla')));
  document.body.appendChild(pop);
  // Position: under the anchor (or above it when there is no room), inside the window.
  const pr = pop.getBoundingClientRect();
  let x, y;
  if (anchor && anchor.getBoundingClientRect) {
    const r = anchor.getBoundingClientRect();
    x = r.left - 12;
    y = r.bottom + 6;
    if (y + pr.height > window.innerHeight - 8 && r.top - pr.height - 6 > 8) y = r.top - pr.height - 6;
  } else {
    x = (window.innerWidth - pr.width) / 2;
    y = Math.max(8, (window.innerHeight - pr.height) / 3);
  }
  x = Math.max(8, Math.min(x, window.innerWidth - pr.width - 8));
  y = Math.max(8, Math.min(y, window.innerHeight - pr.height - 8));
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
  const off = (e) => { if (!pop.contains(e.target) && !(anchor && anchor.contains && anchor.contains(e.target))) closeHelp(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeHelp(); } };
  setTimeout(() => { if (_open && _open.pop === pop) document.addEventListener('mousedown', off, true); }, 0);
  window.addEventListener('keydown', key, true);   // before the dialogs' own Escape (on document)
  _open = { pop, anchor: anchor || null, off, key };
  return pop;
}

/** The "?" button. Clicking it never triggers what is under it (drop zones, cards, menus). */
export function helpBtn(topic, opts) {
  const o = opts || {};
  const title = 'C\u00f3mo se usa' + (T[topic] ? ': ' + T[topic].t.toLowerCase() : '');
  const b = el('button.help-btn' + (o.light ? '.light' : ''), { type: 'button', title, 'aria-label': title, 'data-help': topic,
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); showHelp(topic, e.currentTarget); } }, '?');
  return b;
}

/** A menu item that explains the options of that menu (for openMenu lists). */
export function helpItem(topic, anchor) {
  return { label: '? Qu\u00e9 hace cada opci\u00f3n', cls: 'help', onClick: () => showHelp(topic, anchor) };
}
