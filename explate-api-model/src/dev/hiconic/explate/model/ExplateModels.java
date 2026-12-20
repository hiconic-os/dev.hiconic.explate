package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.meta.GmMetaModel;

/** The model phase of a use case, decoded before its typed definitions and example data. */
public interface ExplateModels extends GenericEntity {
    EntityType<ExplateModels> T = EntityTypes.T(ExplateModels.class);

    GmMetaModel getInputModel();
    void setInputModel(GmMetaModel inputModel);

    GmMetaModel getInstructionModel();
    void setInstructionModel(GmMetaModel instructionModel);
}
