package dev.hiconic.explate.model;

import com.braintribe.model.generic.GenericEntity;
import com.braintribe.model.generic.reflection.EntityType;
import com.braintribe.model.generic.reflection.EntityTypes;

/** Downloadable offline snapshot; the archive is a transport for the normal case phases. */
public interface ExplateArchive extends GenericEntity {
    EntityType<ExplateArchive> T = EntityTypes.T(ExplateArchive.class);

    String getFileName();
    void setFileName(String fileName);

    String getZipBase64();
    void setZipBase64(String zipBase64);
}
