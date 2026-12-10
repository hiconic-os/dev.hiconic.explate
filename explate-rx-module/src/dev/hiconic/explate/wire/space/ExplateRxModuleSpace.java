package dev.hiconic.explate.wire.space;

import com.braintribe.wire.api.annotation.Managed;

import dev.hiconic.explate.api.ExplateContract;
import dev.hiconic.explate.api.ExplateRegistry;
import dev.hiconic.explate.model.api.ExplateRequest;
import dev.hiconic.explate.processing.ExplateProcessor;
import hiconic.rx.module.api.service.ServiceDomainConfigurations;
import hiconic.rx.module.api.wire.RxModuleContract;

@Managed
public class ExplateRxModuleSpace implements RxModuleContract, ExplateContract {
    public static final String DOMAIN = "explate";

    @Override
    public void configureServiceDomains(ServiceDomainConfigurations configurations) {
        var domain = configurations.byId(DOMAIN);
        domain.setDisplayName("Explate");
        domain.bindRequest(ExplateRequest.T, this::processor);
    }

    @Override
    @Managed
    public ExplateRegistry registry() {
        return new ExplateRegistry();
    }

    @Managed
    private ExplateProcessor processor() {
        return new ExplateProcessor(registry());
    }
}
