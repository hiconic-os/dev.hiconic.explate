package dev.hiconic.explate.model;

import com.braintribe.gm.model.reason.essential.ParseError;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

/** A template parser diagnostic with offsets into the submitted source text. */
public interface ExplateTemplateParseError extends ParseError {
    EntityType<ExplateTemplateParseError> T = EntityTypes.T(ExplateTemplateParseError.class);

    int getStartOffset();
    void setStartOffset(int startOffset);

    int getEndOffset();
    void setEndOffset(int endOffset);

    String getFragment();
    void setFragment(String fragment);
}
