package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;
import dev.hiconic.explate.model.ExplateType;

public interface GetExplateType extends ExplateRequest {
    EntityType<GetExplateType> T = EntityTypes.T(GetExplateType.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    String getTypeSignature();
    void setTypeSignature(String typeSignature);

    @Override
    EvalContext<ExplateType> eval(Evaluator<ServiceRequest> evaluator);
}
