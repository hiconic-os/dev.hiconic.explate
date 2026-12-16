import type { ExplateFunction } from "@dev.hiconic/explate_explate-api-model";
import type { Language } from "./i18n";

// Core library text is identified by its stable function ID. Descriptions supplied by
// application models remain owned by those models and are never translated by guesswork.
const descriptions: Partial<Record<Language, Record<string, string>>> = {
  en: {},
  de: {
    "declaration:const": "Definiert eine unveränderliche lokale Bindung.",
    "declaration:let": "Definiert eine veränderliche lokale Bindung.",
    "function:map": "Wertet den Ausdruck für jedes Element aus und liefert die Ergebnisse als Liste.",
    "function:htmlEsc": "Maskiert Text für HTML-Inhalte.",
    "function:xmlEsc": "Maskiert Text für XML-Inhalte.",
    "function:jsonEsc": "Maskiert den Inhalt eines JSON-Strings. Die Anführungszeichen ergänzt das Template.",
    "function:cssEsc": "Maskiert CSS-Sonderzeichen im Text.",
    "function:javaStrEsc": "Maskiert den Inhalt eines Java-String-Literals ohne Anführungszeichen.",
    "function:jsStrEsc": "Maskiert den Inhalt eines JavaScript-String-Literals ohne Anführungszeichen; auch <, > und & werden maskiert.",
    "function:urlEsc": "Kodiert einen URL-Bestandteil, etwa ein Pfadsegment oder einen Query-Wert, nicht die gesamte URL.",
    "function:noEsc": "Gibt Text unverändert aus, sofern die Template-Richtlinie Rohausgabe erlaubt.",
    "member:string.length": "Anzahl der Zeichen im String.",
    "member:string.contains": "Prüft, ob der String den angegebenen Text enthält.",
    "member:number.abs": "Absolutwert einer Zahl.",
    "member:list.size": "Anzahl der Elemente.",
    "member:list.get": "Element an einem nullbasierten Index; auch list[index].",
    "member:list.contains": "Prüft, ob die Liste den Wert enthält.",
    "member:list.add": "Hängt einen Wert an die Liste an.",
    "member:list.insert": "Fügt einen Wert an einem Index ein.",
    "member:list.remove": "Entfernt den ersten passenden Wert aus der Liste.",
    "member:list.set": "Ersetzt ein Element; auch list[index] = value.",
    "member:list.removeAt": "Entfernt ein Element anhand seines Index.",
    "member:set.size": "Anzahl unterschiedlicher Werte.",
    "member:set.contains": "Prüft, ob die Menge einen Wert enthält.",
    "member:set.add": "Fügt einen Wert zur Menge hinzu.",
    "member:set.remove": "Entfernt einen Wert aus der Menge.",
    "member:map.size": "Anzahl der Einträge.",
    "member:map.get": "Wert zu einem Schlüssel; auch map[key].",
    "member:map.containsKey": "Prüft, ob die Map einen Schlüssel enthält.",
    "member:map.containsValue": "Prüft, ob die Map einen Wert enthält.",
    "member:map.put": "Setzt einen Wert für einen Schlüssel; auch map[key] = value.",
    "member:map.remove": "Entfernt einen Eintrag anhand seines Schlüssels.",
  },
  pt: {
    "declaration:const": "Define uma ligação local imutável.",
    "declaration:let": "Define uma ligação local mutável.",
    "function:map": "Avalia a expressão para cada elemento e devolve uma lista de resultados.",
    "function:htmlEsc": "Escapa texto para conteúdo HTML.",
    "function:xmlEsc": "Escapa texto para conteúdo XML.",
    "function:jsonEsc": "Escapa o conteúdo de uma string JSON; as aspas pertencem ao template.",
    "function:cssEsc": "Escapa caracteres especiais de CSS no texto.",
    "function:javaStrEsc": "Escapa o conteúdo de uma string Java sem acrescentar aspas.",
    "function:jsStrEsc": "Escapa o conteúdo de uma string JavaScript sem aspas, incluindo <, > e &.",
    "function:urlEsc": "Codifica um componente de URL, não o URL completo.",
    "function:noEsc": "Emite o texto sem alterações quando a política do template o permite.",
  },
  ru: {
    "declaration:const": "Объявляет неизменяемую локальную переменную.",
    "declaration:let": "Объявляет изменяемую локальную переменную.",
    "function:map": "Вычисляет выражение для каждого элемента и возвращает список результатов.",
    "function:htmlEsc": "Экранирует текст для HTML.",
    "function:xmlEsc": "Экранирует текст для XML.",
    "function:jsonEsc": "Экранирует содержимое строки JSON; кавычки добавляет шаблон.",
    "function:cssEsc": "Экранирует специальные символы CSS в тексте.",
    "function:javaStrEsc": "Экранирует содержимое строки Java без кавычек.",
    "function:jsStrEsc": "Экранирует содержимое строки JavaScript без кавычек, включая <, > и &.",
    "function:urlEsc": "Кодирует компонент URL, а не адрес целиком.",
    "function:noEsc": "Выводит текст без изменений, если это разрешено политикой шаблона.",
  },
  it: {
    "declaration:const": "Definisce un'associazione locale immutabile.",
    "declaration:let": "Definisce un'associazione locale modificabile.",
    "function:map": "Valuta l'espressione per ogni elemento e restituisce una lista dei risultati.",
    "function:htmlEsc": "Esegue l'escape del testo per HTML.",
    "function:xmlEsc": "Esegue l'escape del testo per XML.",
    "function:jsonEsc": "Esegue l'escape del contenuto di una stringa JSON; le virgolette sono nel template.",
    "function:cssEsc": "Esegue l'escape dei caratteri speciali CSS nel testo.",
    "function:javaStrEsc": "Esegue l'escape del contenuto di una stringa Java senza virgolette.",
    "function:jsStrEsc": "Esegue l'escape del contenuto di una stringa JavaScript senza virgolette, inclusi <, > e &.",
    "function:urlEsc": "Codifica un componente URL, non l'intero URL.",
    "function:noEsc": "Emette il testo invariato se la politica del template lo consente.",
  },
  fr: {
    "declaration:const": "Définit une liaison locale immuable.",
    "declaration:let": "Définit une liaison locale modifiable.",
    "function:map": "Évalue l'expression pour chaque élément et renvoie la liste des résultats.",
    "function:htmlEsc": "Échappe le texte destiné au HTML.",
    "function:xmlEsc": "Échappe le texte destiné au XML.",
    "function:jsonEsc": "Échappe le contenu d'une chaîne JSON ; le modèle fournit les guillemets.",
    "function:cssEsc": "Échappe les caractères spéciaux CSS dans le texte.",
    "function:javaStrEsc": "Échappe le contenu d'une chaîne Java sans ajouter de guillemets.",
    "function:jsStrEsc": "Échappe le contenu d'une chaîne JavaScript sans guillemets, y compris <, > et &.",
    "function:urlEsc": "Encode un composant d'URL, et non l'URL entière.",
    "function:noEsc": "Émet le texte tel quel si la politique du modèle l'autorise.",
  },
  sk: {
    "declaration:const": "Definuje nemennú lokálnu väzbu.",
    "declaration:let": "Definuje meniteľnú lokálnu väzbu.",
    "function:map": "Vyhodnotí výraz pre každý prvok a vráti zoznam výsledkov.",
    "function:htmlEsc": "Escapuje text pre obsah HTML.",
    "function:xmlEsc": "Escapuje text pre obsah XML.",
    "function:jsonEsc": "Escapuje obsah reťazca JSON; úvodzovky doplní šablóna.",
    "function:cssEsc": "Escapuje špeciálne znaky CSS v texte.",
    "function:javaStrEsc": "Escapuje obsah reťazca Java bez úvodzoviek.",
    "function:jsStrEsc": "Escapuje obsah reťazca JavaScript bez úvodzoviek vrátane <, > a &.",
    "function:urlEsc": "Kóduje komponent URL, nie celú adresu.",
    "function:noEsc": "Vypíše text bez zmeny, ak to povoľuje politika šablóny.",
  },
  es: {
    "declaration:const": "Define un vínculo local inmutable.",
    "declaration:let": "Define un vínculo local modificable.",
    "function:map": "Evalúa la expresión para cada elemento y devuelve una lista de resultados.",
    "function:htmlEsc": "Escapa texto para contenido HTML.",
    "function:xmlEsc": "Escapa texto para contenido XML.",
    "function:jsonEsc": "Escapa el contenido de una cadena JSON; la plantilla aporta las comillas.",
    "function:cssEsc": "Escapa caracteres especiales de CSS en el texto.",
    "function:javaStrEsc": "Escapa el contenido de una cadena Java sin añadir comillas.",
    "function:jsStrEsc": "Escapa el contenido de una cadena JavaScript sin comillas, incluidos <, > y &.",
    "function:urlEsc": "Codifica un componente de URL, no la URL completa.",
    "function:noEsc": "Emite el texto sin cambios si la política de la plantilla lo permite.",
  },
};

const sourceDescriptions: Record<string, string> = {
  "declaration:const": "Defines an immutable local binding.",
  "declaration:let": "Defines a mutable local binding.",
  "function:map": "Transforms each element of an iterable with the body expression and returns a list of the results.",
  "function:htmlEsc": "Escapes text for HTML content.",
  "function:xmlEsc": "Escapes text for XML content.",
  "function:jsonEsc": "Escapes text for a JSON string value; quote characters must be supplied by the template.",
  "function:cssEsc": "Escapes CSS-special characters in text.",
  "function:javaStrEsc": "Escapes the content of a Java string literal without adding quote characters.",
  "function:jsStrEsc": "Escapes the content of a JavaScript string literal without adding quote characters. Also escapes <, >, and & for inline scripts.",
  "function:urlEsc": "Percent-encodes one URL component, such as a path segment or query value, not a complete URL.",
  "function:noEsc": "Emits the text unchanged when the template policy permits raw output.",
  "member:string.length": "Number of characters in the string.",
  "member:string.contains": "Whether the string contains the given text.",
  "member:number.abs": "Absolute value of a number.",
  "member:list.size": "Number of elements.",
  "member:list.get": "Element at a zero-based index; also list[index].",
  "member:list.contains": "Whether the list contains a value.",
  "member:list.add": "Append a value to the list.",
  "member:list.insert": "Insert a value before a zero-based index.",
  "member:list.remove": "Remove the first matching value from the list.",
  "member:list.set": "Replace an element; also list[index] = value.",
  "member:list.removeAt": "Remove an element by index.",
  "member:set.size": "Number of distinct values.",
  "member:set.contains": "Whether the set contains a value.",
  "member:set.add": "Add a value to the set.",
  "member:set.remove": "Remove a value from the set.",
  "member:map.size": "Number of entries.",
  "member:map.get": "Value for a key; also map[key].",
  "member:map.containsKey": "Whether the map contains a key.",
  "member:map.containsValue": "Whether the map contains a value.",
  "member:map.put": "Put a value for a key; also map[key] = value.",
  "member:map.remove": "Remove an entry by key.",
};

const demoGuides: Partial<Record<Language, Record<string, string>>> = {
  de: {
    "dev.hiconic.explate.demo.model.Greeting": "Das Demo-Modul stellt diesen Experten bereit. Er wandelt den übergebenen Text in eine Begrüßung um und verändert die Eingabe nicht.",
    "dev.hiconic.template.model.core.instr.ForEach": "Die Collection wird einmal ausgewertet. Ihre Elemente sind innerhalb des Blocks an die benannte Variable gebunden; nach %(end) ist sie nicht mehr verfügbar.",
    "dev.hiconic.template.model.core.vd.Add": "Arithmetische Addition liefert einen Wert und verändert keine Collection.",
    "dev.hiconic.template.model.core.instr.Add": "Diese Anweisung fügt einen Wert in die Ziel-Collection ein und erzeugt selbst keinen Text.",
  },
  pt: {
    "dev.hiconic.explate.demo.model.Greeting": "O módulo de demonstração fornece este avaliador. Converte o texto dado numa saudação sem alterar a entrada.",
    "dev.hiconic.template.model.core.instr.ForEach": "A coleção é avaliada uma vez. Os elementos ficam ligados à variável no bloco; depois de %(end), ela deixa de existir.",
    "dev.hiconic.template.model.core.vd.Add": "A adição aritmética devolve um valor e não altera uma coleção.",
    "dev.hiconic.template.model.core.instr.Add": "Esta instrução insere um valor na coleção de destino e não produz texto diretamente.",
  },
  ru: {
    "dev.hiconic.explate.demo.model.Greeting": "Этот обработчик предоставлен демонстрационным модулем. Он превращает текст в приветствие, не изменяя входные данные.",
    "dev.hiconic.template.model.core.instr.ForEach": "Коллекция вычисляется один раз. Элементы привязаны к переменной внутри блока; после %(end) она недоступна.",
    "dev.hiconic.template.model.core.vd.Add": "Арифметическое сложение возвращает значение и не изменяет коллекцию.",
    "dev.hiconic.template.model.core.instr.Add": "Эта инструкция вставляет значение в коллекцию и сама не выводит текст.",
  },
  it: {
    "dev.hiconic.explate.demo.model.Greeting": "Il modulo demo fornisce questo valutatore. Converte il testo in un saluto senza modificare l'input.",
    "dev.hiconic.template.model.core.instr.ForEach": "La raccolta viene valutata una volta. Gli elementi sono associati alla variabile nel blocco; dopo %(end) non è più disponibile.",
    "dev.hiconic.template.model.core.vd.Add": "L'addizione aritmetica restituisce un valore e non modifica una raccolta.",
    "dev.hiconic.template.model.core.instr.Add": "Questa istruzione inserisce un valore nella raccolta e non produce testo direttamente.",
  },
  fr: {
    "dev.hiconic.explate.demo.model.Greeting": "Le module de démonstration fournit cet évaluateur. Il transforme le texte en salutation sans modifier l'entrée.",
    "dev.hiconic.template.model.core.instr.ForEach": "La collection est évaluée une fois. Ses éléments sont liés à la variable dans le bloc ; après %(end), elle n'est plus disponible.",
    "dev.hiconic.template.model.core.vd.Add": "L'addition arithmétique renvoie une valeur sans modifier de collection.",
    "dev.hiconic.template.model.core.instr.Add": "Cette instruction insère une valeur dans la collection cible sans produire de texte directement.",
  },
  sk: {
    "dev.hiconic.explate.demo.model.Greeting": "Demo modul poskytuje tento vyhodnocovač. Z textu vytvorí pozdrav bez zmeny vstupu.",
    "dev.hiconic.template.model.core.instr.ForEach": "Kolekcia sa vyhodnotí raz. Prvky sú v bloku viazané na premennú; po %(end) už nie je dostupná.",
    "dev.hiconic.template.model.core.vd.Add": "Aritmetické sčítanie vráti hodnotu a nemení kolekciu.",
    "dev.hiconic.template.model.core.instr.Add": "Táto inštrukcia vloží hodnotu do kolekcie a sama nevytvára text.",
  },
  es: {
    "dev.hiconic.explate.demo.model.Greeting": "El módulo de demostración proporciona este evaluador. Convierte el texto en un saludo sin modificar la entrada.",
    "dev.hiconic.template.model.core.instr.ForEach": "La colección se evalúa una vez. Los elementos quedan vinculados a la variable dentro del bloque; después de %(end), ya no está disponible.",
    "dev.hiconic.template.model.core.vd.Add": "La suma aritmética devuelve un valor y no modifica una colección.",
    "dev.hiconic.template.model.core.instr.Add": "Esta instrucción inserta un valor en la colección de destino y no produce texto directamente.",
  },
};

const demoSourceGuides: Record<string, string> = {
  "dev.hiconic.explate.demo.model.Greeting": "The demo module supplies this evaluator. It converts the given text into a greeting; it does not change the input.",
  "dev.hiconic.template.model.core.instr.ForEach": "The iterable is evaluated once. Its elements are bound to the named variable inside the block. The variable is not available after end.",
  "dev.hiconic.template.model.core.vd.Add": "Arithmetic addition returns a value. It does not mutate a collection.",
  "dev.hiconic.template.model.core.instr.Add": "Collection mutation inserts a value into the target collection. This instruction does not render text directly.",
};

export function localizedFunctionDescription(item: ExplateFunction, language: Language): string | undefined {
  if (item.kind !== "member" && !item.typeSignature?.startsWith("dev.hiconic.template.model.core."))
    return item.description ?? undefined;
  const key = item.kind === "member" ? `member:${item.typeSignature}` : `${item.kind}:${item.name}`;
  return item.description === sourceDescriptions[key]
    ? descriptions[language]?.[key] ?? item.description
    : item.description ?? undefined;
}

export function localizedFunctionGuide(item: ExplateFunction, language: Language): string | undefined {
  return item.guide === demoSourceGuides[item.typeSignature]
    ? demoGuides[language]?.[item.typeSignature] ?? item.guide
    : item.guide ?? undefined;
}
