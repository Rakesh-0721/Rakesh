import { useState } from "react";

const API_URL = "http://127.0.0.1:8000";

// ---------------- Password Validation ----------------
function passwordValidationMsg(pw) {
  if (pw.length < 8) return "Password must be at least 8 characters long.";
  if (!/[A-Z]/.test(pw)) return "Add at least one uppercase letter.";
  if (!/[a-z]/.test(pw)) return "Add at least one lowercase letter.";
  if (!/\d/.test(pw)) return "Add at least one digit.";
  if (!/[^A-Za-z0-9]/.test(pw)) return "Add at least one special character (e.g. !@#$%).";
  return null; // valid
}

export default function PublicRegister({ onSuccess, onLogin }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const pwError = password.length > 0 ? passwordValidationMsg(password) : null;

  const handleRegister = async () => {
    if (pwError) {
      setStatus("❌ " + pwError);
      return;
    }
    try {
      const res = await fetch(`${API_URL}/public-register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password })
      });
      const js = await res.json();
      if (js.status === "success") {
        setStatus("✅ Registration successful");
        onSuccess();
      } else {
        setStatus("❌ " + (js.detail || "Registration failed"));
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  return (
    <div className="card">
      <h3>Public Register</h3>
      <div className="form-group">
        <label>Name</label>
        <input type="text" value={name} onChange={e => setName(e.target.value)} />
      </div>

      <div className="form-group">
        <label>Email</label>
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} />
      </div>

      <div className="form-group">
        <label>Password</label>
        <div className="password-wrapper">
          <input
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="eye-btn"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? "🙈" : "👁"}
          </button>
        </div>

        {/* Password hint / validation */}
        <div
          style={{
            marginTop: 6,
            fontWeight: 600,
            fontSize: "0.9rem",
            color:
              password.length === 0
                ? "#555" // neutral before typing
                : pwError
                ? "#c0392b" // red error
                : "#2ecc71" // green success
          }}
        >
          {password.length === 0
            ? "Password must be 8+ chars with uppercase, lowercase, number, and special char."
            : pwError || "✅ Password looks good."}
        </div>
      </div>

      <button className="primary" onClick={handleRegister} disabled={!!pwError || password.length === 0}>
        Register
      </button>
      <button className="secondary" onClick={onLogin}>⬅ Back to Login</button>

      <p className="status">{status}</p>
    </div>
  );
}
