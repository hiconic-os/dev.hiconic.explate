package dev.hiconic.explate.api;

import java.util.Objects;
import java.util.Map;
import java.util.List;
import java.util.function.Supplier;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.processing.meta.cmd.CmdResolver;

import dev.hiconic.template.api.TemplateFactory;
import dev.hiconic.explate.model.ExplateLocalizedText;

/** A contribution is tied to the same factory that actually evaluates its examples. */
public record ExplateUseCaseDefinition(
        String id,
        String name,
        String description,
        String icon,
        EntityType<? extends GenericEntity> inputType,
        String projectionType,
        TemplateFactory templateFactory,
        CmdResolver inputCmdResolver,
        CmdResolver instructionCmdResolver,
        Supplier<? extends GenericEntity> exampleInput,
        String exampleTemplate,
        Map<String, ExplateFunctionHelp> functionHelp,
        List<ExplateLocalizedText> translations,
        String visualExampleTemplate) {

    public ExplateUseCaseDefinition(String id, String name, String description, String icon,
            EntityType<? extends GenericEntity> inputType, String projectionType, TemplateFactory templateFactory,
            CmdResolver inputCmdResolver, CmdResolver instructionCmdResolver,
            Supplier<? extends GenericEntity> exampleInput, String exampleTemplate) {
        this(id, name, description, icon, inputType, projectionType, templateFactory, inputCmdResolver,
                instructionCmdResolver, exampleInput, exampleTemplate, Map.of(), List.of(), null);
    }

    public ExplateUseCaseDefinition(String id, String name, String description, String icon,
            EntityType<? extends GenericEntity> inputType, String projectionType, TemplateFactory templateFactory,
            CmdResolver inputCmdResolver, CmdResolver instructionCmdResolver,
            Supplier<? extends GenericEntity> exampleInput, String exampleTemplate,
            Map<String, ExplateFunctionHelp> functionHelp) {
        this(id, name, description, icon, inputType, projectionType, templateFactory, inputCmdResolver,
                instructionCmdResolver, exampleInput, exampleTemplate, functionHelp, List.of(), null);
    }

    public ExplateUseCaseDefinition(String id, String name, String description, String icon,
            EntityType<? extends GenericEntity> inputType, String projectionType, TemplateFactory templateFactory,
            CmdResolver inputCmdResolver, CmdResolver instructionCmdResolver,
            Supplier<? extends GenericEntity> exampleInput, String exampleTemplate,
            Map<String, ExplateFunctionHelp> functionHelp, List<ExplateLocalizedText> translations) {
        this(id, name, description, icon, inputType, projectionType, templateFactory, inputCmdResolver,
                instructionCmdResolver, exampleInput, exampleTemplate, functionHelp, translations, null);
    }

    public ExplateUseCaseDefinition {
        Objects.requireNonNull(id);
        Objects.requireNonNull(name);
        Objects.requireNonNull(inputType);
        Objects.requireNonNull(projectionType);
        Objects.requireNonNull(templateFactory);
        Objects.requireNonNull(inputCmdResolver);
        Objects.requireNonNull(instructionCmdResolver);
        Objects.requireNonNull(exampleInput);
        Objects.requireNonNull(exampleTemplate);
        functionHelp = Map.copyOf(functionHelp);
        translations = List.copyOf(translations);
        if (id.isBlank() || !id.matches("[a-z][a-z0-9-]*"))
            throw new IllegalArgumentException("Invalid Explate use case ID: " + id);
    }
}
