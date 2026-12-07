import { expect, test } from "bun:test";
import { parseMem } from "./k8s";

test("memory quantities are read in bytes whatever unit Kubernetes writes them in", () => {
  expect(parseMem("70Mi")).toBe(70 * 1048576);
  expect(parseMem("30M")).toBe(30e6);
  expect(parseMem("1.5Gi")).toBe(1.5 * 1073741824);
  expect(parseMem("512k")).toBe(512e3);
  expect(parseMem("2G")).toBe(2e9);
  expect(parseMem("129e6")).toBe(129e6);
  expect(parseMem("1048576")).toBe(1048576);
  expect(parseMem("")).toBe(0);
});
