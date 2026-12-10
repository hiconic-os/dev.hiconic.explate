package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

/** Localized use-case label and description; model type names remain unchanged. */
public interface ExplateLocalizedText extends GenericEntity {
    EntityType<ExplateLocalizedText> T = EntityTypes.T(ExplateLocalizedText.class);

    String getLanguage();
    void setLanguage(String language);

    String getName();
    void setName(String name);

    String getDescription();
    void setDescription(String description);
}
