package dev.hiconic.explate.api;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** RX contributions populate this registry during startup. */
public final class ExplateRegistry {
    private final Map<String, ExplateUseCaseDefinition> useCases = new ConcurrentHashMap<>();

    public void register(ExplateUseCaseDefinition useCase) {
        if (useCases.putIfAbsent(useCase.id(), useCase) != null)
            throw new IllegalArgumentException("Duplicate Explate use case: " + useCase.id());
    }

    public ExplateUseCaseDefinition find(String id) {
        return useCases.get(id);
    }

    public List<ExplateUseCaseDefinition> all() {
        return useCases.values().stream().sorted((a, b) -> a.name().compareToIgnoreCase(b.name())).toList();
    }
}
