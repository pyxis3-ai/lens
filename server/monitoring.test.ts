import { expect, test } from "bun:test";
import { addClient, broadcast, removeClient } from "./monitoring";
test("a page that connects gets the latest message of every kind at once", () => {
  broadcast("pods", [{ name: "old" }]);
  broadcast("pods", [{ name: "a" }, { name: "b" }]);
  broadcast("system", { cpu: 1 });
  const got: any[] = [];
  const ws = { send: (m: string) => got.push(JSON.parse(m)) };
  addClient(ws);
  removeClient(ws);
  expect(got.map((m) => m.type).sort()).toEqual(["pods", "system"]);
  expect(got.find((m) => m.type === "pods").data).toHaveLength(2);
});
