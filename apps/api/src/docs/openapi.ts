import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

export function loadOpenApi(): Record<string, unknown> {
  const file = path.resolve(__dirname, "openapi.yaml");
  return YAML.parse(fs.readFileSync(file, "utf8"));
}
