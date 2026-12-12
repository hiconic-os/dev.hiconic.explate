package dev.hiconic.explate.processing;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.jsoup.Jsoup;
import org.junit.Test;

import dev.hiconic.template.api.TemplateFactories;

public class HtmlWysiwygTemplateTest {

    @Test
    public void repeatsRowsAndKeepsTemplateLiteralsIntact() {
        String source = """
                <table><tbody><tr data-explate-repeat="input.lines line"><td>${(concat "A&B" line.name)}</td></tr></tbody></table>""";
        String expanded = HtmlWysiwygTemplate.expand(source);
        assertTrue(expanded.contains("%(for-each input.lines line)<tr><td>${(concat \"A&B\" line.name)}</td></tr>%(end)"));
        assertFalse(expanded.contains("data-explate-"));
    }

    @Test
    public void removesSteeringRowsCellsAndItems() {
        String rows = HtmlWysiwygTemplate.expand("""
                <table><tbody>
                <tr data-explate-open="for-each input.lines line"><td>start</td></tr>
                <tr><td>${line.name}</td></tr>
                <tr data-explate-close="end"><td>end</td></tr>
                </tbody></table>""");
        assertTrue(rows.contains("%(for-each input.lines line)"));
        assertTrue(rows.contains("<tr><td>${line.name}</td></tr>"));
        assertFalse(rows.contains("start"));
        assertFalse(rows.contains("end</td>"));

        String cells = HtmlWysiwygTemplate.expand("""
                <table><tr><td data-explate-open="for-each input.lines line">start</td>
                <td>${line.name}</td><td data-explate-close="end">end</td></tr></table>""");
        assertTrue(cells.contains("%(for-each input.lines line)"));
        assertTrue(cells.contains("<td>${line.name}</td>"));
        assertTrue(cells.contains("%(end)"));
        assertTrue(cells, cells.indexOf("%(for-each input.lines line)") < cells.indexOf("<td>${line.name}</td>"));
        assertTrue(cells, cells.indexOf("<td>${line.name}</td>") < cells.indexOf("%(end)"));

        String items = HtmlWysiwygTemplate.expand("""
                <ul><li data-explate-open="for-each input.lines line">start</li>
                <li>${line.name}</li><li data-explate-close="end">end</li></ul>""");
        assertTrue(items.contains("%(for-each input.lines line)"));
        assertTrue(items.contains("<li>${line.name}</li>"));
        assertTrue(items.contains("%(end)"));
        assertTrue(items, items.indexOf("%(for-each input.lines line)") < items.indexOf("<li>${line.name}</li>"));
        assertTrue(items, items.indexOf("<li>${line.name}</li>") < items.indexOf("%(end)"));
    }

    @Test
    public void rejectsUnbalancedStructure() {
        assertThrows(IllegalArgumentException.class,
                () -> HtmlWysiwygTemplate.expand("<ul><li data-explate-close=\"end\">end</li></ul>"));
        assertThrows(IllegalArgumentException.class,
                () -> HtmlWysiwygTemplate.expand("<ul><li data-explate-open=\"for-each input.items item\">start</li></ul>"));
    }

    @Test
    public void joinsExpressionsSplitByInlineFormatting() {
        String html = render("""
                %(var name string value: "Ada")
                <p>Hello ${na<strong>me}</strong>!</p>""");
        var document = Jsoup.parseBodyFragment(html);
        assertEquals("Hello Ada!", document.selectFirst("p").text());
        assertFalse(html.contains("<strong></strong>"));
        String table = HtmlWysiwygTemplate.expand("""
                <table><tr data-explate-repeat="input.lines line"><td>${(concat "A&amp;B" <em>line.name)}</em></td></tr></table>""");
        assertTrue(table.contains("${(concat \"A&B\" line.name)}"));
    }

    @Test
    public void doesNotJoinMarkersAcrossCells() {
        String source = "<table><tr data-explate-repeat=\"items item\"><td>${item.</td><td>name}</td></tr></table>";
        assertTrue(HtmlWysiwygTemplate.expand(source).contains("${item."));
    }

    @Test
    public void recognizesTypedStructuralControls() {
        String source = """
                <table><tbody><tr><td>%(for-each input.lines line)</td></tr>
                <tr><td>${line.name}</td></tr>
                <tr><td>%(end)</td></tr></tbody></table>
                <ul><li>%(for-each input.lines line)</li><li>${line.name}</li><li>%(end)</li></ul>""";
        String expanded = HtmlWysiwygTemplate.expand(source);
        assertTrue(expanded.contains("%(for-each input.lines line)"));
        assertEquals(1, count(expanded, "<tr>"));
        assertEquals(1, count(expanded, "<li>"));
        assertFalse(expanded.contains("<td>%(end)</td>"));
    }

    private static int count(String text, String match) {
        int count = 0;
        for (int start = 0; (start = text.indexOf(match, start)) >= 0; start += match.length()) count++;
        return count;
    }

    private static String render(String source) {
        String expanded = HtmlWysiwygTemplate.expand(source);
        var parsed = TemplateFactories.html().withRoot(String.class).parse(expanded);
        assertTrue(parsed.isSatisfied() ? "" : parsed.whyUnsatisfied().stringify(), parsed.isSatisfied());
        return parsed.get().evaluateToString("unused");
    }
}
