package dev.hiconic.explate.demo.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface OrderLine extends GenericEntity {
    EntityType<OrderLine> T = EntityTypes.T(OrderLine.class);

    String getProduct();
    void setProduct(String product);

    Integer getQuantity();
    void setQuantity(Integer quantity);

    java.math.BigDecimal getUnitPrice();
    void setUnitPrice(java.math.BigDecimal unitPrice);

}
