package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateType extends GenericEntity {
    EntityType<ExplateType> T = EntityTypes.T(ExplateType.class);

    String getSignature();
    void setSignature(String signature);

    String getName();
    void setName(String name);

    String getDescription();
    void setDescription(String description);

    String getKind();
    void setKind(String kind);

    String getElementType();
    void setElementType(String elementType);

    String getKeyType();
    void setKeyType(String keyType);

    String getValueType();
    void setValueType(String valueType);

    java.util.List<ExplateProperty> getProperties();
    void setProperties(java.util.List<ExplateProperty> properties);

    java.util.List<ExplateEnumConstant> getEnumConstants();
    void setEnumConstants(java.util.List<ExplateEnumConstant> enumConstants);

    java.util.List<ExplateFunction> getMemberFunctions();
    void setMemberFunctions(java.util.List<ExplateFunction> memberFunctions);

}
