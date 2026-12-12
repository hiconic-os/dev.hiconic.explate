package dev.hiconic.explate.processing;

import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;

import com.braintribe.codec.marshaller.json.JsonStreamMarshaller;
import com.braintribe.gm.model.reason.Maybe;
import com.braintribe.gm.model.reason.Reason;
import com.braintribe.gm.model.reason.Reasons;
import com.braintribe.gm.model.reason.UnsatisfiedMaybeTunneling;
import com.braintribe.gm.model.reason.essential.InternalError;
import com.braintribe.gm.model.reason.essential.InvalidArgument;
import com.braintribe.gm.model.reason.essential.NotFound;
import com.braintribe.gm.model.reason.essential.ParseError;
import com.braintribe.logging.Logger;
import com.braintribe.model.generic.GMF;
import com.braintribe.model.generic.reflection.CollectionType;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EnumType;
import com.braintribe.model.generic.reflection.GenericModelType;
import com.braintribe.model.generic.reflection.MapType;
import com.braintribe.model.generic.annotation.meta.PositionalArguments;
import com.braintribe.model.meta.data.prompt.Description;
import com.braintribe.model.meta.data.prompt.Temporal;
import com.braintribe.model.meta.data.prompt.TimeZoneless;
import com.braintribe.model.meta.data.constraint.Mandatory;
import com.braintribe.model.processing.meta.cmd.CmdResolver;
import com.braintribe.model.processing.meta.oracle.EntityTypeOracle;
import com.braintribe.model.processing.meta.oracle.EnumTypeOracle;
import com.braintribe.model.processing.meta.oracle.ModelOracle;
import com.braintribe.model.processing.service.api.ServiceRequestContext;
import com.braintribe.model.processing.service.impl.AbstractDispatchingServiceProcessor;
import com.braintribe.model.processing.service.impl.DispatchConfiguration;

import dev.hiconic.explate.api.ExplateRegistry;
import dev.hiconic.explate.api.ExplateFunctionHelp;
import dev.hiconic.explate.api.ExplateUseCaseDefinition;
import dev.hiconic.explate.model.ExplateCatalog;
import dev.hiconic.explate.model.ExplateDocumentResult;
import dev.hiconic.explate.model.ExplateEnumConstant;
import dev.hiconic.explate.model.ExplateFunction;
import dev.hiconic.explate.model.ExplateFunctions;
import dev.hiconic.explate.model.ExplateHtmlResult;
import dev.hiconic.explate.model.ExplateProperty;
import dev.hiconic.explate.model.ExplateType;
import dev.hiconic.explate.model.ExplateTemplateParseError;
import dev.hiconic.explate.model.ExplateUseCase;
import dev.hiconic.explate.model.api.EvaluateExplateHtml;
import dev.hiconic.explate.model.api.ValidateExplateHtml;
import dev.hiconic.explate.model.api.EvaluateExplateDocument;
import dev.hiconic.explate.model.api.ExplateRequest;
import dev.hiconic.explate.model.api.GetExplateCatalog;
import dev.hiconic.explate.model.api.GetExplateFunctions;
import dev.hiconic.explate.model.api.GetExplateType;
import dev.hiconic.template.api.Template;
import dev.hiconic.template.model.core.TemplateNode;
import dev.hiconic.template.model.core.instr.BlockInstructionNode;
import dev.hiconic.template.model.core.instr.InstructionNode;
import dev.hiconic.template.model.parse.TemplateParseError;

/** Projects the registered, effective template configuration into a browsable catalog. */
public final class ExplateProcessor extends AbstractDispatchingServiceProcessor<ExplateRequest, Object> {
    private static final Logger logger = Logger.getLogger(ExplateProcessor.class);
    private static final int MAX_SOURCE_LENGTH = 100_000;
    private static final int MAX_DOCX_BYTES = 5_000_000;
    private final ExplateRegistry registry;

    public ExplateProcessor(ExplateRegistry registry) {
        this.registry = registry;
    }

    @Override
    protected void configureDispatching(DispatchConfiguration<ExplateRequest, Object> dispatching) {
        dispatching.register(GetExplateCatalog.T, this::catalog);
        dispatching.register(GetExplateType.T, this::type);
        dispatching.register(GetExplateFunctions.T, this::functions);
        dispatching.register(EvaluateExplateHtml.T, this::evaluate);
        dispatching.register(ValidateExplateHtml.T, this::validate);
        dispatching.register(EvaluateExplateDocument.T, this::evaluateDocument);
    }

    private ExplateCatalog catalog(ServiceRequestContext context, GetExplateCatalog request) {
        ExplateCatalog catalog = ExplateCatalog.T.create();
        catalog.setUseCases(registry.all().stream().map(this::summarize).toList());
        catalog.setDocuments(List.of());
        return catalog;
    }

    private ExplateUseCase summarize(ExplateUseCaseDefinition definition) {
        ExplateUseCase result = ExplateUseCase.T.create();
        result.setUseCaseId(definition.id());
        result.setName(definition.name());
        result.setDescription(definition.description());
        result.setTranslations(definition.translations());
        result.setIcon(definition.icon());
        result.setInputModel(definition.inputCmdResolver().getModelOracle().getGmMetaModel().getName());
        result.setInputType(definition.inputType().getTypeSignature());
        result.setInstructionModel(definition.instructionCmdResolver().getModelOracle().getGmMetaModel().getName());
        result.setProjectionType(definition.projectionType());
        result.setDocumentPreviewAvailable(registry.documentProjection(definition.id()) != null);
        result.setExampleTemplate(definition.exampleTemplate());
        result.setExampleInput(new JsonStreamMarshaller().encode(definition.exampleInput().get()));
        var defaults = definition.templateFactory().evaluationDefaults();
        result.setDefaultLocale(defaults.getLocale());
        result.setDefaultZoneId(defaults.getZoneId());
        result.setDefaultDatePattern(defaults.getDatePattern());
        result.setDefaultNumberPattern(defaults.getNumberPattern());
        return result;
    }

    private ExplateType type(ServiceRequestContext context, GetExplateType request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        String signature = request.getTypeSignature();
        ModelOracle oracle = definition.inputCmdResolver().getModelOracle();
        if (signature == null || oracle.findGmType(signature) == null)
            throw notFound("Type is not part of this use case input model: " + signature);
        GenericModelType reflected = GMF.getTypeReflection().findType(signature);
        if (reflected == null)
            throw notFound("Unknown reflected type: " + signature);

        ExplateType result = ExplateType.T.create();
        result.setSignature(signature);
        result.setName(signature.substring(signature.lastIndexOf('.') + 1));
        result.setKind(reflected instanceof EntityType<?> ? "entity" : reflected instanceof EnumType<?> ? "enum" :
                reflected instanceof CollectionType ? "collection" : "scalar");
        result.setProperties(List.of());
        result.setEnumConstants(List.of());

        if (reflected instanceof EntityType<?> entity) {
            EntityTypeOracle typeOracle = oracle.findEntityTypeOracle(signature);
            CmdResolver cmd = definition.inputCmdResolver();
            result.setDescription(description(cmd.getMetaData().entityType(entity).meta(Description.T).exclusive()));
            result.setProperties(typeOracle.getProperties().asPropertyOracles()
                    .filter(property -> !List.of("id", "globalId", "partition").contains(property.getName()))
                    .map(property -> {
                        ExplateProperty p = ExplateProperty.T.create();
                        p.setName(property.getName());
                        p.setDeclaringType(property.asGmProperty().getDeclaringType().getTypeSignature());
                        p.setTypeSignature(property.asGmProperty().getType().getTypeSignature());
                        p.setKind("property");
                        p.setDescription(description(cmd.getMetaData().entityType(entity)
                                .property(property.asGmProperty()).meta(Description.T).exclusive()));
                        var propertyMd = cmd.getMetaData().entityType(entity).property(property.asGmProperty());
                        p.setMandatory(propertyMd.is(Mandatory.T));
                        p.setTimeZoneless(propertyMd.is(TimeZoneless.T));
                        Temporal temporal = propertyMd.meta(Temporal.T).exclusive();
                        if (temporal != null)
                            p.setTemporalType(temporal.getTemporalType().name());
                        return p;
                    }).sorted(Comparator.comparing(ExplateProperty::getName)).toList());
        } else if (reflected instanceof EnumType<?> enumType) {
            EnumTypeOracle typeOracle = oracle.findEnumTypeOracle(signature);
            CmdResolver cmd = definition.inputCmdResolver();
            result.setDescription(description(cmd.getMetaData().enumType(enumType).meta(Description.T).exclusive()));
            result.setEnumConstants(typeOracle.getConstants().asGmEnumConstants().map(constant -> {
                ExplateEnumConstant value = ExplateEnumConstant.T.create();
                value.setName(constant.getName());
                value.setDescription(description(cmd.getMetaData().enumConstant(constant).meta(Description.T).exclusive()));
                return value;
            }).toList());
        } else if (reflected instanceof MapType map) {
            result.setKeyType(map.getKeyType().getTypeSignature());
            result.setValueType(map.getValueType().getTypeSignature());
        } else if (reflected instanceof CollectionType collection) {
            result.setElementType(collection.getCollectionElementType().getTypeSignature());
        }
        return result;
    }

    private ExplateFunctions functions(ServiceRequestContext context, GetExplateFunctions request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        var experts = definition.templateFactory().withRootType(definition.inputType()).registry();
        List<ExplateFunction> result = new ArrayList<>();

        for (EntityType<?> descriptor : experts.valueDescriptorTypes())
            result.add(function(descriptor, "function", definition));

        ModelOracle instructionOracle = definition.instructionCmdResolver().getModelOracle();
        instructionOracle.getTypes().onlyEntities().asTypes().forEach(type -> {
            if (type instanceof EntityType<?> entity && InstructionNode.T.isAssignableFrom(entity)
                    && experts.findEvaluator(entity) != null)
                result.add(function(entity, "instruction", definition));
        });
        result.sort(Comparator.comparing(ExplateFunction::getName));
        ExplateFunctions functions = ExplateFunctions.T.create();
        functions.setFunctions(result);
        return functions;
    }

    private ExplateFunction function(EntityType<?> type, String kind, ExplateUseCaseDefinition definition) {
        CmdResolver instructionCmdResolver = definition.instructionCmdResolver();
        ExplateFunction result = ExplateFunction.T.create();
        String name = kebab(type.getShortName());
        result.setName(name);
        result.setKind(kind);
        result.setEscapeSymbol(kind.equals("instruction") ? "%" : "$");
        result.setTypeSignature(type.getTypeSignature());
        ExplateFunctionHelp help = definition.functionHelp().get(type.getTypeSignature());
        if (help != null) {
            result.setGuide(help.explanation());
        }
        result.setExampleTemplate(help != null && help.exampleTemplate() != null
                ? help.exampleTemplate() : CoreFunctionExamples.example(kind, name));
        ModelOracle model = instructionCmdResolver.getModelOracle();
        if (model.findGmType(type.getTypeSignature()) != null) {
            result.setDescription(description(instructionCmdResolver.getMetaData().entityType(type)
                    .meta(Description.T).exclusive()));
        }
        PositionalArguments positional = type.getJavaType().getAnnotation(PositionalArguments.class);
        String arguments = positional == null ? "" : java.util.Arrays.stream(positional.value())
                .map(argument -> " <" + argument + ">").collect(Collectors.joining());
        boolean block = BlockInstructionNode.T.isAssignableFrom(type);
        result.setExampleSyntax(kind.equals("instruction")
                ? "%(" + name + arguments + ")" + (block ? "…%(end)" : "")
                : "${(" + name + arguments + ")}");
        result.setArguments(type.getProperties().stream().filter(property -> property.getDeclaringType() == type)
                .map(property -> {
                    ExplateProperty argument = ExplateProperty.T.create();
                    argument.setName(property.getName());
                    argument.setDeclaringType(property.getDeclaringType().getTypeSignature());
                    argument.setTypeSignature(property.getType().getTypeSignature());
                    argument.setKind("argument");
                    if (model.findGmType(type.getTypeSignature()) != null)
                        argument.setDescription(description(instructionCmdResolver.getMetaData().entityType(type)
                                .property(property).meta(Description.T).exclusive()));
                    return argument;
                }).sorted(Comparator.comparing(ExplateProperty::getName)).toList());
        return result;
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private Boolean validate(ServiceRequestContext context, ValidateExplateHtml request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        String source = request.getSource();
        if (source == null || source.length() > MAX_SOURCE_LENGTH)
            throw invalid("HTML template source must be present and at most " + MAX_SOURCE_LENGTH + " characters");
        try {
            Maybe<Template<Object>> parsed = (Maybe) definition.templateFactory().withRootType(definition.inputType())
                    .parse(HtmlWysiwygTemplate.expand(source));
            if (parsed.isUnsatisfied())
                throw new UnsatisfiedMaybeTunneling(parseFailure(parsed.whyUnsatisfied()).asMaybe());
            return true;
        } catch (UnsatisfiedMaybeTunneling e) {
            throw e;
        } catch (IllegalArgumentException e) {
            throw invalid("Invalid structural HTML template: " + e.getMessage());
        } catch (RuntimeException e) {
            throw new UnsatisfiedMaybeTunneling(InternalError.createTraceback(
                    InternalError.from(e, "Template validation failed"), "Template validation failed", logger::error).asMaybe());
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private ExplateHtmlResult evaluate(ServiceRequestContext context, EvaluateExplateHtml request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        String source = request.getSource();
        if (source == null || source.length() > MAX_SOURCE_LENGTH)
            throw invalid("HTML template source must be present and at most " + MAX_SOURCE_LENGTH + " characters");
        try {
            Maybe<Template<Object>> parsed = (Maybe) definition.templateFactory().withRootType(definition.inputType())
                    .parse(HtmlWysiwygTemplate.expand(source));
            if (parsed.isUnsatisfied())
                throw new UnsatisfiedMaybeTunneling(parseFailure(parsed.whyUnsatisfied()).asMaybe());
            Template<Object> template = UnsatisfiedMaybeTunneling.getOrTunnel(parsed);
            ExplateHtmlResult result = ExplateHtmlResult.T.create();
            result.setGeneratedHtml(template.evaluateToString(definition.exampleInput().get()));
            return result;
        } catch (UnsatisfiedMaybeTunneling e) {
            throw e;
        } catch (IllegalArgumentException e) {
            throw invalid("Invalid template value or format: " + e.getMessage());
        } catch (RuntimeException e) {
            throw new UnsatisfiedMaybeTunneling(InternalError.createTraceback(
                    InternalError.from(e, "Template evaluation failed"), "Template evaluation failed", logger::error).asMaybe());
        }
    }

    private ExplateDocumentResult evaluateDocument(ServiceRequestContext context, EvaluateExplateDocument request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        var projection = registry.documentProjection(definition.id());
        if (projection == null) throw invalid("This use case has no document projection: " + definition.id());
        String encoded = request.getDocxBase64();
        if (encoded == null || encoded.isBlank() || encoded.length() > ((MAX_DOCX_BYTES + 2) / 3) * 4 + 8)
            throw invalid("DOCX source must be present and at most " + MAX_DOCX_BYTES + " bytes");
        byte[] source;
        try { source = Base64.getDecoder().decode(encoded); }
        catch (IllegalArgumentException e) { throw invalid("DOCX source is not valid base64"); }
        if (source.length > MAX_DOCX_BYTES || source.length < 4 || source[0] != 'P' || source[1] != 'K')
            throw invalid("DOCX source must be a ZIP-based Word document smaller than " + MAX_DOCX_BYTES + " bytes");
        try {
            Maybe<byte[]> rendered = projection.renderPdf(source, definition.exampleInput().get());
            if (rendered.isUnsatisfied()) throw new UnsatisfiedMaybeTunneling(parseFailure(rendered.whyUnsatisfied()).asMaybe());
            ExplateDocumentResult result = ExplateDocumentResult.T.create();
            result.setPdfBase64(Base64.getEncoder().encodeToString(rendered.get()));
            return result;
        } catch (UnsatisfiedMaybeTunneling e) {
            throw e;
        } catch (IllegalArgumentException e) {
            throw invalid("Invalid Word template: " + e.getMessage());
        } catch (Exception e) {
            throw new UnsatisfiedMaybeTunneling(InternalError.createTraceback(
                    InternalError.from(e, "Word template evaluation failed"), "Word template evaluation failed", logger::error).asMaybe());
        }
    }

    private static ParseError parseFailure(Reason cause) {
        if (cause instanceof TemplateParseError templateError) {
            ExplateTemplateParseError projected = ExplateTemplateParseError.T.create();
            projected.setText(explain(templateError));
            if (templateError.getRange() != null) {
                projected.setStartOffset(templateError.getRange().getStart().getOffset());
                projected.setEndOffset(templateError.getRange().getEnd().getOffset());
            }
            projected.setFragment(templateError.getFragment());
            return projected;
        }
        ParseError result = ParseError.create(cause.getText());
        for (Reason child : cause.getReasons()) {
            result.getReasons().add(parseFailure(child));
        }
        return result;
    }

    private static String explain(Reason reason) {
        String base = reason.getText() == null ? "Invalid template" : reason.getText();
        String details = reason.getReasons().stream().map(ExplateProcessor::explain)
                .collect(Collectors.joining("; "));
        return details.isEmpty() ? base : base + ": " + details;
    }

    private ExplateUseCaseDefinition requireCase(String id) {
        ExplateUseCaseDefinition definition = id == null ? null : registry.find(id);
        if (definition == null) throw notFound("Unknown Explate use case: " + id);
        return definition;
    }

    private static UnsatisfiedMaybeTunneling notFound(String message) {
        return new UnsatisfiedMaybeTunneling(Reasons.build(NotFound.T).text(message).toMaybe());
    }

    private static UnsatisfiedMaybeTunneling invalid(String message) {
        return new UnsatisfiedMaybeTunneling(Reasons.build(InvalidArgument.T).text(message).toMaybe());
    }

    private static String description(Description metadata) {
        return metadata == null || metadata.getDescription() == null ? null : metadata.getDescription().value();
    }

    private static String kebab(String name) {
        return name.replaceAll("([a-z0-9])([A-Z])", "$1-$2").toLowerCase(Locale.ROOT);
    }
}
