package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

public interface ExplateFunction extends GenericEntity {
    EntityType<ExplateFunction> T = EntityTypes.T(ExplateFunction.class);

    String getName();
    void setName(String name);

    /** Preferred operator notation when the selected dialect supports it. */
    String getOperatorSymbol();
    void setOperatorSymbol(String operatorSymbol);

    String getKind();
    void setKind(String kind);

    String getCategory();
    void setCategory(String category);

    /** Overlapping catalog facets, including operator shape where applicable. */
    java.util.List<String> getCategories();
    void setCategories(java.util.List<String> categories);

    java.util.List<String> getAliases();
    void setAliases(java.util.List<String> aliases);

    String getEscapeSymbol();
    void setEscapeSymbol(String escapeSymbol);

    String getTypeSignature();
    void setTypeSignature(String typeSignature);

    /** EntityType carrying the modeled invocation; distinct from a member function's catalog ID. */
    String getInvocationType();
    void setInvocationType(String invocationType);

    String getReceiverType();
    void setReceiverType(String receiverType);

    String getResultType();
    void setResultType(String resultType);

    /** Portable implementation, when registered as PlateScript source. */
    String getImplementationSource();
    void setImplementationSource(String implementationSource);

    String getDescription();
    void setDescription(String description);

    String getExampleSyntax();
    void setExampleSyntax(String exampleSyntax);

    String getGuide();
    void setGuide(String guide);

    String getExampleTemplate();
    void setExampleTemplate(String exampleTemplate);

    java.util.List<ExplateProperty> getArguments();
    void setArguments(java.util.List<ExplateProperty> arguments);

    /** Declared positional parameter order; named parameters remain available through arguments. */
    java.util.List<String> getPositionalArguments();
    void setPositionalArguments(java.util.List<String> positionalArguments);

    /** Optional configured topology for syntax that differs from a regular call. */
    ExplateSyntaxNode getSyntaxGraph();
    void setSyntaxGraph(ExplateSyntaxNode syntaxGraph);

    String getSyntaxGraphOrigin();
    void setSyntaxGraphOrigin(String syntaxGraphOrigin);

    ExplateSyntaxNode getArgumentGraph();
    void setArgumentGraph(ExplateSyntaxNode argumentGraph);

    boolean getOpensScope();
    void setOpensScope(boolean opensScope);
    boolean getBlockStart();
    void setBlockStart(boolean blockStart);
    boolean getAllowsDeclarations();
    void setAllowsDeclarations(boolean allowsDeclarations);
    boolean getAllowsBreak();
    void setAllowsBreak(boolean allowsBreak);
    boolean getAllowsContinue();
    void setAllowsContinue(boolean allowsContinue);
    Integer getBindingNameArgument();
    void setBindingNameArgument(Integer bindingNameArgument);
    Integer getBindingSourceArgument();
    void setBindingSourceArgument(Integer bindingSourceArgument);
    Integer getBindingBodyArgument();
    void setBindingBodyArgument(Integer bindingBodyArgument);
    String getBindingProjection();
    void setBindingProjection(String bindingProjection);
    String getBindingLifetime();
    void setBindingLifetime(String bindingLifetime);

}
