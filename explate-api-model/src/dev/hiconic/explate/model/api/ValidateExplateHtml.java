package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.eval.EvalContext;
import com.braintribe.model.generic.eval.Evaluator;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.ServiceRequest;

/** Parses an HTML template without evaluating it against the example input. */
public interface ValidateExplateHtml extends ExplateRequest {
    EntityType<ValidateExplateHtml> T = EntityTypes.T(ValidateExplateHtml.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    String getSource();
    void setSource(String source);

    /** Optional expression syntax: classic (default) or modern. */
    String getSyntaxDialect();
    void setSyntaxDialect(String syntaxDialect);

    @Override
    EvalContext<Boolean> eval(Evaluator<ServiceRequest> evaluator);
}
