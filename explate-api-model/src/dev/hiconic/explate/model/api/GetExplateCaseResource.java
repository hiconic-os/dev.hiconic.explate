package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.resource.Resource;
import com.braintribe.model.service.api.ServiceRequest;

public interface GetExplateCaseResource extends ExplateRequest {
    EntityType<GetExplateCaseResource> T = EntityTypes.T(GetExplateCaseResource.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    String getKey();
    void setKey(String key);

    @Override
    EvalContext<Resource> eval(Evaluator<ServiceRequest> evaluator);
}
