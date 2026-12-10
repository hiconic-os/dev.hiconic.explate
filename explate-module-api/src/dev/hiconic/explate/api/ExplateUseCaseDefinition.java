package dev.hiconic.explate.api;

import java.util.Objects;
import java.util.function.Supplier;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.processing.meta.cmd.CmdResolver;

import dev.hiconic.template.api.TemplateFactory;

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
        String exampleTemplate) {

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
        if (id.isBlank() || !id.matches("[a-z][a-z0-9-]*"))
            throw new IllegalArgumentException("Invalid Explate use case ID: " + id);
    }
}
