package dev.hiconic.explate.demo.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.generic.annotation.meta.Description;
import com.braintribe.model.resource.Resource;

@Description("A purchase order with a customer and multiple lines. Use it to explore nested paths and loops.")
public interface Order extends GenericEntity {
    EntityType<Order> T = EntityTypes.T(Order.class);

    String getNumber();
    void setNumber(String number);

    OrderStatus getStatus();
    void setStatus(OrderStatus status);

    @Description("The person who placed the order. The customer's address is another navigation step.")
    Customer getCustomer();
    void setCustomer(Customer customer);

    @Description("Line items to render with a for-each instruction.")
    java.util.List<OrderLine> getLines();
    void setLines(java.util.List<OrderLine> lines);

    @Description("Unit prices indexed by product name; use a two-variable foreach to visit keys and values.")
    java.util.Map<String, java.math.BigDecimal> getPrices();
    void setPrices(java.util.Map<String, java.math.BigDecimal> prices);

    java.math.BigDecimal getTotal();
    void setTotal(java.math.BigDecimal total);

    @Description("A small logo resource; in a browser template, input.logo.dataUrl() waits for its bytes.")
    Resource getLogo();
    void setLogo(Resource logo);

}
