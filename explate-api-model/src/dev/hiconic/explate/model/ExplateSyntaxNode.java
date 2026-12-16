package dev.hiconic.explate.model;

import java.util.List;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

/** Declarative topology for a syntax diagram. The renderer knows only these node kinds. */
public interface ExplateSyntaxNode extends GenericEntity {
    EntityType<ExplateSyntaxNode> T = EntityTypes.T(ExplateSyntaxNode.class);

    String getKind();
    void setKind(String kind);

    String getLabel();
    void setLabel(String label);

    /** Optional navigation target interpreted by the hosting catalog view. */
    String getTarget();
    void setTarget(String target);

    List<ExplateSyntaxNode> getChildren();
    void setChildren(List<ExplateSyntaxNode> children);
}
