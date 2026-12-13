import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import AttractionPicker from "./pages/AttractionPicker";
import Budget from "./pages/Budget";
import Chat from "./pages/Chat";
import Dashboard from "./pages/Dashboard";
import Destinations from "./pages/Destinations";
import ForgotPassword from "./pages/ForgotPassword";
import Itinerary from "./pages/Itinerary";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import PlanTrip from "./pages/PlanTrip";
import Register from "./pages/Register";
import RouteMap from "./pages/RouteMap";
import Weather from "./pages/Weather";
import Hotels from "./pages/Hotels";
import Community from "./pages/Community";
import Documents from "./pages/Documents";
import Booking from "./pages/Booking";
import Settings from "./pages/Settings";
import TripPrint from "./pages/TripPrint";
import ProtectedRoute from "./components/ProtectedRoute";

// Fourteen tabs only staff ever open: loaded on demand so travellers don't
// download it.
const Admin = lazy(() => import("./pages/Admin"));

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/plan"
          element={
            <ProtectedRoute>
              <PlanTrip />
            </ProtectedRoute>
          }
        />
        <Route
          path="/destinations"
          element={
            <ProtectedRoute>
              <Destinations />
            </ProtectedRoute>
          }
        />
        <Route
          path="/budget"
          element={
            <ProtectedRoute>
              <Budget />
            </ProtectedRoute>
          }
        />
        <Route path="/itinerary" element={<ProtectedRoute><Itinerary /></ProtectedRoute>} />
        <Route path="/attractions" element={<ProtectedRoute><AttractionPicker /></ProtectedRoute>} />
        <Route path="/map" element={<ProtectedRoute><RouteMap /></ProtectedRoute>} />
        <Route path="/hotels" element={<ProtectedRoute><Hotels /></ProtectedRoute>} />
        <Route path="/documents" element={<ProtectedRoute><Documents /></ProtectedRoute>} />
        <Route path="/booking" element={<ProtectedRoute><Booking /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
        <Route path="/itinerary/print" element={<ProtectedRoute><TripPrint /></ProtectedRoute>} />
        {/* Readable signed out, like the destination catalogue. */}
        <Route path="/community" element={<Community />} />
        <Route
          path="/weather"
          element={
            <ProtectedRoute>
              <Weather />
            </ProtectedRoute>
          }
        />
        <Route
          path="/chat"
          element={
            <ProtectedRoute>
              <Chat />
            </ProtectedRoute>
          }
        />
        {/* Staff only; the page itself sends anyone else to the dashboard. */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <Suspense fallback={<p className="p-10 text-sm text-ink-600">Loading the admin console…</p>}>
                <Admin />
              </Suspense>
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Landing />} />
      </Routes>
    </BrowserRouter>
  );
}
