package dev.hiconic.explate.processing;

/** Small, input-independent templates for the common built-in language elements. */
final class CoreFunctionExamples {

    private CoreFunctionExamples() {
    }

    static String example(String kind, String name) {
        if (kind.equals("instruction")) {
            return switch (name) {
                case "if" -> """
                        %(if (gt 8 5))
                          <p>The threshold was reached.</p>
                        %(else)
                          <p>Below the threshold.</p>
                        %(end)""";
                case "for-each" -> """
                        %(var names list<string> value: ["Ada" "Grace"])
                        <ul>
                        %(for-each names name)
                          <li>${name}</li>
                        %(end)
                        </ul>""";
                case "for-each-entry" -> """
                        %(var prices map<string,integer> value: map<string,integer>{"book": 12 "pen": 3})
                        <dl>
                        %(for-each-entry prices key: product value: price)
                          <dt>${product}</dt><dd>${price}</dd>
                        %(end)
                        </dl>""";
                case "repeat" -> """
                        <ol>
                        %(repeat 3 index)
                          <li>Item ${index}</li>
                        %(end)
                        </ol>""";
                case "while" -> """
                        %(var counter integer value: 0)
                        %(while (lt counter 3))
                          <p>Step ${counter}</p>
                          %(set counter (add counter 1))
                        %(end)""";
                case "var" -> """
                        %(var message string value: "Hello")
                        <p>${message}, world!</p>""";
                case "set" -> """
                        %(var message string value: "Draft")
                        %(set message "Ready")
                        <p>${message}</p>""";
                case "append" -> """
                        %(var names list<string> value: ["Ada"])
                        %(append names "Grace")
                        %(for-each names name)
                          <p>${name}</p>
                        %(end)""";
                case "add" -> """
                        %(var tags set<string> value: set<string>["new"])
                        %(add tags "reviewed")
                        %(for-each tags tag)
                          <span>${tag}</span>
                        %(end)""";
                case "remove" -> """
                        %(var names list<string> value: ["Ada" "Grace"])
                        %(remove names "Ada")
                        %(for-each names name)
                          <p>${name}</p>
                        %(end)""";
                default -> null;
            };
        }
        return switch (name) {
            case "add" -> """
                    <p>Subtotal: ${(add 12 3)}</p>
                    <p>Doubled: ${(multiply (add 12 3) 2)}</p>""";
            case "concat" -> """
                    <p>${(concat "Hello" " " "world")}</p>
                    <p>${(concat "Order " "42")}</p>""";
            case "eq" -> """
                    %(if (eq "ready" "ready"))
                      <p>The values match.</p>
                    %(end)""";
            case "gt" -> """
                    %(if (gt 8 5))
                      <p>8 is greater than 5.</p>
                    %(end)""";
            case "size" -> """
                    %(var names list<string> value: ["Ada" "Grace"])
                    <p>Number of names: ${(size names)}</p>""";
            case "contains" -> """
                    %(var names list<string> value: ["Ada" "Grace"])
                    %(if (contains names "Ada"))
                      <p>Ada is included.</p>
                    %(end)""";
            default -> null;
        };
    }
}
