package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;

import dev.hiconic.explate.model.ExplateCaseEnvelope;

public interface GetExplateCaseEnvelope extends ExplateRequest {
    EntityType<GetExplateCaseEnvelope> T = EntityTypes.T(GetExplateCaseEnvelope.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    @Override
    EvalContext<ExplateCaseEnvelope> eval(Evaluator<ServiceRequest> evaluator);
}
