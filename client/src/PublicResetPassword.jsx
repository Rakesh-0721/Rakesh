import { useState } from "react";

const API_URL = "http://127.0.0.1:8000";

function passwordValidationMsg(pw) {
  if (!pw || pw.length === 0) return "Password must be at least 8 characters long and include uppercase, lowercase, digit and special char.";
  if (pw.length < 8) return "Password must be at least 8 characters long.";
  if (!/[A-Z]/.test(pw)) return "Add at least one uppercase letter.";
  if (!/[a-z]/.test(pw)) return "Add at least one lowercase letter.";
  if (!/\d/.test(pw)) return "Add at least one digit.";
  if (!/[^A-Za-z0-9]/.test(pw)) return "Add at least one special character (e.g. !@#$%).";
  return null;
}

export default function PublicResetPassword({ onSuccess }) {
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [status, setStatus] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const pwError = passwordValidationMsg(newPassword);

  const handleReset = async () => {
    if (pwError) {
      setStatus("❌ " + pwError);
      return;
    }
    try {
      const res = await fetch(`${API_URL}/public-reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, new_password: newPassword })
      });
      const js = await res.json();
      if (js.status === "success") {
        setStatus("✅ Password reset successful");
        onSuccess();
      } else {
        setStatus("❌ " + (js.detail || "Reset failed"));
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  return (
    <div className="card">
      <h3>Public Reset Password</h3>
      <div className="form-group"><label>Email</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} /></div>
      <div className="form-group">
        <label>New Password</label>
        <div className="password-wrapper">
          <input type={showPassword ? "text" : "password"} value={newPassword} onChange={e => setNewPassword(e.target.value)} />
          <button type="button" className="eye-btn" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "🙈" : "👁"}</button>
        </div>
        <div style={{ marginTop: 6, color: pwError ? "#c0392b" : "#2ecc71", fontWeight: 600 }}>
          {pwError || "Password looks good."}
        </div>
      </div>
      <button className="success" onClick={handleReset} disabled={!!pwError}>Reset Password</button>
      <button className="secondary" onClick={onSuccess}>⬅ Back to Login</button>
      <p className="status">{status}</p>
    </div>
  );
}
