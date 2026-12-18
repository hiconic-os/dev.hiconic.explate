package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateProperty extends GenericEntity {
    EntityType<ExplateProperty> T = EntityTypes.T(ExplateProperty.class);

    String getName();
    void setName(String name);

    String getTypeSignature();
    void setTypeSignature(String typeSignature);

    /** Persisted model type when the template sees a projected type. */
    String getStorageTypeSignature();
    void setStorageTypeSignature(String storageTypeSignature);

    String getDeclaringType();
    void setDeclaringType(String declaringType);

    String getKind();
    void setKind(String kind);

    String getDescription();
    void setDescription(String description);

    boolean getMandatory();
    void setMandatory(boolean mandatory);

    boolean getTimeZoneless();
    void setTimeZoneless(boolean timeZoneless);

    String getTemporalType();
    void setTemporalType(String temporalType);

}
