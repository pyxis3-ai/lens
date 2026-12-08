import { expect, test } from "bun:test";
import { addClient, broadcast, removeClient } from "./monitoring";

function connect(cluster: string) {
  const got: any[] = [];
  const ws = { data: { cluster }, send: (m: string) => got.push(JSON.parse(m)) };
  addClient(ws);
  removeClient(ws);
  return got;
}

test("a page that connects gets the latest message of every kind at once", () => {
  broadcast("pods", [{ name: "old" }]);
  broadcast("pods", [{ name: "a" }, { name: "b" }]);
  broadcast("system", { cpu: 1 });
  const got = connect("local");
  expect(got.map((m) => m.type).sort()).toEqual(["pods", "system"]);
  expect(got.find((m) => m.type === "pods").data).toHaveLength(2);
});

test("a page looking at another cluster gets that cluster's pods and this server's figures, never this cluster's pods", () => {
  broadcast("pods", [{ name: "here" }]);
  broadcast("pods", [{ name: "there" }], "other");
  broadcast("system", { cpu: 1 });
  const got = connect("other");
  expect(got.filter((m) => m.type === "pods").map((m) => m.data[0].name)).toEqual(["there"]);
  expect(got.some((m) => m.type === "system")).toBe(true);
});
