package dev.hiconic.explate.processing;

/** Small, input-independent templates for the common built-in language elements. */
final class CoreFunctionExamples {

    private CoreFunctionExamples() {
    }

    static String escapeDescription(String name) {
        return switch (name) {
            case "htmlEsc" -> "Escapes text for HTML content.";
            case "xmlEsc" -> "Escapes text for XML content.";
            case "jsonEsc" -> "Escapes text for a JSON string value; quote characters must be supplied by the template.";
            case "cssEsc" -> "Escapes CSS-special characters in text.";
            case "javaStrEsc" -> "Escapes the content of a Java string literal without adding quote characters.";
            case "jsStrEsc" -> "Escapes the content of a JavaScript string literal without adding quote characters. Also escapes <, >, and & for inline scripts.";
            case "urlEsc" -> "Percent-encodes one URL component, such as a path segment or query value, not a complete URL.";
            case "noEsc" -> "Emits the text unchanged when the template policy permits raw output.";
            default -> null;
        };
    }

    static String modernExample(String kind, String name) {
        if (kind.equals("declaration")) return switch (name) {
            case "let" -> "<p>${let greeting = \"Hello\"; greeting = greeting + \" Ada\"; greeting}</p>";
            case "const" -> "<p>${const greeting = \"Hello Ada\"; greeting}</p>";
            default -> null;
        };
        if (kind.equals("instruction")) return switch (name) {
            case "if" -> "%(if(true))\n  <p>Visible content</p>\n%(else)\n  <p>Alternative content</p>\n%(end)";
            case "foreach", "forEach" -> "<ul>\n  <li>%(foreach (const name of list<string>[\"Ada\", \"Grace\"]))</li>\n  <li>${name}</li>\n  <li>%(end)</li>\n</ul>";
            case "forEachEntry" -> "%(const items: map<string,integer> = {\"Ada\": 1})\n%(foreach(const name, const count of items))\n  <p>${name}: ${count}</p>\n%(end)";
            case "repeat" -> "%(repeat(3, index))\n  <p>Item ${index}</p>\n%(end)";
            case "while" -> "%(let counter = 0)\n%(while(counter < 3))\n  <p>Step ${counter}</p>\n  %{ counter = counter + 1; }\n%(end)";
            case "switch" -> "%(switch(2))\n%(case(1))one\n%(case(2))two\n%(default)other\n%(end)";
            case "break" -> "%(repeat(3, index))\n  %(if(index == 1))%(break())%(end)\n  <p>${index}</p>\n%(end)";
            case "continue" -> "%(repeat(3, index))\n  %(if(index == 1))%(continue())%(end)\n  <p>${index}</p>\n%(end)";
            case "let" -> "%(let message = \"Hello\")\n<p>${message}</p>\n%{ message = \"Hi\"; }\n<p>${message}</p>";
            case "const" -> "%(const message = \"Hello\")\n<p>${message}</p>";
            case "declareInstruction" -> "%(declareInstruction(greet, {name string}))\n  <b>${name}</b>\n%(end)\n%(greet(\"Ada\"))";
            case "renderTemplate" -> "%(renderTemplate(\"registered-template\", input))";
            default -> null;
        };
        String expression = switch (name) {
            case "add" -> "12 + 3";
            case "subtract" -> "12 - 3";
            case "multiply" -> "12 * 3";
            case "divide" -> "12 / 3";
            case "and" -> "true && false ? \"yes\" : \"no\"";
            case "or" -> "true || false ? \"yes\" : \"no\"";
            case "not" -> "!false ? \"yes\" : \"no\"";
            case "eq" -> "3 == 3 ? \"yes\" : \"no\"";
            case "ne" -> "3 != 4 ? \"yes\" : \"no\"";
            case "gt" -> "8 > 5 ? \"yes\" : \"no\"";
            case "ge" -> "8 >= 8 ? \"yes\" : \"no\"";
            case "lt" -> "3 < 5 ? \"yes\" : \"no\"";
            case "le" -> "3 <= 3 ? \"yes\" : \"no\"";
            case "concat" -> "\"Hello, \" + \"world\"";
            case "like" -> "like(candidate: \"Ada\", pattern: \"A.*\") ? \"yes\" : \"no\"";
            case "size" -> "size(list<string>[\"Ada\", \"Grace\"])";
            case "contains" -> "contains(list<string>[\"Ada\", \"Grace\"], \"Ada\") ? \"yes\" : \"no\"";
            case "htmlEsc" -> "htmlEsc(\"<b>hello</b>\")";
            case "xmlEsc" -> "xmlEsc(\"<tag>\")";
            case "javaStrEsc" -> "javaStrEsc(\"hello\\nworld\")";
            case "jsStrEsc" -> "jsStrEsc(\"hello\\nworld\")";
            case "jsonEsc" -> "jsonEsc(\"hello\\nworld\")";
            case "cssEsc" -> "cssEsc(\"hello world\")";
            case "urlEsc" -> "urlEsc(\"hello world\")";
            case "noEsc" -> "noEsc(\"<b>hello</b>\")";
            case "formatNumber" -> "formatNumber(1234.5, \"#,##0.00\")";
            case "formatDate" -> "formatDate(\"2026-07-10\"d, \"yyyy-MM-dd\")";
            case "cast" -> "cast(\"Ada\", string)";
            case "typeOf" -> "typeOf(\"Ada\") == typeOf(\"Grace\") ? \"same type\" : \"different\"";
            case "declaredTypeOf" -> "declaredTypeOf(\"Ada\") == typeOf(\"Grace\") ? \"same type\" : \"different\"";
            case "is" -> "is(\"Ada\", string) ? \"string\" : \"other\"";
            case "assignableTo" -> "assignableTo(typeOf(\"Ada\"), typeOf(\"Grace\")) ? \"yes\" : \"no\"";
            default -> null;
        };
        if (expression != null) return "<p>${" + expression + "}</p>";
        return switch (name) {
            case "block", "let" -> "<p>${const amount = 2; amount + 3;}</p>";
            case "emit" -> "<p>%{ emit(\"Hello, world\"); }</p>";
            case "if" -> "<p>${8 > 5 ? \"above\" : \"below\"}</p>";
            case "foreach", "forEach" -> "<p>%{ foreach (const word of list<string>[\"Ada\", \"Grace\"]) { emit(word + \" \"); } }</p>";
            case "forEachEntry" -> "<p>%{ foreach (const name, const price of map<string,integer>{\"Notebook\": 9}) { emit(name); emit(price); } }</p>";
            case "map" -> "<p>${map(list<integer>[1, 2], item, item + 1).size()}</p>";
            case "while" -> "<p>%{ let n = 0; while (n < 3) { emit(n); n = n + 1; } }</p>";
            case "repeat" -> "<p>%{ repeat(3) { emit(\"x\"); } }</p>";
            case "switch" -> "<p>%{ switch (2) { case 1: emit(\"one\"); case 2: emit(\"two\"); default: emit(\"other\"); } }</p>";
            case "break" -> "<p>%{ repeat(3) { emit(\"x\"); break(); } }</p>";
            case "continue" -> "<p>%{ foreach (const n of list<integer>[1, 2]) { if (n == 1) { continue(); } emit(n); } }</p>";
            case "set" -> "<p>${let n = 1; n = 2; n;}</p>";
            case "append" -> "<p>${let items = list<string>[\"Ada\"]; append(items, \"Grace\"); size(items);}</p>";
            case "insert" -> "<p>${let items = list<string>[\"Ada\"]; insert(items, 0, \"Grace\"); size(items);}</p>";
            case "addToSet" -> "<p>${let items = set<string>[\"Ada\"]; addToSet(items, \"Grace\"); size(items);}</p>";
            case "put" -> "<p>${let items: map<string,integer> = {\"Ada\": 1}; put(items, \"Grace\", 2); size(items);}</p>";
            case "remove" -> "<p>${let items = list<string>[\"Ada\", \"Grace\"]; remove(items, \"Ada\"); size(items);}</p>";
            case "removeAt" -> "<p>${let items = list<string>[\"Ada\", \"Grace\"]; removeAt(items, 0); size(items);}</p>";
            default -> null;
        };
    }

}
