import { expect, test } from "bun:test";
import { parseFail2ban } from "./security";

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
