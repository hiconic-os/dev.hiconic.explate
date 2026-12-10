package dev.hiconic.explate.demo.model;

import com.braintribe.model.generic.annotation.meta.Description;
import com.braintribe.model.generic.base.EnumBase;
import com.braintribe.model.generic.reflection.EnumType;
import com.braintribe.model.generic.reflection.EnumTypes;

@Description("The lifecycle state of an example order.")
public enum OrderStatus implements EnumBase<OrderStatus> {
    @Description("The order is being prepared and can still be changed.")
    DRAFT,
    @Description("The order has been accepted for processing.")
    CONFIRMED;

    public static final EnumType T = EnumTypes.T(OrderStatus.class);

    @Override
    public EnumType type() { return T; }
}
