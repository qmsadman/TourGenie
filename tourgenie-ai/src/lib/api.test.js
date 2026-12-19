// The API client: how it sends the token, reports errors, and ends a session
// whose token the server no longer accepts. fetch is replaced with a stub, so
// no server is needed.
import { describe, expect, it, vi } from "vitest";
import { authApi, tripsApi, SESSION_EXPIRED_EVENT, consumeSessionExpiredNotice } from "./api";

function stubFetch(status, body) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("api client", () => {
  it("sends the stored token as a Bearer header", async () => {
    localStorage.setItem("tourgenie_token", "abc123");
    const fetchMock = stubFetch(200, { trips: [] });

    await tripsApi.list();

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/trips$/);
    expect(options.headers.Authorization).toBe("Bearer abc123");
  });

  it("does not send the token on the login request", async () => {
    localStorage.setItem("tourgenie_token", "abc123");
    const fetchMock = stubFetch(200, { token: "new", user: {} });

    await authApi.login({ email: "a@b.com", password: "x" });

    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: "a@b.com", password: "x" });
  });

  it("throws the server's message with the status attached", async () => {
    stubFetch(400, { message: "End date must be after start date", details: { field: "end_date" } });

    const error = await tripsApi.create({}).catch((e) => e);

    expect(error.message).toBe("End date must be after start date");
    expect(error.status).toBe(400);
    expect(error.details).toEqual({ field: "end_date" });
  });

  it("ends the session when a signed-in request comes back 401", async () => {
    localStorage.setItem("tourgenie_token", "expired");
    stubFetch(401, { message: "Not authorized" });
    const onExpired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);

    await expect(tripsApi.list()).rejects.toThrow("Not authorized");

    expect(localStorage.getItem("tourgenie_token")).toBeNull();
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(consumeSessionExpiredNotice()).toBe(true);
    expect(consumeSessionExpiredNotice()).toBe(false); // shown once only
    window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  });

  it("treats a 401 from the login form as a wrong password, not an expired session", async () => {
    stubFetch(401, { message: "Invalid email or password" });
    const onExpired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);

    await expect(authApi.login({ email: "a@b.com", password: "bad" })).rejects.toThrow("Invalid email or password");

    expect(onExpired).not.toHaveBeenCalled();
    window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  });
});
