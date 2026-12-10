package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateDocument extends GenericEntity {
    EntityType<ExplateDocument> T = EntityTypes.T(ExplateDocument.class);

    String getId();
    void setId(String id);

    String getTitle();
    void setTitle(String title);

    String getCategory();
    void setCategory(String category);

    String getMarkdown();
    void setMarkdown(String markdown);

}
