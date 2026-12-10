package dev.hiconic.explate.demo.model;

import com.braintribe.model.generic.annotation.meta.PositionalArguments;
import com.braintribe.model.generic.annotation.meta.Description;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.generic.value.type.StringDescriptor;

/** An evaluation extension that is deliberately independent of Proventem. */
@PositionalArguments("name")
@Description("Creates a friendly greeting from a name. This evaluator is contributed by the demo module.")
public interface Greeting extends StringDescriptor {
    EntityType<Greeting> T = EntityTypes.T(Greeting.class);

    @Description("The name or expression whose value is inserted into the greeting.")
    String getName();
    void setName(String name);
}
