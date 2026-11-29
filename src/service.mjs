import nodeBuild from "@prisma/composer/node";
import { compute } from "@prisma/composer-prisma-cloud";
import { dataContract, postgres } from "@prisma/composer-prisma-cloud/orm";
import contractJson from "./prisma/contract.json" with { type: "json" };

export const data = dataContract(contractJson);

export default compute({
  name: "api",
  deps: { db: postgres(data) },
  build: nodeBuild({
    module: import.meta.url,
    dir: ".",
    entry: "./index.js",
    dependencies: "external",
  }),
});
