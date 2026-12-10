package dev.hiconic.explate.demo.processing;

import com.braintribe.gm.model.reason.Maybe;

import dev.hiconic.explate.demo.model.Greeting;
import dev.hiconic.template.api.TemplateEvaluationContext;
import dev.hiconic.template.api.VdEvaluator;

public final class GreetingEvaluator implements VdEvaluator<Greeting, String> {
    @Override
    public Maybe<String> transform(TemplateEvaluationContext context, Greeting greeting) {
        return Maybe.complete("Hello, " + greeting.getName() + "!");
    }
}
