// Unit tests for the official visa link policy (FR-25.5, FR-25.13, SE-8).
//
// A traveller follows these links to a government site to apply for a visa,
// so the rules deciding which links are allowed are worth pinning down one
// case at a time. No database or network is used.
import test from "node:test";
import assert from "node:assert/strict";
import {
  isGovernmentHostname,
  isPrivateHostname,
  validateOfficialVisaUrl,
  validateSourceUrl,
  isNeedsRecheck,
  daysSinceVerified,
} from "../../src/services/visaLinkPolicy.js";

test("isGovernmentHostname: recognises government domains from several countries", () => {
  for (const host of ["travel.state.gov", "visa.gov.bd", "thaievisa.go.th", "immi.govt.nz", "france-visas.gouv.fr"]) {
    assert.equal(isGovernmentHostname(host), true, host);
  }
  assert.equal(isGovernmentHostname("visa.gov.bd."), true, "a trailing dot is ignored");
});

test("isGovernmentHostname: rejects look-alikes and ordinary sites", () => {
  assert.equal(isGovernmentHostname("gov.example.com"), false);
  assert.equal(isGovernmentHostname("fastvisa.com"), false);
  assert.equal(isGovernmentHostname(""), false);
});

test("isPrivateHostname: catches loopback and private network addresses", () => {
  for (const host of ["localhost", "127.0.0.1", "10.0.0.5", "192.168.1.1", "172.16.0.1", "169.254.1.1"]) {
    assert.equal(isPrivateHostname(host), true, host);
  }
  assert.equal(isPrivateHostname("172.32.0.1"), false, "172.32 is outside the private range");
  assert.equal(isPrivateHostname("visa.gov.bd"), false);
});

test("validateOfficialVisaUrl: accepts an HTTPS government link", () => {
  const result = validateOfficialVisaUrl("https://www.thaievisa.go.th/apply");
  assert.equal(result.ok, true);
  assert.equal(result.isGovernment, true);
  assert.equal(result.hostname, "www.thaievisa.go.th");
});

test("validateOfficialVisaUrl: refuses plain HTTP, credentials and private hosts", () => {
  assert.match(validateOfficialVisaUrl("http://visa.gov.bd").error, /HTTPS/);
  assert.match(validateOfficialVisaUrl("https://user:pass@visa.gov.bd").error, /credentials/);
  assert.match(validateOfficialVisaUrl("https://127.0.0.1/apply").error, /public website/);
  assert.match(validateOfficialVisaUrl("not a url").error, /valid URL/);
});

test("validateOfficialVisaUrl: a private agency needs to be marked authorised and named", () => {
  assert.equal(validateOfficialVisaUrl("https://vfsglobal.com/bd").ok, false);
  assert.equal(validateOfficialVisaUrl("https://vfsglobal.com/bd", { authorizedAgency: true }).ok, false);

  const ok = validateOfficialVisaUrl("https://vfsglobal.com/bd", {
    authorizedAgency: true,
    authorizedAgencyName: "VFS Global",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.isGovernment, false);
});

test("validateOfficialVisaUrl: an empty link is only allowed when it is optional", () => {
  assert.equal(validateOfficialVisaUrl("").ok, false);
  assert.equal(validateOfficialVisaUrl("", { required: false }).ok, true);
});

test("validateSourceUrl: optional, but must be public HTTPS when given", () => {
  assert.equal(validateSourceUrl("").ok, true);
  assert.equal(validateSourceUrl("https://example.org/source").ok, true);
  assert.equal(validateSourceUrl("http://example.org").ok, false);
  assert.equal(validateSourceUrl("https://localhost/x").ok, false);
});

test("isNeedsRecheck / daysSinceVerified: entries go stale after 90 days", () => {
  const now = new Date("2026-12-19T00:00:00Z");
  const daysAgo = (n) => ({ last_verified_at: new Date(now.getTime() - n * 86400000) });

  assert.equal(isNeedsRecheck({}, now), true, "never verified");
  assert.equal(isNeedsRecheck(daysAgo(30), now), false);
  assert.equal(isNeedsRecheck(daysAgo(90), now), false, "exactly 90 days is still fresh");
  assert.equal(isNeedsRecheck(daysAgo(91), now), true);

  assert.equal(daysSinceVerified({}, now), null);
  assert.equal(daysSinceVerified(daysAgo(12), now), 12);
});
