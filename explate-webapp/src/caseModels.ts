import { hc } from "@dev.hiconic/hc-js-base";
import type { ExplateModels } from "@dev.hiconic/explate_explate-api-model";

const deployed = new Set<string>();

function deploy(model: NonNullable<ExplateModels["inputModel"]>): Promise<void> {
  if (deployed.has(model.name)) return Promise.resolve();
  return new Promise((resolve, reject) => hc.getTypeReflection().deploy(model,
    hc.async.AsyncCallback.of(
      hc.util.consumer(() => { deployed.add(model.name); resolve(); }),
      hc.util.consumer((error: unknown) => reject(error)))));
}

/** Deploy a case's reflected types before decoding its typed definitions or example graph. */
export async function deployCaseModels(models: ExplateModels): Promise<void> {
  await deploy(models.inputModel);
  if (models.instructionModel.name !== models.inputModel.name) await deploy(models.instructionModel);
}
