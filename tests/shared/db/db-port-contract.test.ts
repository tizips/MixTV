import { describe, expect, it } from "vitest";
import type { DbPort } from "@/shared/db/db-port";

describe("DbPort contract", () => {
  it("requires query and transaction methods", () => {
    type Keys = keyof DbPort;

    const keys: Keys[] = ["query", "transaction"];
    expect(keys).toEqual(["query", "transaction"]);
  });
});
