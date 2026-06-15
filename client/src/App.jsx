// App.jsx
import { useState, useEffect } from "react";
import Login from "./Login";
import Register from "./Register";
import ResetPassword from "./ResetPassword";
import Wizard from "./Wizard";
import PublicLogin from "./PublicLogin";
import PublicRegister from "./PublicRegister";
import PublicResetPassword from "./PublicResetPassword";
import PublicDashboard from "./PublicDashboard";
import "./app.css";

export default function App() {
  const [activePanel, setActivePanel] = useState("owner"); // "owner" or "public"

  const [ownerPage, setOwnerPage] = useState("login");
  const [publicPage, setPublicPage] = useState("login");

  const [userEmail, setUserEmail] = useState(localStorage.getItem("userEmail") || "");
  const [publicEmail, setPublicEmail] = useState(localStorage.getItem("publicEmail") || "");
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("dark-mode", darkMode);
  }, [darkMode]);

  // Owner handlers
  const handleLogin = (email) => {
    localStorage.setItem("userEmail", email);
    setUserEmail(email);
    setOwnerPage("wizard");
  };
  const handleLogout = () => {
    localStorage.removeItem("userEmail");
    setUserEmail("");
    setOwnerPage("login");
  };

  // Public handlers
  const handlePublicLogin = (email) => {
    localStorage.setItem("publicEmail", email);
    setPublicEmail(email);
    setPublicPage("dashboard");
  };
  const handlePublicLogout = () => {
    localStorage.removeItem("publicEmail");
    setPublicEmail("");
    setPublicPage("login");
  };

  return (
    <div className="app-container">
      {/* Top bar */}
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "10px" }}>
        <div className="panel-switcher">
          <button
            className={activePanel === "owner" ? "active" : ""}
            onClick={() => setActivePanel("owner")}
          >
            Owner
          </button>
          <button
            className={activePanel === "public" ? "active" : ""}
            onClick={() => setActivePanel("public")}
          >
            Public
          </button>
        </div>
        <button className="secondary" onClick={() => setDarkMode(!darkMode)}>
          {darkMode ? "☀ Light Mode" : "🌙 Dark Mode"}
        </button>
      </div>

      {/* Show one panel at a time */}
      <div className="panel-content">
        {activePanel === "owner" && (
          <>
            <h1>👤 Owner Section</h1>
            {ownerPage === "login" && (
              <Login
                onSuccess={handleLogin}
                onRegister={() => setOwnerPage("register")}
                onReset={() => setOwnerPage("reset")}
              />
            )}
            {ownerPage === "register" && (
              <Register onSuccess={() => setOwnerPage("login")} onLogin={() => setOwnerPage("login")} />
            )}
            {ownerPage === "reset" && <ResetPassword onSuccess={() => setOwnerPage("login")} />}
            {ownerPage === "wizard" && <Wizard onLogout={handleLogout} />}
          </>
        )}

        {activePanel === "public" && (
          <>
            <h1>🌍 Public Section</h1>
            {publicPage === "login" && (
              <PublicLogin
                onSuccess={handlePublicLogin}
                onRegister={() => setPublicPage("register")}
                onReset={() => setPublicPage("reset")}
              />
            )}
            {publicPage === "register" && (
              <PublicRegister onSuccess={() => setPublicPage("login")} onLogin={() => setPublicPage("login")} />
            )}
            {publicPage === "reset" && <PublicResetPassword onSuccess={() => setPublicPage("login")} />}
            {publicPage === "dashboard" && <PublicDashboard onLogout={handlePublicLogout} />}
          </>
        )}
      </div>
    </div>
  );
}
