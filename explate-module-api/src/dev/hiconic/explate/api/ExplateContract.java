package dev.hiconic.explate.api;

import hiconic.rx.module.api.wire.RxExportContract;

/** An RX module can register a use case through this imported contract. */
public interface ExplateContract extends RxExportContract {
    ExplateRegistry registry();
}
