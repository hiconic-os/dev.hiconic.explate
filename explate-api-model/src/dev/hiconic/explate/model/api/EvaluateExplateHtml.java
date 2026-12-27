package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;
import dev.hiconic.explate.model.ExplateHtmlResult;

public interface EvaluateExplateHtml extends ExplateRequest {
    EntityType<EvaluateExplateHtml> T = EntityTypes.T(EvaluateExplateHtml.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    String getSource();
    void setSource(String source);


    @Override
    EvalContext<ExplateHtmlResult> eval(Evaluator<ServiceRequest> evaluator);
}
