package dev.hiconic.explate.demo.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;
import com.braintribe.model.generic.annotation.meta.Description;

@Description("The recipient of an order; includes contact details and a nested address.")
public interface Customer extends GenericEntity {
    EntityType<Customer> T = EntityTypes.T(Customer.class);

    String getFirstName();
    void setFirstName(String firstName);

    String getLastName();
    void setLastName(String lastName);

    String getEmail();
    void setEmail(String email);

    Address getAddress();
    void setAddress(Address address);

}
