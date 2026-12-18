package dev.hiconic.explate.demo.model;

import java.util.Date;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.annotation.meta.Description;
import com.braintribe.model.generic.annotation.meta.Temporal;
import com.braintribe.model.generic.annotation.meta.TemporalType;
import com.braintribe.model.generic.annotation.meta.TimeZoneless;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

@Description("A travel itinerary showing all six combinations of calendar precision and locality.")
public interface TravelItinerary extends GenericEntity {
    EntityType<TravelItinerary> T = EntityTypes.T(TravelItinerary.class);

    String getDestination();
    void setDestination(String destination);

    @Description("The travel day on a local calendar, independent of any time zone.")
    @Temporal(TemporalType.DATE) @TimeZoneless
    Date getTravelDay();
    void setTravelDay(Date value);

    @Description("The boarding time on a local clock.")
    @Temporal(TemporalType.TIME) @TimeZoneless
    Date getBoardingTime();
    void setBoardingTime(Date value);

    @Description("The scheduled local departure date and time.")
    @Temporal(TemporalType.TIMESTAMP) @TimeZoneless
    Date getDepartureLocal();
    void setDepartureLocal(Date value);

    @Description("The booking deadline as a date interpreted in the itinerary zone.")
    @Temporal(TemporalType.DATE)
    Date getBookingDeadline();
    void setBookingDeadline(Date value);

    @Description("The daily check-in cutoff as a time interpreted in the itinerary zone.")
    @Temporal(TemporalType.TIME)
    Date getCheckInCutoff();
    void setCheckInCutoff(Date value);

    @Description("The publication date and time of this itinerary in the itinerary zone.")
    @Temporal(TemporalType.TIMESTAMP)
    Date getPublishedAt();
    void setPublishedAt(Date value);
}
