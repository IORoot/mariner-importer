/** The tables both Azure imports share, by Azure's own type names. */
import { expect, test } from "vitest";
import { KINDS } from "../src/azure/kinds.ts";
import { ARM_TYPES, kindOfArm, rankOf, TYPES } from "../src/azure/types.ts";

test("every type Terraform's names give can be had by Azure's too", () => {
  const byAzure = new Set(ARM_TYPES.values());
  // Function apps are sites, told apart by their `kind`.
  byAzure.add(kindOfArm("microsoft.web/sites", "functionapp,linux").type);
  expect([...new Set(TYPES.values())].filter((type) => !byAzure.has(type))).toEqual([]);
});

test("every type with a Mariner type has a command of its own", () => {
  const asked = new Set(["microsoft.resources/subscriptions/resourcegroups", "microsoft.resources/resourcegroups"]);
  // Subnets come with their networks.
  asked.add("microsoft.network/virtualnetworks/subnets");
  for (const kind of KINDS) for (const type of kind.types) asked.add(type);
  expect([...ARM_TYPES.keys()].filter((type) => !asked.has(type))).toEqual([]);
});

test("a type is found whatever its case, and a site by its kind", () => {
  expect(kindOfArm("Microsoft.Network/virtualNetworks")).toEqual({ is: "platform", type: "azure-vnet" });
  expect(kindOfArm("microsoft.compute/virtualmachines")).toEqual({ is: "object", type: "azure-vm" });
  expect(kindOfArm("microsoft.web/sites", "app,linux").type).toBe("azure-app-service");
  expect(kindOfArm("microsoft.web/sites", "functionapp,workflowapp").type).toBe("azure-logic-apps");
});

test.each([
  ["microsoft.dbformysql/servers", "MySQL server"],
  ["microsoft.datafactory/factories", "Data factory"],
  ["microsoft.communication/communicationservices", "Communicationservices"],
  ["microsoft.sql/servers/databases", "SQL servers databases"],
  ["Contoso.Things/widgets", "Contoso.things widgets"],
])("an unknown type is called something readable: %s", (type, name) => {
  expect(kindOfArm(type).product).toBe(name);
});

test("fittings are told apart from what is drawn, and application security groups from fittings", () => {
  for (const type of ["network/networkinterfaces", "network/publicipaddresses", "compute/virtualmachines/extensions"])
    expect(kindOfArm(`microsoft.${type}`).is, type).toBe("plumbing");
  expect(kindOfArm("microsoft.network/applicationsecuritygroups")).toMatchObject({ is: "object", type: "rectangle" });
  expect(kindOfArm("microsoft.dbformysql/flexibleservers")).toEqual({
    is: "object",
    type: "azure-mysql-flexible-server",
  });
});

test("products without a Mariner type still say which way they call", () => {
  expect(rankOf(kindOfArm("microsoft.datafactory/factories"))).toBe(1);
  expect(rankOf(kindOfArm("microsoft.dbformysql/flexibleservers"))).toBe(2);
});
