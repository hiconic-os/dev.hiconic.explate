package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateHtmlResult extends GenericEntity {
    EntityType<ExplateHtmlResult> T = EntityTypes.T(ExplateHtmlResult.class);

    String getGeneratedHtml();
    void setGeneratedHtml(String generatedHtml);

}
