import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { ValidateFunction } from "ajv";

// Under ESM the CJS default exports can arrive wrapped in `{ default }`, depending on the loader.
type AjvConstructor = typeof Ajv2020;
const Ajv = (Ajv2020 as unknown as { default?: AjvConstructor }).default ?? Ajv2020;
const applyFormats = (addFormats as unknown as { default?: typeof addFormats }).default ?? addFormats;

/** The contract document, read relative to this file so the CLI works from any cwd. */
export const SCHEMA_PATH = fileURLToPath(new URL("../../chat-turn.openapi.json", import.meta.url));

export interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string; description: string };
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, unknown> };
}

export const contractDocument = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as OpenApiDocument;

/** The schema version from `info.version`, printed by the CLI. */
export const SCHEMA_VERSION = contractDocument.info.version;

const SCHEMA_KEY = "chat-turn";

const ajv = new Ajv({ strict: false, allErrors: true });
applyFormats(ajv);
ajv.addSchema(contractDocument, SCHEMA_KEY);

/** Ajv validator for `components.schemas[name]`. Throws when the name is not in the document. */
export function validatorFor(name: string): ValidateFunction {
  const validate = ajv.getSchema(`${SCHEMA_KEY}#/components/schemas/${name}`);
  if (!validate) throw new Error(`contract schema not found: ${name}`);
  return validate;
}

export interface ValidationResult {
  valid: boolean;
  /** Readable error text when invalid; empty when valid. */
  errors: string;
}

/** Validates a value against `components.schemas[name]` and returns a readable result. */
export function validate(name: string, value: unknown): ValidationResult {
  const check = validatorFor(name);
  if (check(value)) return { valid: true, errors: "" };
  const errors = (check.errors ?? [])
    .map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`)
    .join("; ");
  return { valid: false, errors };
}
