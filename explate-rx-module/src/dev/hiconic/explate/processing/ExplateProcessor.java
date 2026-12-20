package dev.hiconic.explate.processing;

import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.ArrayDeque;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Collection;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import java.util.stream.Collectors;

import com.braintribe.codec.marshaller.json.JsonStreamMarshaller;
import com.braintribe.gm.model.reason.Maybe;
import com.braintribe.gm.model.reason.Reason;
import com.braintribe.gm.model.reason.Reasons;
import com.braintribe.gm.model.reason.UnsatisfiedMaybeTunneling;
import com.braintribe.gm.model.reason.ReasonException;
import com.braintribe.gm.model.reason.essential.InternalError;
import com.braintribe.gm.model.reason.essential.InvalidArgument;
import com.braintribe.gm.model.reason.essential.NotFound;
import com.braintribe.gm.model.reason.essential.ParseError;
import com.braintribe.logging.Logger;
import com.braintribe.model.generic.GMF;
import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.Property;
import com.braintribe.model.resource.Resource;
import com.braintribe.model.generic.reflection.CollectionType;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EnumType;
import com.braintribe.model.generic.reflection.GenericModelType;
import com.braintribe.model.generic.reflection.MapType;
import com.braintribe.model.generic.annotation.meta.PositionalArguments;
import com.braintribe.model.generic.annotation.meta.Alias;
import com.braintribe.model.meta.data.prompt.Description;
import com.braintribe.model.meta.data.prompt.Temporal;
import com.braintribe.model.meta.data.prompt.TimeZoneless;
import com.braintribe.model.meta.data.constraint.Mandatory;
import com.braintribe.model.processing.meta.cmd.CmdResolver;
import com.braintribe.model.processing.meta.oracle.EntityTypeOracle;
import com.braintribe.model.processing.meta.oracle.EnumTypeOracle;
import com.braintribe.model.processing.meta.oracle.ModelOracle;
import com.braintribe.model.util.meta.NewMetaModelGeneration;
import com.braintribe.model.processing.service.api.ServiceRequestContext;
import com.braintribe.model.processing.service.impl.AbstractDispatchingServiceProcessor;
import com.braintribe.model.processing.service.impl.DispatchConfiguration;

import dev.hiconic.explate.api.ExplateRegistry;
import dev.hiconic.explate.api.ExplateFunctionHelp;
import dev.hiconic.explate.api.ExplateUseCaseDefinition;
import dev.hiconic.explate.model.ExplateCatalog;
import dev.hiconic.explate.model.ExplateCaseEnvelope;
import dev.hiconic.explate.model.ExplateResourceEntry;
import dev.hiconic.explate.model.ExplateArchive;
import dev.hiconic.explate.model.ExplateDocumentResult;
import dev.hiconic.explate.model.ExplateEnumConstant;
import dev.hiconic.explate.model.ExplateFunction;
import dev.hiconic.explate.model.ExplateFunctions;
import dev.hiconic.explate.model.ExplateHtmlResult;
import dev.hiconic.explate.model.ExplateModels;
import dev.hiconic.explate.model.ExplateProperty;
import dev.hiconic.explate.model.ExplateType;
import dev.hiconic.explate.model.ExplateTemplateParseError;
import dev.hiconic.explate.model.ExplateUseCase;
import dev.hiconic.explate.model.api.EvaluateExplateHtml;
import dev.hiconic.explate.model.api.ValidateExplateHtml;
import dev.hiconic.explate.model.api.EvaluateExplateDocument;
import dev.hiconic.explate.model.api.ExplateRequest;
import dev.hiconic.explate.model.api.GetExplateCatalog;
import dev.hiconic.explate.model.api.GetExplateCaseEnvelope;
import dev.hiconic.explate.model.api.GetExplateCaseResource;
import dev.hiconic.explate.model.api.GetExplateArchive;
import dev.hiconic.explate.model.api.GetExplateModels;
import dev.hiconic.explate.model.api.GetExplateFunctions;
import dev.hiconic.explate.model.api.GetExplateType;
import dev.hiconic.template.api.Template;
import dev.hiconic.template.api.MemberFunctionBinding;
import dev.hiconic.template.api.MemberFunctionTypes;
import dev.hiconic.template.model.core.MemberTypePattern;
import dev.hiconic.template.api.TemplateSyntaxDialect;
import dev.hiconic.template.api.OperatorForm;
import dev.hiconic.template.api.StandardOperatorForms;
import dev.hiconic.template.impl.parser.StandardExpressionFormSemantics;
import dev.hiconic.template.model.core.ExpressionBindingDefinition;
import dev.hiconic.template.model.core.ExpressionFormDefinition;
import dev.hiconic.template.model.core.DirectiveFormDefinition;
import dev.hiconic.template.impl.parser.StandardDirectiveForms;
import dev.hiconic.template.model.core.TemplateNode;
import dev.hiconic.template.model.core.instr.BlockInstructionNode;
import dev.hiconic.template.model.core.instr.InstructionNode;
import dev.hiconic.template.model.core.vd.ControlFlowExpression;
import dev.hiconic.template.model.core.vd.StringUnaryOperation;
import dev.hiconic.template.model.core.vd.CollectionEdit;
import dev.hiconic.template.model.core.vd.ArithmeticOperation;
import dev.hiconic.template.model.core.vd.BinaryBooleanOperator;
import com.braintribe.model.generic.value.type.BooleanDescriptor;
import dev.hiconic.template.model.core.vd.TernaryConditional;
import dev.hiconic.template.model.core.vd.If;
import dev.hiconic.template.model.core.vd.Each;
import dev.hiconic.template.model.core.vd.EmitValue;
import dev.hiconic.template.model.core.vd.MapValue;
import dev.hiconic.template.model.core.vd.WhileValue;
import dev.hiconic.template.model.core.vd.RepeatValue;
import dev.hiconic.template.model.core.vd.SwitchValue;
import dev.hiconic.template.model.core.vd.LoopBreak;
import dev.hiconic.template.model.core.vd.LoopContinue;
import dev.hiconic.template.model.core.vd.AppendValue;
import dev.hiconic.template.model.core.vd.InsertValue;
import dev.hiconic.template.model.core.vd.AddToSet;
import dev.hiconic.template.model.core.vd.PutValue;
import dev.hiconic.template.model.core.vd.RemoveValue;
import dev.hiconic.template.model.core.vd.RemoveAtValue;
import dev.hiconic.template.model.core.vd.ExpressionBlock;
import dev.hiconic.template.model.core.vd.Bind;
import dev.hiconic.template.model.core.vd.Assign;
import dev.hiconic.template.model.parse.TemplateParseError;

/** Projects the registered, effective template configuration into a browsable catalog. */
public final class ExplateProcessor extends AbstractDispatchingServiceProcessor<ExplateRequest, Object> {
    private static final Logger logger = Logger.getLogger(ExplateProcessor.class);
    private static final int MAX_SOURCE_LENGTH = 100_000;
    private static final int MAX_DOCX_BYTES = 5_000_000;
    private static final java.util.Map<String, ExpressionFormDefinition> expressionForms =
            StandardExpressionFormSemantics.standardDefinitions().stream()
                    .collect(Collectors.toMap(ExpressionFormDefinition::getDescriptorType, form -> form, (first, second) -> first));
    private static final java.util.Map<String, DirectiveFormDefinition> directiveForms =
            StandardDirectiveForms.definitions().stream().filter(form -> form.getDescriptorType() != null)
                    .collect(Collectors.toMap(DirectiveFormDefinition::getDescriptorType, form -> form,
                            (first, second) -> first));
    private final ExplateRegistry registry;
    private final java.util.concurrent.ConcurrentMap<String, ExplateModels> modelSnapshots = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentMap<String, ExplateCaseEnvelope> caseSnapshots = new java.util.concurrent.ConcurrentHashMap<>();

    public ExplateProcessor(ExplateRegistry registry) {
        this.registry = registry;
    }

    @Override
    protected void configureDispatching(DispatchConfiguration<ExplateRequest, Object> dispatching) {
        dispatching.register(GetExplateCatalog.T, this::catalog);
        dispatching.register(GetExplateCaseEnvelope.T, this::caseEnvelope);
        dispatching.register(GetExplateCaseResource.T, this::caseResource);
        dispatching.register(GetExplateArchive.T, this::archive);
        dispatching.register(GetExplateModels.T, this::models);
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

    private ExplateModels models(ServiceRequestContext context, GetExplateModels request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        return modelSnapshots.computeIfAbsent(definition.id(), ignored -> buildModels(definition));
    }

    private ExplateModels buildModels(ExplateUseCaseDefinition definition) {
        ExplateModels result = ExplateModels.T.create();
        // Only publish the type graph. The original models can contain unrelated application metadata;
        // documentation metadata is projected explicitly by GetExplateType.
        result.setInputModel(new NewMetaModelGeneration().buildMetaModel("explate:" + definition.id() + "-input",
                definition.inputCmdResolver().getModelOracle().getTypes().asTypes().toList()));
        result.setInstructionModel(new NewMetaModelGeneration().buildMetaModel("explate:" + definition.id() + "-instructions",
                definition.instructionCmdResolver().getModelOracle().getTypes().asTypes().toList()));
        return result;
    }

    private ExplateCaseEnvelope caseEnvelope(ServiceRequestContext context, GetExplateCaseEnvelope request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        return caseSnapshots.computeIfAbsent(definition.id(), ignored -> buildCaseEnvelope(context, definition));
    }

    private ExplateCaseEnvelope buildCaseEnvelope(ServiceRequestContext context, ExplateUseCaseDefinition definition) {
        ExplateCaseEnvelope result = ExplateCaseEnvelope.T.create();
        result.setUseCase(summarize(definition));
        GenericEntity input = definition.exampleInput().get();
        result.setExampleInput(input);
        GetExplateFunctions getFunctions = GetExplateFunctions.T.create();
        getFunctions.setUseCaseId(definition.id());
        result.setFunctions(functions(context, getFunctions));
        List<Resource> resources = new ArrayList<>();
        collectResources(input, new IdentityHashMap<>(), resources);
        List<ExplateResourceEntry> index = new ArrayList<>();
        for (int i = 0; i < resources.size(); i++) {
            Resource resource = resources.get(i);
            ExplateResourceEntry entry = ExplateResourceEntry.T.create();
            entry.setKey("r" + (i + 1) + "-" + safeResourceName(resource.getName()));
            entry.setResource(resource);
            index.add(entry);
        }
        result.setResources(index);
        return result;
    }

    private Resource caseResource(ServiceRequestContext context, GetExplateCaseResource request) {
        GetExplateCaseEnvelope envelopeRequest = GetExplateCaseEnvelope.T.create();
        envelopeRequest.setUseCaseId(request.getUseCaseId());
        ExplateCaseEnvelope envelope = caseEnvelope(context, envelopeRequest);
        Resource source = envelope.getResources().stream().filter(entry -> entry.getKey().equals(request.getKey()))
                .map(ExplateResourceEntry::getResource).findFirst()
                .orElseThrow(() -> notFound("Unknown Explate resource key: " + request.getKey()));
        Resource response = Resource.createTransient(source::openStream);
        response.setName(source.getName());
        response.setMimeType(source.getMimeType());
        response.setFileSize(source.getFileSize());
        return response;
    }

    private static String safeResourceName(String name) {
        String safe = name == null ? "resource" : name.replaceAll("[^A-Za-z0-9._-]", "-");
        return safe.isBlank() || safe.equals(".") || safe.equals("..") ? "resource" : safe;
    }

    private static void collectResources(Object value, IdentityHashMap<Object, Boolean> visited, List<Resource> result) {
        if (value == null || visited.put(value, Boolean.TRUE) != null) return;
        if (value instanceof Resource resource) { result.add(resource); return; }
        if (value instanceof GenericEntity entity) {
            for (Property property : entity.entityType().getProperties())
                collectResources(property.get(entity), visited, result);
        } else if (value instanceof Map<?, ?> map) {
            map.forEach((key, item) -> { collectResources(key, visited, result); collectResources(item, visited, result); });
        } else if (value instanceof Collection<?> collection) {
            collection.forEach(item -> collectResources(item, visited, result));
        }
    }

    private ExplateArchive archive(ServiceRequestContext context, GetExplateArchive request) {
        List<String> ids = request.getUseCaseIds() == null || request.getUseCaseIds().isEmpty()
                ? registry.all().stream().map(ExplateUseCaseDefinition::id).toList()
                : request.getUseCaseIds().stream().distinct().toList();
        if (ids.isEmpty()) throw notFound("No Explate use cases are registered");
        JsonStreamMarshaller json = new JsonStreamMarshaller();
        try (ByteArrayOutputStream bytes = new ByteArrayOutputStream(); ZipOutputStream zip = new ZipOutputStream(bytes, StandardCharsets.UTF_8)) {
            String manifest = "{\"formatVersion\":2,\"caseIds\":[" + ids.stream().map(id -> "\"" + id + "\"")
                    .collect(Collectors.joining(",")) + "]}";
            archiveEntry(zip, "manifest.json", manifest);
            for (String id : ids) {
                ExplateUseCaseDefinition definition = requireCase(id);
                String prefix = "cases/" + id + "/";
                GetExplateModels getModels = GetExplateModels.T.create(); getModels.setUseCaseId(id);
                ExplateModels models = models(context, getModels);
                archiveEntry(zip, prefix + "models/input.json", json.encode(models.getInputModel()));
                archiveEntry(zip, prefix + "models/instructions.json", json.encode(models.getInstructionModel()));
                GetExplateCaseEnvelope getEnvelope = GetExplateCaseEnvelope.T.create(); getEnvelope.setUseCaseId(id);
                ExplateCaseEnvelope envelope = caseEnvelope(context, getEnvelope);
                archiveEntry(zip, prefix + "envelope.json", json.encode(envelope));
                for (ExplateResourceEntry entry : envelope.getResources()) {
                    zip.putNextEntry(new ZipEntry(prefix + "resources/" + entry.getKey()));
                    try (var stream = entry.getResource().openStream()) { stream.transferTo(zip); }
                    zip.closeEntry();
                }
                archiveEntry(zip, prefix + "definition.json", json.encode(envelope.getUseCase()));
                archiveEntry(zip, prefix + "types.json", json.encode(archiveTypes(context, definition)));
            }
            zip.finish();
            ExplateArchive result = ExplateArchive.T.create();
            result.setFileName(ids.size() == 1 ? "explate-" + ids.getFirst() + ".zip" : "explate-cases.zip");
            result.setZipBase64(Base64.getEncoder().encodeToString(bytes.toByteArray()));
            return result;
        } catch (IOException e) {
            throw new IllegalStateException("Could not build Explate archive", e);
        }
    }

    private List<ExplateType> archiveTypes(ServiceRequestContext context, ExplateUseCaseDefinition definition) {
        Set<String> seen = new LinkedHashSet<>();
        ArrayDeque<String> pending = new ArrayDeque<>();
        pending.add(definition.inputType().getTypeSignature());
        definition.inputCmdResolver().getModelOracle().getTypes().asGmTypes()
                .forEach(type -> pending.add(type.getTypeSignature()));
        definition.instructionCmdResolver().getModelOracle().getTypes().asGmTypes()
                .forEach(type -> pending.add(type.getTypeSignature()));
        pending.addAll(List.of("string", "integer", "long", "float", "double", "decimal", "boolean", "date",
                "list<object>", "set<object>", "map<object,object>"));
        List<ExplateType> result = new ArrayList<>();
        while (!pending.isEmpty() && seen.size() < 1500) {
            String signature = pending.removeFirst();
            if (!seen.add(signature)) continue;
            GetExplateType getType = GetExplateType.T.create();
            getType.setUseCaseId(definition.id()); getType.setTypeSignature(signature);
            try {
                ExplateType projected = type(context, getType);
                result.add(projected);
                projected.getProperties().forEach(property -> pending.add(property.getTypeSignature()));
            } catch (ReasonException ignored) {
                // A referenced type outside the case model is not browsable in this case either.
            }
        }
        return result;
    }

    private static void archiveEntry(ZipOutputStream zip, String path, String content) throws IOException {
        zip.putNextEntry(new ZipEntry(path));
        zip.write(content.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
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
        result.setVisualExampleTemplate(definition.visualExampleTemplate());
        result.setSyntaxDialect(definition.templateFactory().syntaxDialect().name().toLowerCase(Locale.ROOT));
        result.setExampleInput(new JsonStreamMarshaller().encode(definition.exampleInput().get()));
        var defaults = definition.templateFactory().evaluationDefaults();
        result.setDefaultLocale(defaults.getLocale());
        result.setDefaultZoneId(defaults.getZoneId());
        result.setDefaultDatePattern(defaults.getDatePattern());
        result.setDefaultTemporalDatePattern(defaults.getTemporalDatePattern());
        result.setDefaultTemporalTimePattern(defaults.getTemporalTimePattern());
        result.setDefaultTemporalDateTimePattern(defaults.getTemporalDateTimePattern());
        result.setDefaultNumberPattern(defaults.getNumberPattern());
        return result;
    }

    private ExplateType type(ServiceRequestContext context, GetExplateType request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        String signature = request.getTypeSignature();
        ModelOracle inputOracle = definition.inputCmdResolver().getModelOracle();
        ModelOracle expertOracle = definition.instructionCmdResolver().getModelOracle();
        boolean inInput = signature != null && inputOracle.findGmType(signature) != null;
        boolean inExpert = signature != null && expertOracle.findGmType(signature) != null;
        if (signature == null || (!inInput && !inExpert && !isBuiltInShape(signature)))
            throw notFound("Type is not part of this use case's input or expert model: " + signature);
        GenericModelType reflected = GMF.getTypeReflection().findType(signature);
        if (reflected == null)
            throw notFound("Unknown reflected type: " + signature);

        // A shared type has one identity. Input metadata wins when both model spaces contribute it;
        // an expert-only type receives the metadata from the expert model.
        ModelOracle oracle = inInput ? inputOracle : expertOracle;
        CmdResolver typeCmdResolver = inInput ? definition.inputCmdResolver() : definition.instructionCmdResolver();

        ExplateType result = ExplateType.T.create();
        result.setSignature(signature);
        result.setName(signature.substring(signature.lastIndexOf('.') + 1));
        result.setKind(reflected instanceof EntityType<?> ? "entity" : reflected instanceof EnumType<?> ? "enum" :
                reflected instanceof CollectionType ? "collection" : "scalar");
        result.setProperties(List.of());
        result.setEnumConstants(List.of());
		var experts = definition.templateFactory().withRootType(definition.inputType()).registry();
		result.setMemberFunctions(definition.templateFactory().syntaxDialect() == TemplateSyntaxDialect.MODERN ? experts.memberFunctions().stream()
				.filter(binding -> MemberFunctionTypes.bind(binding.definition().getReceiverType(), reflected) != null)
				.map(binding -> memberFunction(binding, reflected)).toList() : List.of());

        if (reflected instanceof EntityType<?> entity) {
            EntityTypeOracle typeOracle = oracle.findEntityTypeOracle(signature);
            CmdResolver cmd = typeCmdResolver;
            if (typeOracle != null) {
            result.setDescription(description(cmd.getMetaData().entityType(entity).meta(Description.T).exclusive()));
            result.setProperties(typeOracle.getProperties().asPropertyOracles()
                    .filter(property -> !List.of("id", "globalId", "partition").contains(property.getName()))
                    .map(property -> {
                        ExplateProperty p = ExplateProperty.T.create();
                        p.setName(property.getName());
                        p.setDeclaringType(property.asGmProperty().getDeclaringType().getTypeSignature());
                        var propertyMd = cmd.getMetaData().entityType(entity).property(property.asGmProperty());
                        var storageType = entity.findProperty(property.getName()).getType();
                        var templateType = dev.hiconic.template.impl.TemplateTemporalProjection.effectiveType(storageType, propertyMd);
                        p.setTypeSignature(templateType.getTypeSignature());
                        if (templateType != storageType) p.setStorageTypeSignature(storageType.getTypeSignature());
                        p.setKind("property");
                        p.setDescription(description(cmd.getMetaData().entityType(entity)
                                .property(property.asGmProperty()).meta(Description.T).exclusive()));
                        p.setMandatory(propertyMd.is(Mandatory.T));
                        p.setTimeZoneless(propertyMd.is(TimeZoneless.T));
                        Temporal temporal = propertyMd.meta(Temporal.T).exclusive();
                        if (temporal != null)
                            p.setTemporalType(temporal.getTemporalType().name());
                        return p;
                    }).sorted(Comparator.comparing(ExplateProperty::getName)).toList());
            }
        } else if (reflected instanceof EnumType<?> enumType) {
            EnumTypeOracle typeOracle = oracle.findEnumTypeOracle(signature);
            CmdResolver cmd = typeCmdResolver;
            if (typeOracle != null) {
                result.setDescription(description(cmd.getMetaData().enumType(enumType).meta(Description.T).exclusive()));
                result.setEnumConstants(typeOracle.getConstants().asGmEnumConstants().map(constant -> {
                    ExplateEnumConstant value = ExplateEnumConstant.T.create();
                    value.setName(constant.getName());
                    value.setDescription(description(cmd.getMetaData().enumConstant(constant).meta(Description.T).exclusive()));
                    return value;
                }).toList());
            }
        } else if (reflected instanceof MapType map) {
            result.setKeyType(map.getKeyType().getTypeSignature());
            result.setValueType(map.getValueType().getTypeSignature());
        } else if (reflected instanceof CollectionType collection) {
            result.setElementType(collection.getCollectionElementType().getTypeSignature());
        }
        return result;
    }

    private static boolean isBuiltInShape(String signature) {
		GenericModelType type = GMF.getTypeReflection().findType(signature);
		return type != null && (type instanceof CollectionType || type instanceof MapType
				|| java.util.Set.of("string", "integer", "long", "float", "double", "decimal", "boolean", "date", "object")
						.contains(type.getTypeSignature()));
	}

	private static String memberPattern(MemberTypePattern pattern) {
		if (pattern == null) return "object";
		return switch (pattern.getKind()) {
			case "exact", "variable" -> pattern.getName();
			case "number" -> "number";
			case "list", "set" -> pattern.getKind() + "<" + memberPattern(pattern.getArguments().getFirst()) + ">";
			case "map" -> "map<" + memberPattern(pattern.getArguments().get(0)) + ", "
					+ memberPattern(pattern.getArguments().get(1)) + ">";
			default -> pattern.getKind();
		};
	}

	private static ExplateFunction memberFunction(MemberFunctionBinding binding, GenericModelType receiver) {
		var definition = binding.definition();
		var variables = receiver == null ? java.util.Map.<String, GenericModelType>of()
				: MemberFunctionTypes.bind(definition.getReceiverType(), receiver);
		GenericModelType resultType = MemberFunctionTypes.resolve(definition.getResultType(), variables);
		ExplateFunction result = ExplateFunction.T.create();
		result.setKind("member"); result.setName(definition.getName());
		result.setTypeSignature(definition.getFunctionId());
		result.setInvocationType(definition.getInvocationType());
		result.setReceiverType(receiver == null ? memberPattern(definition.getReceiverType()) : receiver.getTypeSignature());
		result.setResultType(resultType == null ? memberPattern(definition.getResultType()) : resultType.getTypeSignature());
		result.setOperatorSymbol(definition.getOperator());
		result.setDescription(definition.getDescription());
		result.setImplementationSource(definition.getSource());
		List<String> categories = memberCategories(definition);
		result.setCategory(categories.getFirst());
		result.setCategories(categories);
		result.setAliases(List.of()); result.setPositionalArguments(definition.getParameters().stream().map(p -> p.getName()).toList());
		result.setArguments(definition.getParameters().stream().map(parameter -> {
			ExplateProperty argument = ExplateProperty.T.create(); argument.setName(parameter.getName());
			GenericModelType type = MemberFunctionTypes.resolve(parameter.getType(), variables);
			argument.setTypeSignature(type == null ? memberPattern(parameter.getType()) : type.getTypeSignature());
			return argument;
		}).toList());
		String arguments = definition.getParameters().stream().map(p -> "<" + p.getName() + ">").collect(Collectors.joining(", "));
		result.setExampleSyntax("<receiver>." + definition.getName() + "(" + arguments + ")");
		return result;
	}

	private static List<String> memberCategories(dev.hiconic.template.model.core.MemberFunctionDefinition definition) {
		String id = definition.getFunctionId();
		String name = definition.getName();
		java.util.LinkedHashSet<String> categories = new java.util.LinkedHashSet<>();
		if (id != null && (id.startsWith("date.") || id.startsWith("temporal."))) {
			categories.add("dateTime");
			if ("format".equals(name)) categories.add("formatting");
		} else if (id != null && id.startsWith("string.")) {
			categories.add(name != null && name.endsWith("Esc") ? "escaping" : "textOperations");
		} else if (id != null && id.startsWith("number.")) {
			categories.add("format".equals(name) ? "formatting" : "arithmetic");
		} else if (id != null && (id.startsWith("list.") || id.startsWith("set.") || id.startsWith("map."))) {
			categories.add("collections");
			categories.add(definition.getWritesReceiver() ? "collectionEdit" : "collectionRead");
		} else if (id != null && id.startsWith("resource.")) {
			categories.add("resources");
		} else {
			categories.add("other");
		}
		if (definition.getOperator() != null) categories.add("operators");
		return List.copyOf(categories);
	}

    private static boolean hiddenGlobalConversion(EntityType<?> descriptor) {
        return descriptor == dev.hiconic.template.model.core.output.HtmlEsc.T
                || descriptor == dev.hiconic.template.model.core.output.XmlEsc.T
                || descriptor == dev.hiconic.template.model.core.output.JsonEsc.T
                || descriptor == dev.hiconic.template.model.core.output.CssEsc.T
                || descriptor == dev.hiconic.template.model.core.output.JavaStrEsc.T
                || descriptor == dev.hiconic.template.model.core.output.JsStrEsc.T
                || descriptor == dev.hiconic.template.model.core.output.UrlEsc.T
                || descriptor == dev.hiconic.template.model.core.output.NoEsc.T
                || descriptor == dev.hiconic.template.model.core.output.FormatDate.T
                || descriptor == dev.hiconic.template.model.core.output.FormatNumber.T;
    }

    private ExplateFunctions functions(ServiceRequestContext context, GetExplateFunctions request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        var experts = definition.templateFactory().withRootType(definition.inputType()).registry();
        boolean modern = definition.templateFactory().syntaxDialect() == TemplateSyntaxDialect.MODERN;
        List<ExplateFunction> result = new ArrayList<>();

        for (EntityType<?> descriptor : experts.valueDescriptorTypes()) {
			if (modern && (hiddenGlobalConversion(descriptor)
					|| dev.hiconic.template.impl.StandardMemberFunctions.supersedesGlobal(descriptor)
					|| descriptor == dev.hiconic.template.model.core.vd.Assign.T
					|| descriptor == Bind.T)) continue;
            if ((modern && descriptor == TernaryConditional.T) || (!modern && descriptor == If.T)) continue;
            result.add(function(descriptor, "function", definition));
        }

        for (var binding : experts.expressionForms()) {
            EntityType<?> descriptor = experts.valueDescriptorTypes().stream()
                    .filter(type -> type.getTypeSignature().equals(binding.definition().getDescriptorType()))
                    .findFirst().orElse(null);
            if (descriptor != null && descriptor != If.T && (!modern || descriptor != TernaryConditional.T)
                    && (!modern || !hiddenGlobalConversion(descriptor))
                    && (!modern || !dev.hiconic.template.impl.StandardMemberFunctions.supersedesGlobal(descriptor))
                    && (!modern || descriptor != dev.hiconic.template.model.core.vd.Assign.T)
                    && (!modern || descriptor != Bind.T))
                result.add(function(descriptor, "function", definition, binding.definition(), null));
        }

        if (modern) for (var form : StandardExpressionFormSemantics.standardDefinitions()) {
            if (!form.getDescriptorType().equals(Bind.T.getTypeSignature())) continue;
            result.add(function(Bind.T, "declaration", definition, form, null));
        }

        if (modern && experts.valueDescriptorTypes().contains(TernaryConditional.T))
            result.add(conditionalOperator(definition));
		if (modern) for (var binding : experts.memberFunctions()) result.add(memberFunction(binding, null));

        ModelOracle instructionOracle = definition.instructionCmdResolver().getModelOracle();
        java.util.List<DirectiveFormDefinition> directiveForms = new java.util.ArrayList<>(StandardDirectiveForms.definitions());
        directiveForms.addAll(experts.directiveForms());
        for (DirectiveFormDefinition form : directiveForms) {
            if (form.getDescriptorType() == null) continue;
            boolean modernDialect = definition.templateFactory().syntaxDialect() == TemplateSyntaxDialect.MODERN;
            if (modernDialect && (form.getName().equals("var") || form.getName().equals("for-each"))) continue;
            if (!modernDialect && (form.getName().equals("let") || form.getName().equals("const") || form.getName().equals("foreach"))) continue;
            var reflected = instructionOracle.findGmType(form.getDescriptorType());
            if (reflected == null) continue;
            EntityType<?> type = com.braintribe.model.generic.GMF.getTypeReflection().getType(form.getDescriptorType());
            if (experts.findEvaluator(type) != null
                    && (definition.templateFactory().syntaxDialect() != TemplateSyntaxDialect.MODERN || isTemplateInstruction(type)))
                result.add(function(type, "instruction", definition, null, form));
        }
        // Prefer the registered form over a second catalog entry for the same modeled instruction.
        java.util.Map<String, ExplateFunction> unique = new java.util.LinkedHashMap<>();
        result.forEach(item -> unique.put(item.getKind() + ":" + item.getTypeSignature() + ":" + item.getName()
                + ":" + item.getOperatorSymbol(), item));
        java.util.List<ExplateFunction> deduplicated = new java.util.ArrayList<>(unique.values());
		var portable = experts.plateScriptImplementations().stream()
				.filter(implementation -> implementation.source() != null)
				.collect(Collectors.toMap(implementation -> implementation.invocationType().getTypeSignature(),
						implementation -> implementation.source(), (first, second) -> second));
		deduplicated.forEach(item -> {
			if (item.getImplementationSource() == null)
				item.setImplementationSource(portable.get(item.getTypeSignature()));
		});
        deduplicated.sort(Comparator.comparing(ExplateFunction::getName));
        ExplateFunctions functions = ExplateFunctions.T.create();
        functions.setFunctions(deduplicated);
        return functions;
    }

    private ExplateFunction function(EntityType<?> type, String kind, ExplateUseCaseDefinition definition) {
        return function(type, kind, definition, null, null);
    }

    private ExplateFunction conditionalOperator(ExplateUseCaseDefinition definition) {
        ExplateFunction result = function(TernaryConditional.T, "function", definition);
        result.setOperatorSymbol("?:");
        result.setCategories(functionCategories("function", result.getCategory(), "if", "?:"));
        result.setName("condition");
        result.setExampleSyntax("${<condition> ? <thenValue> : <elseValue>}");
        result.setExampleTemplate("<p>${8 > 5 ? \"above\" : \"below\"}</p>");
        result.setSyntaxGraph(CoreSyntaxGraphs.operatorGraph(StandardOperatorForms.bySymbol("?:")));
        result.setSyntaxGraphOrigin("configured");
        return result;
    }

    private static boolean isTemplateInstruction(EntityType<?> type) {
        // These effects are available as ordinary expressions in the modern language. Keep their
        // evaluators for existing templates, but do not advertise two ways to mutate a collection.
        if (!type.getTypeSignature().startsWith("dev.hiconic.template.model.core.instr.")) return true;
        return !java.util.Set.of("Set", "Append", "Insert", "Add", "Put", "Remove", "RemoveAt")
                .contains(type.getShortName());
    }

    private static String camel(String name) {
        StringBuilder result = new StringBuilder();
        boolean capitalize = false;
        for (char c : name.toCharArray()) {
            if (c == '-') capitalize = true;
            else { result.append(capitalize ? Character.toUpperCase(c) : c); capitalize = false; }
        }
        return result.toString();
    }

    private static String modernSyntax(String kind, String name, String arguments, boolean block) {
        if (kind.equals("declaration"))
            return name + " <name> = <expression>";
        String positional = java.util.regex.Pattern.compile("<([^>]+)>").matcher(arguments).results()
                .map(match -> "<" + match.group(1) + ">").collect(Collectors.joining(", "));
        if (kind.equals("instruction")) {
            String signature = switch (name) {
                case "var" -> "<name>, <type>, value: <expression>";
                case "forEachEntry" -> "<map>, key: <name>, value: <name>";
				case "foreach", "forEach" -> "const <item> of <collection>";
                case "declareInstruction" -> "<name>, {<parameter> <type>}";
                case "renderTemplate" -> "<templateName>, <input>";
                case "switch" -> "<expression>";
                case "break", "continue" -> "";
                default -> positional.isEmpty() ? "<arguments>" : positional;
            };
            if (name.equals("let") || name.equals("const"))
                return "%(" + name + " <name> = <expression>)\n%(" + name
                        + " <name>: <type> = <expression>)";
            return "%(" + name + "(" + signature + "))" + (block ? " <templateContent> %(end)" : "");
        }
        return switch (name) {
            case "block" -> "${<statement>; <expression>}";
            case "let" -> "${let <name> = <expression>; <expression>}";
            case "if" -> "%{ if (<condition>) { <then statements>; } else { <else statements>; } }";
            case "foreach", "forEach" -> "%{ foreach (const <item> of <collection>) { <statement>; } }";
            default -> "${" + camel(name) + "(" + (positional.isEmpty() ? "<arguments>" : positional) + ")}";
        };
    }

    private ExplateFunction function(EntityType<?> type, String kind, ExplateUseCaseDefinition definition,
            ExpressionFormDefinition overrideForm, DirectiveFormDefinition overrideDirectiveForm) {
        CmdResolver instructionCmdResolver = definition.instructionCmdResolver();
        ExplateFunction result = ExplateFunction.T.create();
        ExpressionFormDefinition form = overrideForm != null ? overrideForm
                : kind.equals("function") ? expressionForms.get(type.getTypeSignature()) : null;
        DirectiveFormDefinition directiveForm = overrideDirectiveForm != null ? overrideDirectiveForm : kind.equals("instruction")
                ? directiveForms.get(type.getTypeSignature()) : null;
        boolean modern = definition.templateFactory().syntaxDialect() == TemplateSyntaxDialect.MODERN;
        String name = form != null ? form.getName() : directiveForm != null ? directiveForm.getName()
                : type == TernaryConditional.T || type == If.T ? "if" : type == Each.T ? "for-each" : type == MapValue.T ? "map"
                : type == EmitValue.T ? "emit"
                : type == WhileValue.T ? "while" : type == RepeatValue.T ? "repeat"
                : type == SwitchValue.T ? "switch"
                : type == LoopBreak.T ? "break" : type == LoopContinue.T ? "continue"
                : type == AppendValue.T ? "append" : type == InsertValue.T ? "insert"
                : type == AddToSet.T ? "add-to-set" : type == PutValue.T ? "put"
                : type == RemoveValue.T ? "remove" : type == RemoveAtValue.T ? "remove-at"
                : type == ExpressionBlock.T ? "block" : type == Bind.T ? "let"
                : type == Assign.T ? "set" : modern
                        ? dev.hiconic.template.impl.parser.TemplateTypeNameResolver.toLowerCamelCase(type.getShortName())
                        : kebab(type.getShortName());
        if (modern && kind.equals("function") && type == If.T) name = "if";
        if (modern) name = type == Each.T || type == dev.hiconic.template.model.core.instr.ForEach.T ? "foreach" : camel(name);
        result.setName(name);
        String catalogName = name;
        result.setKind(kind);
        result.setOperatorSymbol(CoreSyntaxGraphs.operatorSymbol(kind, name, modern));
        result.setCategory(functionCategory(type, kind));
        result.setCategories(functionCategories(kind, result.getCategory(), name, result.getOperatorSymbol()));
        result.setAliases(overrideForm != null || overrideDirectiveForm != null || type == If.T ? java.util.List.of()
                : java.util.Arrays.stream(type.getJavaType().getAnnotationsByType(Alias.class))
                        .map(Alias::value).filter(alias -> !alias.equals(catalogName))
                        .filter(alias -> !modern || !alias.matches("[a-z][a-z0-9]*(?:-[a-z0-9]+)+"))
                        .toList());
        result.setEscapeSymbol(kind.equals("instruction") ? "%" : "$");
        result.setTypeSignature(type.getTypeSignature());
        result.setInvocationType(type.getTypeSignature());
        if (form != null) {
            result.setOpensScope(form.getOpensScope());
            result.setAllowsDeclarations(form.getAllowsDeclarations());
            result.setAllowsBreak(form.getAllowsBreak());
            result.setAllowsContinue(form.getAllowsContinue());
            ExpressionBindingDefinition binding = form.getBinding();
            if (binding != null) {
                result.setBindingNameArgument(binding.getNameArgument());
                result.setBindingSourceArgument(binding.getSourceArgument());
                result.setBindingBodyArgument(binding.getBodyArgument());
                result.setBindingProjection(binding.getTypeProjection());
                result.setBindingLifetime(binding.getLifetime());
            }
        }
        if (directiveForm != null) {
            result.setBlockStart(directiveForm.getBlockStart());
            ExpressionBindingDefinition binding = directiveForm.getBinding();
            if (binding != null) {
                result.setBindingNameArgument(binding.getNameArgument());
                result.setBindingSourceArgument(binding.getSourceArgument());
                result.setBindingProjection(binding.getTypeProjection());
                result.setBindingLifetime(binding.getLifetime());
            }
        }
        ExplateFunctionHelp help = definition.functionHelp().get(type.getTypeSignature());
        if (help != null) {
            result.setGuide(help.explanation());
        }
        result.setExampleTemplate(help != null && help.exampleTemplate() != null
                ? help.exampleTemplate() : modern ? CoreFunctionExamples.modernExample(kind, name)
                        : CoreFunctionExamples.example(kind, name));
        if (modern && kind.equals("function") && type == If.T && help == null)
            result.setExampleTemplate("%{ if (8 > 5) { emit(\"above\"); } else { emit(\"below\"); } }");
        ModelOracle model = instructionCmdResolver.getModelOracle();
        if (model.findGmType(type.getTypeSignature()) != null) {
            result.setDescription(description(instructionCmdResolver.getMetaData().entityType(type)
                    .meta(Description.T).exclusive()));
        }
        if (result.getDescription() == null) result.setDescription(type == MapValue.T
                ? "Transforms each element of an iterable with the body expression and returns a list of the results."
                : CoreFunctionExamples.escapeDescription(name));
        if (kind.equals("declaration"))
            result.setDescription(name.equals("const") ? "Defines an immutable local binding."
                    : "Defines a mutable local binding.");
        PositionalArguments positional = type.getJavaType().getAnnotation(PositionalArguments.class);
        result.setPositionalArguments(positional == null ? java.util.List.of() : java.util.List.of(positional.value()));
        java.util.Set<String> positionalNames = positional == null ? java.util.Set.of() : java.util.Set.of(positional.value());
        String arguments = positional == null ? "" : java.util.Arrays.stream(positional.value())
                .map(argument -> " <" + argument + ">").collect(Collectors.joining());
        boolean block = BlockInstructionNode.T.isAssignableFrom(type);
        String classicSyntax = type == ExpressionBlock.T ? "${((expression) (expression))}"
                : type == Bind.T ? "${((let name value) name)}"
                : type == Each.T ? "${(for-each collection element expression)}"
                : type == MapValue.T ? "${(map collection element expression)}"
                : type == EmitValue.T ? "${(emit expression)}"
                : type == WhileValue.T ? "${(while condition expression)}"
                : type == RepeatValue.T ? "${(repeat count expression [index: name])}"
                : type == SwitchValue.T ? "${(switch value (case match expression) (default expression))}"
                : type == LoopBreak.T ? "${((let n 0) (repeat count ((set n (+ n 1)) (if condition (break) n))) n)}"
                : type == LoopContinue.T ? "${((let n 0) (repeat count ((set n (+ n 1)) (if condition (continue) n))) n)}"
                : type == AppendValue.T ? "${(append target value)}"
                : type == InsertValue.T ? "${(insert target index value)}"
                : type == AddToSet.T ? "${(add-to-set target value)}"
                : type == PutValue.T ? "${(put target key value)}"
                : type == RemoveValue.T ? "${(remove target value)}"
                : type == RemoveAtValue.T ? "${(remove-at target index)}"
                : kind.equals("instruction")
                ? "%(" + name + arguments + ")" + (block ? "…%(end)" : "")
                : "${(" + name + arguments + ")}";
        result.setExampleSyntax(modern ? modernSyntax(kind, name, arguments, block) : classicSyntax);
        var callArgumentNames = kind.equals("declaration") ? java.util.List.<String>of() : type.getProperties().stream()
                .filter(property -> property.getDeclaringType() == type || positionalNames.contains(property.getName())
                        || (CollectionEdit.T.isAssignableFrom(type) && property.getDeclaringType() == CollectionEdit.T
                                && collectionArgument(type, property.getName())))
                .map(Property::getName).toList();
        result.setArguments(type.getProperties().stream().filter(property -> !java.util.Set.of("id", "globalId", "partition").contains(property.getName()))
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
        boolean hasArguments = !result.getPositionalArguments().isEmpty() || !callArgumentNames.isEmpty();
        var configuredSyntax = help == null ? null : help.syntaxGraph();
        if (configuredSyntax == null)
            configuredSyntax = CoreSyntaxGraphs.configured(kind, name, modern);
        result.setSyntaxGraphOrigin(configuredSyntax == null ? "shared" : "configured");
        result.setSyntaxGraph(configuredSyntax != null ? configuredSyntax
                : CoreSyntaxGraphs.regularCall(kind, name, modern, hasArguments, block));
        result.setArgumentGraph(CoreSyntaxGraphs.arguments(result.getPositionalArguments(), callArgumentNames));
        return result;
    }

    private static boolean collectionArgument(EntityType<?> type, String property) {
        if (property.equals("target")) return true;
        if (property.equals("index")) return type == InsertValue.T || type == RemoveAtValue.T;
        if (property.equals("key")) return type == PutValue.T;
        return property.equals("value") && type != RemoveAtValue.T;
    }

    private static String functionCategory(EntityType<?> type, String kind) {
        if (StringUnaryOperation.T.isAssignableFrom(type)) return "escaping";
        if (type == TernaryConditional.T || type == If.T || type == SwitchValue.T) return "conditions";
        if (type == Each.T || type == WhileValue.T || type == RepeatValue.T
                || type == LoopBreak.T || type == LoopContinue.T) return "loops";
        if (type == MapValue.T || CollectionEdit.T.isAssignableFrom(type)) return "collections";
        if (type == EmitValue.T) return "output";
        if (ControlFlowExpression.T.isAssignableFrom(type)) return "control";
        if (ArithmeticOperation.T.isAssignableFrom(type)) return "arithmetic";
        if (BinaryBooleanOperator.T.isAssignableFrom(type)) return "comparisons";
        if (BooleanDescriptor.T.isAssignableFrom(type)) return "logic";
        String name = type.getShortName().toLowerCase(Locale.ROOT);
        if (name.contains("foreach") || name.equals("repeat") || name.equals("while")) return "loops";
        if (name.equals("if") || name.equals("switch") || name.equals("when")) return "conditions";
        if (name.contains("add") || name.contains("remove") || name.contains("insert")
                || name.contains("put") || name.equals("size")) return "collections";
        return kind.equals("instruction") ? "template" : "other";
    }

    private static java.util.List<String> functionCategories(String kind, String primary, String name, String operatorSymbol) {
        java.util.List<String> categories = new java.util.ArrayList<>();
        categories.add(primary);
        if (!kind.equals("function")) return categories;
        var forms = operatorSymbol == null ? java.util.List.<OperatorForm>of() : StandardOperatorForms.all().stream()
                .filter(form -> form.function().equals(name) && form.symbol().equals(operatorSymbol)).toList();
        if (!forms.isEmpty()) {
            categories.add("operators");
            for (OperatorForm form : forms) {
                String arity = switch (form.arity()) {
                    case UNARY -> "unaryOperators";
                    case BINARY -> "binaryOperators";
                    case TERNARY -> "ternaryOperators";
                };
                if (!categories.contains(arity)) categories.add(arity);
            }
        }
        return categories;
    }

    private TemplateSyntaxDialect syntaxDialect(String value, ExplateUseCaseDefinition definition) {
        if (value == null || value.isBlank()) return definition.templateFactory().syntaxDialect();
        if ("classic".equals(value)) return TemplateSyntaxDialect.CLASSIC;
        if ("modern".equals(value)) return TemplateSyntaxDialect.MODERN;
        throw invalid("Unknown template syntax dialect: " + value);
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private Boolean validate(ServiceRequestContext context, ValidateExplateHtml request) {
        ExplateUseCaseDefinition definition = requireCase(request.getUseCaseId());
        String source = request.getSource();
        if (source == null || source.length() > MAX_SOURCE_LENGTH)
            throw invalid("HTML template source must be present and at most " + MAX_SOURCE_LENGTH + " characters");
        try {
            Maybe<Template<Object>> parsed = (Maybe) definition.templateFactory().syntaxDialect(syntaxDialect(request.getSyntaxDialect(), definition)).withRootType(definition.inputType())
                    .parseHtml(source);
            if (parsed.isUnsatisfied())
                throw new UnsatisfiedMaybeTunneling(parseFailure(parsed.whyUnsatisfied()).asMaybe());
            return true;
        } catch (UnsatisfiedMaybeTunneling e) {
            throw e;
        } catch (ReasonException e) {
            throw new UnsatisfiedMaybeTunneling(e.getReason().asMaybe());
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
            Maybe<Template<Object>> parsed = (Maybe) definition.templateFactory().syntaxDialect(syntaxDialect(request.getSyntaxDialect(), definition)).withRootType(definition.inputType())
                    .parseHtml(source);
            if (parsed.isUnsatisfied())
                throw new UnsatisfiedMaybeTunneling(parseFailure(parsed.whyUnsatisfied()).asMaybe());
            Template<Object> template = UnsatisfiedMaybeTunneling.getOrTunnel(parsed);
            ExplateHtmlResult result = ExplateHtmlResult.T.create();
            result.setGeneratedHtml(template.evaluateToString(definition.exampleInput().get()));
            return result;
        } catch (UnsatisfiedMaybeTunneling e) {
            throw e;
        } catch (ReasonException e) {
            throw new UnsatisfiedMaybeTunneling(e.getReason().asMaybe());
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
