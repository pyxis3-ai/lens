import { expect, test } from "bun:test";
import { answering } from "./health";

test("a planned 503 with Retry-After counts as answering, a bare server error does not", () => {
  expect(answering(new Response(null, { status: 503, headers: { "retry-after": "1800" } }))).toBe(true);
  expect(answering(new Response(null, { status: 503 }))).toBe(false);
  expect(answering(new Response(null, { status: 502 }))).toBe(false);
  expect(answering(new Response(null, { status: 404 }))).toBe(true);
});
