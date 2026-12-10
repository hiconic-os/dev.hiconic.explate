package dev.hiconic.explate.demo.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface Address extends GenericEntity {
    EntityType<Address> T = EntityTypes.T(Address.class);

    String getStreet();
    void setStreet(String street);

    String getCity();
    void setCity(String city);

    String getCountry();
    void setCountry(String country);

}
