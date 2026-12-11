package dev.hiconic.explate.api;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** RX contributions populate this registry during startup. */
public final class ExplateRegistry {
    private final Map<String, ExplateUseCaseDefinition> useCases = new ConcurrentHashMap<>();
    private final Map<String, ExplateDocumentProjection> documentProjections = new ConcurrentHashMap<>();

    public void register(ExplateUseCaseDefinition useCase) {
        if (useCases.putIfAbsent(useCase.id(), useCase) != null)
            throw new IllegalArgumentException("Duplicate Explate use case: " + useCase.id());
    }

    public ExplateUseCaseDefinition find(String id) {
        return useCases.get(id);
    }

    public void registerDocumentProjection(String useCaseId, ExplateDocumentProjection projection) {
        if (!useCases.containsKey(useCaseId)) throw new IllegalArgumentException("Unknown Explate use case: " + useCaseId);
        if (documentProjections.putIfAbsent(useCaseId, projection) != null)
            throw new IllegalArgumentException("Duplicate Explate document projection: " + useCaseId);
    }

    public ExplateDocumentProjection documentProjection(String useCaseId) {
        return documentProjections.get(useCaseId);
    }

    public List<ExplateUseCaseDefinition> all() {
        return useCases.values().stream().sorted((a, b) -> a.name().compareToIgnoreCase(b.name())).toList();
    }
}
