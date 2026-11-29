import { appRoot } from "@prisma/composer";
import { postgres } from "@prisma/composer-prisma-cloud/orm";
import service, { data } from "./src/service.mjs";

export default appRoot("different-brown-moose", ({ provision }) => {
  const db = provision(postgres({ name: "db", contract: data, config: "./prisma.config.ts" }));
  provision(service, { deps: { db } });
});
