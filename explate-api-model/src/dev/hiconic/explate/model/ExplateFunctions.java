package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateFunctions extends GenericEntity {
    EntityType<ExplateFunctions> T = EntityTypes.T(ExplateFunctions.class);

    java.util.List<ExplateFunction> getFunctions();
    void setFunctions(java.util.List<ExplateFunction> functions);

}
