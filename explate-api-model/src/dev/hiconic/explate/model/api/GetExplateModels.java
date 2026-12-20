package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;

import dev.hiconic.explate.model.ExplateModels;

public interface GetExplateModels extends ExplateRequest {
    EntityType<GetExplateModels> T = EntityTypes.T(GetExplateModels.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    @Override
    EvalContext<ExplateModels> eval(Evaluator<ServiceRequest> evaluator);
}
