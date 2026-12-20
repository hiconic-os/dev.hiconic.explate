package dev.hiconic.explate.model.api;

import java.util.List;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;

import dev.hiconic.explate.model.ExplateArchive;

public interface GetExplateArchive extends ExplateRequest {
    EntityType<GetExplateArchive> T = EntityTypes.T(GetExplateArchive.class);

    /** Empty selects all cases visible in this Explate domain. */
    List<String> getUseCaseIds();
    void setUseCaseIds(List<String> useCaseIds);

    @Override
    EvalContext<ExplateArchive> eval(Evaluator<ServiceRequest> evaluator);
}
