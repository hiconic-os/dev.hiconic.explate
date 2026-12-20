package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.resource.Resource;

public interface ExplateResourceEntry extends GenericEntity {
    EntityType<ExplateResourceEntry> T = EntityTypes.T(ExplateResourceEntry.class);

    String getKey();
    void setKey(String key);

    Resource getResource();
    void setResource(Resource resource);
}
