package dev.hiconic.explate.api;

/** Use-case-specific guidance that complements effective model Description metadata. */
public record ExplateFunctionHelp(String explanation, String exampleTemplate,
        dev.hiconic.explate.model.ExplateSyntaxNode syntaxGraph) {
    public ExplateFunctionHelp(String explanation, String exampleTemplate) {
        this(explanation, exampleTemplate, null);
    }
}
