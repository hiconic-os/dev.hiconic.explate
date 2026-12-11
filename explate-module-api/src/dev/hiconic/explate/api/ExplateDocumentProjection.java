package dev.hiconic.explate.api;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.gm.model.reason.Maybe;

/** A use-case-specific document renderer. The guide owns transport; the contributor owns projection. */
@FunctionalInterface
public interface ExplateDocumentProjection {
    Maybe<byte[]> renderPdf(byte[] docx, GenericEntity exampleInput) throws Exception;
}
