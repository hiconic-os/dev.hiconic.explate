package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateUseCase extends GenericEntity {
    EntityType<ExplateUseCase> T = EntityTypes.T(ExplateUseCase.class);

    String getUseCaseId();
    void setUseCaseId(String useCaseId);

    String getName();
    void setName(String name);

    String getDescription();
    void setDescription(String description);

    java.util.List<ExplateLocalizedText> getTranslations();
    void setTranslations(java.util.List<ExplateLocalizedText> translations);

    String getIcon();
    void setIcon(String icon);

    String getInputModel();
    void setInputModel(String inputModel);

    String getInputType();
    void setInputType(String inputType);

    String getInstructionModel();
    void setInstructionModel(String instructionModel);

    String getProjectionType();
    void setProjectionType(String projectionType);

    boolean getDocumentPreviewAvailable();
    void setDocumentPreviewAvailable(boolean documentPreviewAvailable);

    String getExampleTemplate();
    void setExampleTemplate(String exampleTemplate);

    String getVisualExampleTemplate();
    void setVisualExampleTemplate(String visualExampleTemplate);

    String getSyntaxDialect();
    void setSyntaxDialect(String syntaxDialect);

    String getExampleInput();
    void setExampleInput(String exampleInput);

    String getDefaultLocale();
    void setDefaultLocale(String defaultLocale);

    String getDefaultZoneId();
    void setDefaultZoneId(String defaultZoneId);

    String getDefaultDatePattern();
    void setDefaultDatePattern(String defaultDatePattern);

    String getDefaultTemporalDatePattern();
    void setDefaultTemporalDatePattern(String pattern);
    String getDefaultTemporalTimePattern();
    void setDefaultTemporalTimePattern(String pattern);
    String getDefaultTemporalDateTimePattern();
    void setDefaultTemporalDateTimePattern(String pattern);

    String getDefaultNumberPattern();
    void setDefaultNumberPattern(String defaultNumberPattern);

}
