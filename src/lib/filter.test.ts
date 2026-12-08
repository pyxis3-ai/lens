import { expect, test } from "bun:test";
import { exactly, matcher, type Row } from "./filter";

const rows: Row[] = [
  { namespace: "shop", name: "web-7f9c", labels: { app: "web", tier: "front" } },
  { namespace: "shop", name: "db-0", labels: { app: "db" } },
  { namespace: "tools", name: "gitea-0" },
];
const names = (query: string) => rows.filter(matcher(query)).map((r) => r.name);

test("plain text is a pattern on name and namespace, and a broken pattern is taken literally", () => {
  expect(names("")).toHaveLength(3);
  expect(names("WEB")).toEqual(["web-7f9c"]);
  expect(names("shop")).toEqual(["web-7f9c", "db-0"]);
  expect(names("^(db|gitea)-0$")).toEqual(["db-0", "gitea-0"]);
  expect(names("web-7f9c(")).toEqual([]);
  expect(names(exactly("db-0"))).toEqual(["db-0"]);
});

test("an exclamation mark keeps what does not match", () => {
  expect(names("!shop")).toEqual(["gitea-0"]);
});

test("-l filters by labels: equal, not equal, present and absent", () => {
  expect(names("-l app=web")).toEqual(["web-7f9c"]);
  expect(names("-l app!=web")).toEqual(["db-0", "gitea-0"]);
  expect(names("-l app, tier=front")).toEqual(["web-7f9c"]);
  expect(names("-l !app")).toEqual(["gitea-0"]);
  expect(names("-l =x")).toEqual([]);
});

test("-f finds the letters in order, wherever they are", () => {
  expect(names("-f shdb")).toEqual(["db-0"]);
  expect(names("-f gt0")).toEqual(["gitea-0"]);
  expect(names("-f zz")).toEqual([]);
});
