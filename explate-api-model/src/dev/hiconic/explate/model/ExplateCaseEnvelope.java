package dev.hiconic.explate.model;

import java.util.List;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

/** One assembly: resource index entries refer to the very Resources in exampleInput. */
public interface ExplateCaseEnvelope extends GenericEntity {
    EntityType<ExplateCaseEnvelope> T = EntityTypes.T(ExplateCaseEnvelope.class);

    ExplateUseCase getUseCase();
    void setUseCase(ExplateUseCase useCase);

    GenericEntity getExampleInput();
    void setExampleInput(GenericEntity exampleInput);

    ExplateFunctions getFunctions();
    void setFunctions(ExplateFunctions functions);

    List<ExplateResourceEntry> getResources();
    void setResources(List<ExplateResourceEntry> resources);
}
