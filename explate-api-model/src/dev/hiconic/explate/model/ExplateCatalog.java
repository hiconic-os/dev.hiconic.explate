package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateCatalog extends GenericEntity {
    EntityType<ExplateCatalog> T = EntityTypes.T(ExplateCatalog.class);

    java.util.List<ExplateUseCase> getUseCases();
    void setUseCases(java.util.List<ExplateUseCase> useCases);

    java.util.List<ExplateDocument> getDocuments();
    void setDocuments(java.util.List<ExplateDocument> documents);

}
