// PublicLogin.jsx
import { useState } from "react";

const API_URL = "http://127.0.0.1:8000";

export default function PublicLogin({ onSuccess, onRegister, onReset }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async () => {
    try {
      const res = await fetch(`${API_URL}/public-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const js = await res.json();
      if (js.status === "success") {
        setStatus("✅ Login successful");
        onSuccess(email);
      } else {
        setStatus("❌ " + js.detail);
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  return (
    <div className="card">
      <h3>Public Login</h3>
      <div className="form-group"><label>Email</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} /></div>

      <div className="form-group">
        <label>Password</label>
        <div className="password-wrapper">
          <input type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} />
          <button type="button" className="eye-btn" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "🙈" : "👁"}</button>
        </div>
      </div>

      <button className="primary" onClick={handleLogin}>→ Login</button>
      <button className="secondary" onClick={onRegister}>➡ Register</button>
      <button className="secondary" onClick={onReset}>➡ Forgot Password?</button>
      <p className="status">{status}</p>
    </div>
  );
}
