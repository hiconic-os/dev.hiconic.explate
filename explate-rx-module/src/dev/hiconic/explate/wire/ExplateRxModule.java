package dev.hiconic.explate.wire;

import hiconic.rx.module.api.wire.RxModule;
import hiconic.rx.module.api.wire.Exports;
import dev.hiconic.explate.api.ExplateContract;
import dev.hiconic.explate.wire.space.ExplateRxModuleSpace;

public enum ExplateRxModule implements RxModule<ExplateRxModuleSpace> {
    INSTANCE;

    @Override
    public void bindExports(Exports exports) {
        exports.bind(ExplateContract.class, ExplateRxModuleSpace.class);
    }
}
