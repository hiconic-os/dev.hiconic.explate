package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;
import dev.hiconic.explate.model.ExplateCatalog;

public interface GetExplateCatalog extends ExplateRequest {
    EntityType<GetExplateCatalog> T = EntityTypes.T(GetExplateCatalog.class);

    @Override
    EvalContext<ExplateCatalog> eval(Evaluator<ServiceRequest> evaluator);
}
