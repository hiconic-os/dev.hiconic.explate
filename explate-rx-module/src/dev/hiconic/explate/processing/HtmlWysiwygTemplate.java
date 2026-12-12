package dev.hiconic.explate.processing;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;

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
    private static final Set<String> BLOCK_TAGS = Set.of("address", "article", "aside", "blockquote", "body",
            "caption", "dd", "div", "dl", "dt", "figcaption", "figure", "footer", "form", "h1", "h2", "h3",
            "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "table",
            "tbody", "td", "tfoot", "th", "thead", "tr", "ul");

    private HtmlWysiwygTemplate() {
    }

    public static String expand(String source) {
        boolean structural = source.contains("data-explate-");
        boolean fragmented = hasFragmentedMarker(source);
        if ((!structural && !fragmented && !source.contains("%(")) || !source.contains("<")) return source;
        List<String> markers = new ArrayList<>();
        Document document = Jsoup.parseBodyFragment(source);
        document.outputSettings().prettyPrint(false);
        normalizeFragments(document.body(), markers);
        if (!structural && !fragmented && !hasTypedControl(document.body(), markers)) return source;
        String expanded = children(document.body(), markers);
        for (int i = 0; i < markers.size(); i++)
            expanded = expanded.replace(token(i), markers.get(i));
        return expanded;
    }

    private static boolean hasFragmentedMarker(String source) {
        StringTemplateSource scanner = new StringTemplateSource(source);
        int cursor = 0;
        while (true) {
            int start = scanner.findNextMarker(cursor);
            if (start < 0) return false;
            var marker = scanner.scanMarker(start);
            if (!marker.terminated()) return false;
            String text = source.substring(start, marker.constructEnd());
            if (text.matches("(?s).*<[/!]?[A-Za-z][^>]*>.*")) return true;
            cursor = marker.constructEnd();
        }
    }

    private static String token(int index) {
        return "EXPLATE_TEMPLATE_TOKEN_" + index + "_END";
    }

    /** Joins a marker split by inline formatting, without crossing paragraphs, cells or list items. */
    private static void normalizeFragments(Element parent, List<String> markers) {
        List<TextNode> text = new ArrayList<>();
        for (Node node : parent.childNodes()) {
            if (node instanceof Element element && BLOCK_TAGS.contains(element.normalName())) {
                protectText(text, markers);
                text.clear();
                normalizeFragments(element, markers);
            } else collectInlineText(node, text, markers);
        }
        protectText(text, markers);
    }

    private static void collectInlineText(Node node, List<TextNode> text, List<String> markers) {
        if (node instanceof TextNode value) text.add(value);
        else if (node instanceof Element element) {
            if (element.normalName().equals("script") || element.normalName().equals("style")) {
                protectText(text, markers);
                text.clear();
            } else for (Node child : element.childNodes()) {
                if (child instanceof Element block && BLOCK_TAGS.contains(block.normalName())) {
                    protectText(text, markers);
                    text.clear();
                    normalizeFragments(block, markers);
                } else collectInlineText(child, text, markers);
            }
        }
    }

    private static void protectText(List<TextNode> nodes, List<String> markers) {
        if (nodes.isEmpty()) return;
        StringBuilder text = new StringBuilder();
        List<Integer> starts = new ArrayList<>();
        for (TextNode node : nodes) {
            starts.add(text.length());
            text.append(node.getWholeText());
        }
        String source = text.toString();
        StringTemplateSource scanner = new StringTemplateSource(source);
        List<int[]> ranges = new ArrayList<>();
        int cursor = 0;
        while (true) {
            int start = scanner.findNextMarker(cursor);
            if (start < 0) break;
            var marker = scanner.scanMarker(start);
            if (!marker.terminated()) break;
            ranges.add(new int[] { start, marker.constructEnd() });
            cursor = marker.constructEnd();
        }
        for (int rangeIndex = ranges.size() - 1; rangeIndex >= 0; rangeIndex--) {
            int from = ranges.get(rangeIndex)[0];
            int to = ranges.get(rangeIndex)[1];
            String replacement = token(markers.size());
            markers.add(source.substring(from, to));
            for (int index = nodes.size() - 1; index >= 0; index--) {
                TextNode node = nodes.get(index);
                int start = starts.get(index);
                int end = start + node.getWholeText().length();
                if (end <= from || start >= to) continue;
                String value = node.getWholeText();
                int left = Math.max(0, from - start);
                int right = Math.min(value.length(), to - start);
                node.text(value.substring(0, left) + (start <= from && from < end ? replacement : "")
                        + value.substring(right));
                if (node.getWholeText().isEmpty()) removeEmptyInline(node);
            }
        }
    }

    private static void removeEmptyInline(TextNode text) {
        Node parent = text.parent();
        text.remove();
        while (parent instanceof Element element && !BLOCK_TAGS.contains(element.normalName())
                && element.childNodeSize() == 0) {
            parent = element.parent();
            element.remove();
        }
    }

    private static String children(Element parent, List<String> markers) {
        StringBuilder out = new StringBuilder();
        List<String> open = new ArrayList<>();
        for (Node node : parent.childNodes()) {
            if (!(node instanceof Element element)) {
                out.append(node.outerHtml());
                continue;
            }
            String typedControl = typedControl(element, markers);
            if (element.hasAttr(OPEN) || element.hasAttr(CLOSE) || typedControl != null) {
                if (!isStructuralUnit(element))
                    throw new IllegalArgumentException("HTML template controls need a tr, td, th or li element");
                if (element.hasAttr(OPEN) && element.hasAttr(CLOSE))
                    throw new IllegalArgumentException("A structural HTML control cannot open and close together");
                if (element.hasAttr(OPEN) || typedControl != null && !isClosing(typedControl)) {
                    String instruction = element.hasAttr(OPEN) ? required(element, OPEN) : typedControl;
                    if (instruction.startsWith("end") || instruction.startsWith("else") || instruction.startsWith("empty"))
                        throw new IllegalArgumentException("A structural HTML opening needs a block instruction");
                    out.append("%(").append(instruction).append(")");
                    open.add(instruction);
                } else {
                    String instruction = element.hasAttr(CLOSE) ? required(element, CLOSE) : typedControl;
                    if (!instruction.equals("end") && !instruction.equals("else") && !instruction.equals("empty"))
                        throw new IllegalArgumentException("A structural HTML closing must be end, else or empty");
                    if (open.isEmpty()) throw new IllegalArgumentException("Structural HTML control has no matching opening");
                    out.append("%(").append(instruction).append(")");
                    if (instruction.equals("end")) open.remove(open.size() - 1);
                }
                continue;
            }
            out.append(element(element, markers));
        }
        if (!open.isEmpty())
            throw new IllegalArgumentException("Unclosed structural HTML control: " + open.get(open.size() - 1));
        return out.toString();
    }

    private static String element(Element element, List<String> markers) {
        String repeat = element.hasAttr(REPEAT) ? required(element, REPEAT) : null;
        if (repeat != null && !isStructuralUnit(element))
            throw new IllegalArgumentException("HTML repeat needs a tr, td, th or li element");
        Element shell = element.clone().empty();
        shell.removeAttr(REPEAT);
        String serialized = shell.outerHtml();
        String closing = "</" + element.tagName() + ">";
        int boundary = serialized.lastIndexOf(closing);
        String rendered = boundary < 0 ? serialized : serialized.substring(0, boundary)
                + children(element, markers) + serialized.substring(boundary);
        return repeat == null ? rendered : "%(for-each " + repeat + ")" + rendered + "%(end)";
    }

    private static String required(Element element, String attribute) {
        String value = element.attr(attribute).trim();
        if (value.isEmpty()) throw new IllegalArgumentException(attribute + " is empty on <" + element.tagName() + ">");
        return value;
    }

    private static String typedControl(Element element, List<String> markers) {
        if (!isStructuralUnit(element) || element.hasAttr(REPEAT)) return null;
        if (element.normalName().equals("tr") && (element.childrenSize() != 1
                || !Set.of("td", "th").contains(element.child(0).normalName()))) return null;
        String text = element.text().trim();
        for (int i = 0; i < markers.size(); i++) text = text.replace(token(i), markers.get(i));
        if (!text.startsWith("%(") || !text.endsWith(")")) return null;
        String instruction = text.substring(2, text.length() - 1).trim();
        return instruction.startsWith("for-each ") || isClosing(instruction) ? instruction : null;
    }

    private static boolean hasTypedControl(Element parent, List<String> markers) {
        for (Element child : parent.children()) {
            if (typedControl(child, markers) != null || hasTypedControl(child, markers)) return true;
        }
        return false;
    }

    private static boolean isClosing(String instruction) {
        return instruction.equals("end") || instruction.equals("else") || instruction.equals("empty");
    }

    private static boolean isStructuralUnit(Element element) {
        return switch (element.tagName()) {
            case "tr", "td", "th", "li" -> true;
            default -> false;
        };
    }
}
