package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateEnumConstant extends GenericEntity {
    EntityType<ExplateEnumConstant> T = EntityTypes.T(ExplateEnumConstant.class);

    String getName();
    void setName(String name);

    String getDescription();
    void setDescription(String description);
}
