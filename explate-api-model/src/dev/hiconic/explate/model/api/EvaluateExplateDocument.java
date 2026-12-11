package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;
import dev.hiconic.explate.model.ExplateDocumentResult;

/** Local playground request for a bounded DOCX template and its PDF preview. */
public interface EvaluateExplateDocument extends ExplateRequest {
    EntityType<EvaluateExplateDocument> T = EntityTypes.T(EvaluateExplateDocument.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    String getDocxBase64();
    void setDocxBase64(String docxBase64);

    @Override
    EvalContext<ExplateDocumentResult> eval(Evaluator<ServiceRequest> evaluator);
}
