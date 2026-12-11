package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateDocumentResult extends GenericEntity {
    EntityType<ExplateDocumentResult> T = EntityTypes.T(ExplateDocumentResult.class);

    String getPdfBase64();
    void setPdfBase64(String pdfBase64);
}
