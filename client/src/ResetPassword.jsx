import { useState, useEffect } from "react";

const API_URL = "http://127.0.0.1:8000";

function passwordValidationMsg(pw) {
  if (!pw || pw.length === 0)
    return "Password must be at least 8 characters long and include uppercase, lowercase, digit and special char.";
  if (pw.length < 8) return "Password must be at least 8 characters long.";
  if (!/[A-Z]/.test(pw)) return "Add at least one uppercase letter.";
  if (!/[a-z]/.test(pw)) return "Add at least one lowercase letter.";
  if (!/\d/.test(pw)) return "Add at least one digit.";
  if (!/[^A-Za-z0-9]/.test(pw))
    return "Add at least one special character (e.g. !@#$%).";
  return null;
}

export default function ResetPassword({ onSuccess }) {
  const [email, setEmail] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [status, setStatus] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [resendDisabled, setResendDisabled] = useState(false);
  const [otpTimer, setOtpTimer] = useState(0);

  const pwError = passwordValidationMsg(newPassword);

  // OTP cooldown timer
  useEffect(() => {
    let timer;
    if (otpTimer > 0) {
      timer = setTimeout(() => setOtpTimer(otpTimer - 1), 1000);
    } else {
      setResendDisabled(false);
    }
    return () => clearTimeout(timer);
  }, [otpTimer]);

  const requestOtp = async () => {
    if (!email) {
      setStatus("❌ Please enter your email first.");
      return;
    }

    try {
      const res = await fetch(`${API_URL}/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      const js = await res.json();
      if (js.status === "success") {
        setOtpSent(true);
        setStatus("✅ OTP sent to your email. Please check inbox.");
        setResendDisabled(true);
        setOtpTimer(30);
      } else {
        setStatus("❌ " + (js.detail || "Failed to send OTP"));
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  const resetPassword = async () => {
    if (!otpSent) {
      setStatus("❌ Please request OTP first.");
      return;
    }
    if (!otp) {
      setStatus("❌ Please enter OTP.");
      return;
    }
    if (pwError) {
      setStatus("❌ " + pwError);
      return;
    }

    try {
      const res = await fetch(`${API_URL}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp, new_password: newPassword })
      });
      const js = await res.json();
      if (js.status === "success") {
        setStatus("✅ Password reset successful!");
        onSuccess();
      } else {
        setStatus("❌ " + js.detail);
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  return (
    <div className="card">
      <h2>Owner Reset Password</h2>
      <div className="form-group"><label>Email</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} /></div>

      {otpSent ? (
        <>
          <div className="form-group"><label>Enter OTP</label><input type="text" value={otp} onChange={e => setOtp(e.target.value)} /></div>
          <div className="form-group">
            <label>New Password</label>
            <div className="password-wrapper">
              <input type={showPassword ? "text" : "password"} value={newPassword} onChange={e => setNewPassword(e.target.value)} />
              <button type="button" className="eye-btn" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "🙈" : "👁"}</button>
            </div>
            <small className="muted">{pwError || "Password looks good."}</small>
          </div>

          <div style={{ display: "flex", gap: "10px", marginBottom: "10px" }}>
            <button className="primary" onClick={resetPassword} disabled={!!pwError}>Reset Password</button>
            <button className="secondary" onClick={requestOtp} disabled={resendDisabled}>
              Resend OTP {resendDisabled && `(${otpTimer}s)`}
            </button>
          </div>
        </>
      ) : (
        <button className="primary" onClick={requestOtp}>Send OTP</button>
      )}

      <button className="secondary" onClick={onSuccess}>⬅ Back to Login</button>
      <p className="status">{status}</p>
    </div>
  );
}
