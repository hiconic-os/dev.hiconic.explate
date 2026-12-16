package dev.hiconic.explate.demo.model;

import com.braintribe.model.generic.annotation.meta.PositionalArguments;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import dev.hiconic.template.model.core.vd.MemberCall;

@PositionalArguments("receiver")
public interface OrderSummary extends MemberCall {
	EntityType<OrderSummary> T = EntityTypes.T(OrderSummary.class);
	Order getReceiver();
	void setReceiver(Order receiver);
}
