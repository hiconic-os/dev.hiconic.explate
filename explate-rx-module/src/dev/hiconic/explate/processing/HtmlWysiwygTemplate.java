package dev.hiconic.explate.processing;

import java.util.ArrayList;
import java.util.List;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;

import dev.hiconic.template.impl.parser.StringTemplateSource;

/**
 * Compiles structural HTML template controls into the ordinary modeled-template language.
 *
 * <p>HTML has no editable text position between table cells or rows. Controls therefore live on
 * actual elements: {@code data-explate-repeat="input.lines line"} repeats one element, while
 * {@code data-explate-open="for-each input.lines line"} and
 * {@code data-explate-close="end"} live on disposable sibling elements and delimit a group.
 * This is the HTML counterpart of the Word template's promoted structural units and scaffolds.
 * DOM traversal determines the scope; the shared parser still owns instruction semantics.
 */
public final class HtmlWysiwygTemplate {
    private static final String REPEAT = "data-explate-repeat";
    private static final String OPEN = "data-explate-open";
    private static final String CLOSE = "data-explate-close";

    private HtmlWysiwygTemplate() {
    }

    public static String expand(String source) {
        if (!source.contains("data-explate-")) return source;
        List<String> markers = new ArrayList<>();
        String protectedSource = protectMarkers(source, markers);
        Document document = Jsoup.parseBodyFragment(protectedSource);
        document.outputSettings().prettyPrint(false);
        String expanded = children(document.body());
        for (int i = 0; i < markers.size(); i++)
            expanded = expanded.replace(token(i), markers.get(i));
        return expanded;
    }

    private static String protectMarkers(String source, List<String> markers) {
        StringTemplateSource scanner = new StringTemplateSource(source);
        StringBuilder protectedSource = new StringBuilder();
        int cursor = 0;
        while (true) {
            int start = scanner.findNextMarker(cursor);
            if (start < 0) break;
            var marker = scanner.scanMarker(start);
            if (!marker.terminated()) break;
            protectedSource.append(source, cursor, start);
            markers.add(source.substring(start, marker.constructEnd()));
            protectedSource.append(token(markers.size() - 1));
            cursor = marker.constructEnd();
        }
        return protectedSource.append(source, cursor, source.length()).toString();
    }

    private static String token(int index) {
        return "EXPLATE_TEMPLATE_TOKEN_" + index + "_END";
    }

    private static String children(Element parent) {
        StringBuilder out = new StringBuilder();
        List<String> open = new ArrayList<>();
        for (Node node : parent.childNodes()) {
            if (!(node instanceof Element element)) {
                out.append(node.outerHtml());
                continue;
            }
            if (element.hasAttr(OPEN) || element.hasAttr(CLOSE)) {
                if (!isStructuralUnit(element))
                    throw new IllegalArgumentException("HTML template controls need a tr, td, th or li element");
                if (element.hasAttr(OPEN) && element.hasAttr(CLOSE))
                    throw new IllegalArgumentException("A structural HTML control cannot open and close together");
                if (element.hasAttr(OPEN)) {
                    String instruction = required(element, OPEN);
                    if (instruction.startsWith("end") || instruction.startsWith("else") || instruction.startsWith("empty"))
                        throw new IllegalArgumentException("A structural HTML opening needs a block instruction");
                    out.append("%(").append(instruction).append(")");
                    open.add(instruction);
                } else {
                    String instruction = required(element, CLOSE);
                    if (!instruction.equals("end") && !instruction.equals("else") && !instruction.equals("empty"))
                        throw new IllegalArgumentException("A structural HTML closing must be end, else or empty");
                    if (open.isEmpty()) throw new IllegalArgumentException("Structural HTML control has no matching opening");
                    out.append("%(").append(instruction).append(")");
                    if (instruction.equals("end")) open.remove(open.size() - 1);
                }
                continue;
            }
            out.append(element(element));
        }
        if (!open.isEmpty())
            throw new IllegalArgumentException("Unclosed structural HTML control: " + open.get(open.size() - 1));
        return out.toString();
    }

    private static String element(Element element) {
        String repeat = element.hasAttr(REPEAT) ? required(element, REPEAT) : null;
        if (repeat != null && !isStructuralUnit(element))
            throw new IllegalArgumentException("HTML repeat needs a tr, td, th or li element");
        Element shell = element.clone().empty();
        shell.removeAttr(REPEAT);
        String serialized = shell.outerHtml();
        String closing = "</" + element.tagName() + ">";
        int boundary = serialized.lastIndexOf(closing);
        String rendered = boundary < 0 ? serialized : serialized.substring(0, boundary)
                + children(element) + serialized.substring(boundary);
        return repeat == null ? rendered : "%(for-each " + repeat + ")" + rendered + "%(end)";
    }

    private static String required(Element element, String attribute) {
        String value = element.attr(attribute).trim();
        if (value.isEmpty()) throw new IllegalArgumentException(attribute + " is empty on <" + element.tagName() + ">");
        return value;
    }

    private static boolean isStructuralUnit(Element element) {
        return switch (element.tagName()) {
            case "tr", "td", "th", "li" -> true;
            default -> false;
        };
    }
}
