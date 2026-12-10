package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateFunction extends GenericEntity {
    EntityType<ExplateFunction> T = EntityTypes.T(ExplateFunction.class);

    String getName();
    void setName(String name);

    String getKind();
    void setKind(String kind);

    String getEscapeSymbol();
    void setEscapeSymbol(String escapeSymbol);

    String getTypeSignature();
    void setTypeSignature(String typeSignature);

    String getDescription();
    void setDescription(String description);

    String getExampleSyntax();
    void setExampleSyntax(String exampleSyntax);

    java.util.List<ExplateProperty> getArguments();
    void setArguments(java.util.List<ExplateProperty> arguments);

}
