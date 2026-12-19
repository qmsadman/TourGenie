// Every signed-in page sits behind ProtectedRoute. These tests check the three
// states it can be in: still checking the session, signed out, signed in.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import ProtectedRoute from "./ProtectedRoute";
import { useAuth } from "../context/AuthContext";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));

function LoginPage() {
  const location = useLocation();
  return <p>Login page, came from {location.state?.from?.pathname}</p>;
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/budget"
          element={
            <ProtectedRoute>
              <p>Budget page</p>
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

describe("ProtectedRoute", () => {
  it("shows a loading state while the session is being checked", () => {
    useAuth.mockReturnValue({ user: null, loading: true });
    renderAt("/budget");

    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByText("Budget page")).not.toBeInTheDocument();
  });

  it("sends a signed-out visitor to the login page, remembering where they were going", () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    renderAt("/budget");

    expect(screen.getByText("Login page, came from /budget")).toBeInTheDocument();
  });

  it("shows the page to a signed-in user", () => {
    useAuth.mockReturnValue({ user: { name: "Sadman" }, loading: false });
    renderAt("/budget");

    expect(screen.getByText("Budget page")).toBeInTheDocument();
  });
});
