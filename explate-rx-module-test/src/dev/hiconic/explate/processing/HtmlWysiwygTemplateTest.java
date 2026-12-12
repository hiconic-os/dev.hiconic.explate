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
                %(var names list<string> value: ["Ada" "Bob"])
                <table><tbody><tr data-explate-repeat="names name"><td>${(concat "A&B" name)}</td></tr></tbody></table>""";
        String html = render(source);
        var rows = Jsoup.parseBodyFragment(html).select("tr");
        assertEquals(2, rows.size());
        assertEquals("A&BAda", rows.get(0).text());
        assertEquals("A&BBob", rows.get(1).text());
        assertFalse(html.contains("data-explate-"));
    }

    @Test
    public void removesSteeringRowsCellsAndItems() {
        String rows = render("""
                %(var names list<string> value: ["Ada" "Bob"])
                <table><tbody>
                <tr data-explate-open="for-each names name"><td>start</td></tr>
                <tr><td>${name}</td></tr>
                <tr data-explate-close="end"><td>end</td></tr>
                </tbody></table>""");
        assertEquals(2, Jsoup.parseBodyFragment(rows).select("tr").size());

        String cells = render("""
                %(var names list<string> value: ["Ada" "Bob"])
                <table><tr><td data-explate-open="for-each names name">start</td>
                <td>${name}</td><td data-explate-close="end">end</td></tr></table>""");
        assertEquals(2, Jsoup.parseBodyFragment(cells).select("tr td").size());

        String items = render("""
                %(var names list<string> value: ["Ada" "Bob"])
                <ul><li data-explate-open="for-each names name">start</li>
                <li>${name}</li><li data-explate-close="end">end</li></ul>""");
        assertEquals(2, Jsoup.parseBodyFragment(items).select("li").size());
    }

    @Test
    public void rejectsUnbalancedStructure() {
        assertThrows(IllegalArgumentException.class,
                () -> HtmlWysiwygTemplate.expand("<ul><li data-explate-close=\"end\">end</li></ul>"));
        assertThrows(IllegalArgumentException.class,
                () -> HtmlWysiwygTemplate.expand("<ul><li data-explate-open=\"for-each input.items item\">start</li></ul>"));
    }

    private static String render(String source) {
        String expanded = HtmlWysiwygTemplate.expand(source);
        var parsed = TemplateFactories.html().withRoot(String.class).parse(expanded);
        assertTrue(parsed.isSatisfied() ? "" : parsed.whyUnsatisfied().stringify(), parsed.isSatisfied());
        return parsed.get().evaluateToString("unused");
    }
}
