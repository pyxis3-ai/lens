import { expect, test } from "bun:test";
import { bannable, parseAuthLog, parseBans, parseFail2ban } from "./security";

const LOG = `2026-12-07 10:00:00,000 fail2ban.filter [1]: INFO [sshd] Found 1.1.1.1 - 2026-12-07 10:00:00
2026-12-07 10:00:01,000 fail2ban.actions [1]: NOTICE [sshd] Ban 1.1.1.1
2026-12-07 10:00:02,000 fail2ban.actions [1]: NOTICE [sshd] Restore Ban 2.2.2.2
2026-12-07 10:00:03,000 fail2ban.actions [1]: NOTICE [sshd] Unban 1.1.1.1
`;

test("a ban restored after a restart counts as banned", () => {
  expect(parseFail2ban(LOG).sshd).toMatchObject({ banned: 1, bannedIPs: ["2.2.2.2"], totalBanned: 1, probes: 1, uniqueProbeIPs: 1 });
});

test("what fail2ban itself reports as banned replaces the log's guess and adds quiet jails", () => {
  const jails = parseFail2ban(LOG, "[{'sshd': ['3.3.3.3', '4.4.4.4']}, {'recidive': []}]");
  expect(jails.sshd).toMatchObject({ banned: 2, bannedIPs: ["3.3.3.3", "4.4.4.4"], totalBanned: 1 });
  expect(jails.recidive).toMatchObject({ banned: 0, probes: 0 });
});

test("accepted sign-ins are grouped by address and key, newest first", () => {
  const log = `2026-12-07T10:00:00.000+00:00 host sshd[1]: Accepted publickey for root from 9.9.9.9 port 1 ssh2: ED25519 SHA256:abc
2026-12-07T11:00:00.000+00:00 host sshd[2]: Accepted publickey for root from 9.9.9.9 port 2 ssh2: ED25519 SHA256:abc
2026-12-07T12:00:00.000+00:00 host sshd[3]: Invalid user admin from 8.8.8.8 port 3
`;
  const parsed = parseAuthLog(log);
  expect(parsed.signIns).toEqual([{ ip: "9.9.9.9", user: "root", method: "publickey", key: "ED25519 SHA256:abc", count: 2, last: "2026-12-07T11:00:00.000+00:00" }]);
  expect(parsed.invalidUsers).toBe(1);
});

test("ban times come from fail2ban's own listing", () => {
  expect(parseBans("1.1.1.1 \t2026-12-07 23:55:29 + 3600 = 2026-12-08 00:55:29\n")).toEqual([{ ip: "1.1.1.1", until: "2026-12-08 00:55:29" }]);
});

test("only a public address that is not the caller's own can be banned", () => {
  expect(bannable("8.8.8.8", "9.9.9.9")).toBe(true);
  expect(bannable("8.8.8.8", "8.8.8.8")).toBe(false);
  for (const ip of ["10.244.0.5", "192.168.1.1", "172.20.0.1", "127.0.0.1", "169.254.1.1", "::1", "fd00::1", "fe80::1", "not-an-ip"]) expect(bannable(ip, "9.9.9.9")).toBe(false);
});
