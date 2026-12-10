package dev.hiconic.explate.web.wire.space;

import java.util.Set;

import com.braintribe.wire.api.annotation.Import;
import com.braintribe.wire.api.annotation.Managed;

import hiconic.rx.module.api.wire.RxModuleContract;
import hiconic.rx.web.server.api.WebAppNavigationEntry;
import hiconic.rx.web.server.api.WebServerContract;

@Managed
public class ExplateWebRxModuleSpace implements RxModuleContract {
    @Import private WebServerContract webServer;

    @Override
    public void onDeploy() {
        webServer.addWebAppRuntimeConfiguration("explate", java.util.Map::of);
        webServer.addWebAppNavigation(new WebAppNavigationEntry("explate", "Explate",
                "Explore modeled templates with the demo use case.", Set.of(), 120));
    }
}
