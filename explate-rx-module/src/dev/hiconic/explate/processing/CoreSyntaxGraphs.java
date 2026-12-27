package dev.hiconic.explate.processing;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import dev.hiconic.explate.model.ExplateSyntaxNode;
import dev.hiconic.template.api.OperatorForm;
import dev.hiconic.template.api.StandardOperatorForms;

/** Declarative graph catalog. Rendering and graph selection do not inspect form names. */
final class CoreSyntaxGraphs {
    private static final Map<String, ExplateSyntaxNode> MODERN = modernForms();

    private CoreSyntaxGraphs() {}

    static ExplateSyntaxNode configured(String kind, String name) {
        return MODERN.get(kind + ":" + name);
    }

    static ExplateSyntaxNode operatorGraph(OperatorForm operator) {
        return switch (operator.arity()) {
            case UNARY -> seq(term(operator.symbol()), slot(operator.operands().get(0)));
            case BINARY -> seq(slot(operator.operands().get(0)), term(operator.symbol()),
                    slot(operator.operands().get(1)));
            case TERNARY -> seq(slot(operator.operands().get(0)), term("?"),
                    slot(operator.operands().get(1)), term(":"), slot(operator.operands().get(2)));
        };
    }

    static String operatorSymbol(String kind, String name) {
        // The neutral if statement and the value-bearing ternary expression have separate catalog entries.
        if ("function".equals(kind) && "if".equals(name)) return null;
        OperatorForm form = kind.equals("function") ? StandardOperatorForms.byFunction(name) : null;
        return form == null ? null : form.symbol();
    }

    static ExplateSyntaxNode regularCall(String kind, String name, boolean hasArguments, boolean block) {
        List<ExplateSyntaxNode> parts = new ArrayList<>();
        if (kind.equals("instruction")) parts.add(term("%("));
        parts.add(term(kind.equals("function") ? camel(name) : name));
        parts.add(term("("));
        if (hasArguments) parts.add(slot("arguments", "arguments"));
        parts.add(term(")"));
        if (kind.equals("instruction")) parts.add(term(")"));
        ExplateSyntaxNode call = seq(parts);
        return block ? seq(call, slot("template content"), term("%(end)")) : call;
    }

    static ExplateSyntaxNode arguments(List<String> positional, List<String> allArguments) {
        if (positional.isEmpty() && allArguments.isEmpty()) return null;
        // This graph explains the binder's two phases. Concrete names and types belong to the argument table.
        // Named arguments may also fill positional properties that were not supplied positionally.
        ExplateSyntaxNode positionalGroup = positional.isEmpty() ? null : slot("positional arguments (0…n)");
        ExplateSyntaxNode namedGroup = slot("named arguments (0…n)");
        return positionalGroup == null ? optional(namedGroup) : seq(optional(positionalGroup), optional(namedGroup));
    }

    private static Map<String, ExplateSyntaxNode> modernForms() {
        Map<String, ExplateSyntaxNode> forms = new LinkedHashMap<>();
        ExplateSyntaxNode declaration = seq(term("%("), slot("keyword"), slot("name"),
                optional(seq(term(":"), slot("type"))), term("="), slot("expression"), term(")"));
        forms.put("instruction:let", replace(declaration, "keyword", "let"));
        forms.put("instruction:const", replace(declaration, "keyword", "const"));
        ExplateSyntaxNode languageDeclaration = seq(slot("keyword"), slot("name"),
                optional(seq(term(":"), slot("type"))), term("="), slot("expression"));
        forms.put("declaration:let", replace(languageDeclaration, "keyword", "let"));
        forms.put("declaration:const", replace(languageDeclaration, "keyword", "const"));
        forms.put("instruction:if", seq(directive("if", slot("condition")), slot("then content"),
                optional(seq(term("%(else)"), slot("else content"))), term("%(end)")));
        forms.put("instruction:forEach", block(directive("foreach", term("const"), slot("item"), term("of"), slot("collection"))));
        forms.put("instruction:forEachEntry", block(directive("foreach", term("const"), slot("key"), term(","),
                term("const"), slot("value"), term("of"), slot("map"))));
        forms.put("instruction:while", block(directive("while", slot("condition"))));
        forms.put("instruction:repeat", block(directive("repeat", slot("count"),
                optional(seq(term(","), slot("indexVariable"))))));
        forms.put("instruction:switch", seq(directive("switch", slot("value")),
                repeat(seq(term("%(case("), slot("value"), term("))"), slot("case content"))),
                optional(seq(term("%(default)"), slot("default content"))), term("%(end)")));
        forms.put("instruction:declareInstruction", block(directive("declareInstruction", slot("name"),
                optional(repeat(seq(term(","), term("{"), slot("parameter"), slot("type"), term("}")))))));
        forms.put("instruction:break", seq(term("%(break)")));
        forms.put("instruction:continue", seq(term("%(continue)")));

        for (OperatorForm operator : StandardOperatorForms.all()) {
            forms.putIfAbsent("function:" + operator.function(), operatorGraph(operator));
        }
        forms.put("function:if", seq(term("if"), term("("), slot("condition"), term(")"),
                term("{"), slot("then body"), term("}"),
                optional(seq(term("else"), term("{"), slot("else body"), term("}")))));
        forms.put("function:block", seq(term("{"), optional(repeat(seq(slot("statement"), term(";")))),
                slot("result expression"), term("}")));
        forms.put("function:let", seq(term("let"), slot("name"), optional(seq(term(":"), slot("type"))),
                term("="), slot("value")));
        forms.put("function:forEach", seq(term("foreach"), term("("), choice(empty(), term("let"), term("const")),
                slot("item"), term("of"), slot("collection"), term(")"), term("{"), slot("body"), term("}")));
        forms.put("function:forEachEntry", seq(term("foreach"), term("("), term("const"), slot("key"), term(","),
                term("const"), slot("value"), term("of"), slot("map"), term(")"), term("{"), slot("body"), term("}")));
        forms.put("function:while", seq(term("while"), term("("), slot("condition"), term(")"),
                term("{"), slot("body"), term("}")));
        forms.put("function:repeat", seq(term("repeat"), term("("), slot("count"), term(")"),
                term("{"), slot("body"), term("}")));
        forms.put("function:switch", seq(term("switch"), term("("), slot("value"), term(")"), term("{"),
                repeat(seq(term("case"), slot("match"), term(":"), slot("body"))),
                optional(seq(term("default:"), slot("body"))), term("}")));
        return Map.copyOf(forms);
    }

    private static String camel(String name) {
        StringBuilder result = new StringBuilder();
        boolean upper = false;
        for (char c : name.toCharArray()) {
            if (c == '-') upper = true;
            else { result.append(upper ? Character.toUpperCase(c) : c); upper = false; }
        }
        return result.toString();
    }

    private static ExplateSyntaxNode replace(ExplateSyntaxNode original, String label, String replacement) {
        if (label.equals(original.getLabel()) && original.getKind().equals("slot")) return term(replacement);
        ExplateSyntaxNode result = node(original.getKind(), original.getLabel());
        result.setTarget(original.getTarget());
        if (original.getChildren() != null) result.setChildren(original.getChildren().stream()
                .map(child -> replace(child, label, replacement)).toList());
        return result;
    }

    private static ExplateSyntaxNode directive(String name, ExplateSyntaxNode... arguments) {
        List<ExplateSyntaxNode> parts = new ArrayList<>(List.of(term("%("), term(name), term("(")));
        parts.addAll(List.of(arguments));
        parts.add(term(")")); parts.add(term(")"));
        return seq(parts);
    }
    private static ExplateSyntaxNode block(ExplateSyntaxNode head) {
        return seq(head, slot("template content"), term("%(end)"));
    }
    private static ExplateSyntaxNode term(String label) { return node("terminal", label); }
    private static ExplateSyntaxNode slot(String label) { return node("slot", label); }
    private static ExplateSyntaxNode slot(String label, String target) {
        ExplateSyntaxNode result = slot(label);
        result.setTarget(target);
        return result;
    }
    private static ExplateSyntaxNode empty() { return node("empty", null); }
    private static ExplateSyntaxNode seq(ExplateSyntaxNode... nodes) { return seq(List.of(nodes)); }
    private static ExplateSyntaxNode seq(List<ExplateSyntaxNode> nodes) { return branch("sequence", nodes); }
    private static ExplateSyntaxNode choice(ExplateSyntaxNode... nodes) { return branch("choice", List.of(nodes)); }
    private static ExplateSyntaxNode optional(ExplateSyntaxNode child) { return branch("optional", List.of(child)); }
    private static ExplateSyntaxNode repeat(ExplateSyntaxNode child) { return branch("repeat", List.of(child)); }
    private static ExplateSyntaxNode branch(String kind, List<ExplateSyntaxNode> children) {
        ExplateSyntaxNode result = node(kind, null);
        result.setChildren(children);
        return result;
    }
    private static ExplateSyntaxNode node(String kind, String label) {
        ExplateSyntaxNode result = ExplateSyntaxNode.T.create();
        result.setKind(kind);
        result.setLabel(label);
        return result;
    }
}
