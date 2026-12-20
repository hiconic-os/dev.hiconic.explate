# Explate

Explate is a guide to PlateScript, the template language implemented in Java and TypeScript. A use case contributes a typed input,
available instructions and value descriptors, and an HTML example. The first
demo combines a short guide with a live view of the models and template experts
actually registered by the application. Registrable Markdown documentation is
planned for the next iteration.

The use case tab is the working surface: it keeps the input path while opening
type and function reference tabs, and it evaluates an editable HTML template
against a sample input. Source, generated HTML, and rendered HTML remain
separate views. HTML rendering must use a sandboxed iframe.

Artifacts are separated into a modeled API, an RX module API for the registry
contract, a service module, a webapp and its web module, and an independent demo
model/contribution. A contributor registers a use case through the RX contract;
modeled configuration can later feed the same registry without changing the
catalog API.

The API and offline ZIP load models first, then one case envelope containing
the example graph, functions, and resource index. Index entries refer to the
same `Resource` instances as the example graph. Browser expression evaluation
uses explicit continuation frames; `dataUrl()` waits for resource bytes from
Web-RPC or the ZIP and resumes the expression without rerunning prior effects.
The ZIP is format version 2 and keeps human-readable JSON plus resources under
`cases/<id>/resources/<key>`.

For a public, serverless edition, the webapp can package a curated set of
exported demo cases as static HTTP resources. See
[`explate-webapp/STATIC_SITE.md`](explate-webapp/STATIC_SITE.md).

## Local demo

Build the artifacts with `hc install` in dependency order, ending with
`explate-demo-app`. Then run `explate-demo-app/dist/application/bin/run` and
open `http://localhost:8080/explate/`. The demo offers several views of an
order model, including the modern language, visual editing, a customer letter,
and a line item. It has nested properties, line items, a custom greeting
function, and editable HTML evaluation. It uses no external services or database.
# Memberfunktionen in Explate

In der modernen Ausdruckssyntax zeigt das Typdetail neben Properties auch die
Memberfunktionen, die für den reflektierten Typ registriert sind. Ein Klick öffnet
die Signatur mit Empfänger, Argumenten und Ergebnistyp. Die Quelle ist dieselbe
`MemberFunctionDefinition`-Registratur, die Parser und Auswertung verwenden;
Entity-Typen können dort eigene Funktionen anmelden. Der globale Funktionskatalog
enthält diese typgebundenen Funktionen nicht.

Die Demo `Modern language` registriert `Order.summary()` als Beispiel für einen
Entity-Member. String, Zahlen, Listen, Sets und Maps erhalten die Standard-Member
aus `StandardMemberFunctions`.
