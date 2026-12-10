package dev.hiconic.explate.model.api;

import com.braintribe.model.generic.annotation.Abstract;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.service.api.AuthorizableRequest;

@Abstract
public interface ExplateRequest extends AuthorizableRequest {
    EntityType<ExplateRequest> T = EntityTypes.T(ExplateRequest.class);
}
