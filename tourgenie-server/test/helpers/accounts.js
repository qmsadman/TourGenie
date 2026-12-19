// Sign up the way the browser does: register, then log in.
//
// POST /auth/register answers with the new account but no token; the client
// (AuthContext.register) logs in straight afterwards to get one. The suites
// that need a signed-in traveller do the same, so they keep working whichever
// of the two responses carries the token.
//
// `call` is the suite's own HTTP helper: (method, path, body, token) ->
// { status, body }. Returns the login response body: { token, user }.
import assert from "node:assert/strict";

export async function signUp(call, { name, email, password, ...rest }) {
  const created = await call("POST", "/auth/register", { name, email, password, ...rest });
  assert.equal(created.status, 201, `sign-up for ${email} failed: ${created.body?.message}`);

  const session = await call("POST", "/auth/login", { email, password });
  assert.equal(session.status, 200, `login for ${email} failed: ${session.body?.message}`);
  return session.body;
}
