// PublicDashboard.jsx
import { useEffect, useState } from "react";

const API_URL = "http://127.0.0.1:8000";

// Detect encrypted values (AES ciphertext)
const isEncrypted = (val) => {
  if (!val || typeof val !== "string") return false;

  // Must look like base64, not numeric, and long enough
  if (!/^[A-Za-z0-9+/=]+$/.test(val)) return false;
  if (!isNaN(val)) return false;
  return val.length > 40;
};

export default function PublicDashboard({ onLogout }) {
  const [datasets, setDatasets] = useState([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [status, setStatus] = useState("");
  const [headers, setHeaders] = useState([]);
  const [previewNoisy, setPreviewNoisy] = useState([]);

  // fetch public noisy dataset list
  const fetchNoisyDatasets = async () => {
    try {
      const res = await fetch(`${API_URL}/list-noisy-datasets`);
      const js = await res.json();
      if (js.status === "success") {
        setDatasets(js.datasets || []);
        if (js.datasets.length > 0 && !selectedKey) {
          setSelectedKey(js.datasets[0]);
          fetchPublicPreview(js.datasets[0]);
        }
      } else {
        setStatus("❌ " + js.detail);
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  // fetch preview of selected dataset
  const fetchPublicPreview = async (key) => {
    try {
      const res = await fetch(`${API_URL}/public-preview?key=${encodeURIComponent(key)}`);
      const js = await res.json();
      if (js.status === "success") {
        setHeaders(js.headers || []);
        setPreviewNoisy(js.rows || []);
        setStatus("✅ Public preview loaded");
      } else {
        setStatus("❌ " + js.detail);
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  // handle public download
  const handleDownload = async () => {
    if (!selectedKey) return;
    try {
      const res = await fetch(`${API_URL}/download-public?key=${encodeURIComponent(selectedKey)}`);
      const js = await res.json();
      if (js.status === "success" && js.url) {
        window.open(js.url, "_blank");
        setStatus("✅ Download started");
      } else {
        setStatus("❌ " + js.detail);
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  useEffect(() => {
    fetchNoisyDatasets();
  }, []);

  return (
    <div className="wizard-container">
      <h2>🌍 Public Data Access</h2>

      {datasets.length === 0 ? (
        <p>No public datasets available.</p>
      ) : (
        <>
          <label>Select dataset:</label>
          <select
            value={selectedKey}
            onChange={(e) => {
              setSelectedKey(e.target.value);
              fetchPublicPreview(e.target.value);
            }}
          >
            {datasets.map((d, i) => (
              <option key={i} value={d}>
                {d}
              </option>
            ))}
          </select>

          <div
            className="info-card"
            style={{
              marginTop: 12,
              background: "#f8f9fa",
              padding: "10px",
              borderRadius: "8px",
            }}
          >
            <h4>📂 Public Access Policy</h4>
            <ul style={{ margin: 0, paddingLeft: "20px" }}>
              <li>
                🔒 <b>Sensitive columns</b> remain <b>encrypted</b>.
              </li>
              <li>
                🔢 <b>Non-sensitive columns</b> show <b>noisy numeric values</b>.
              </li>
              <li>
                ✅ Ensures <b>privacy</b> while keeping data useful.
              </li>
            </ul>
          </div>

          <div style={{ marginTop: 12 }}>
            <button onClick={handleDownload} className="primary">
              ⤓ Download Public Data
            </button>
          </div>

          {previewNoisy && previewNoisy.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <h4>Noisy Preview</h4>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {headers.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewNoisy.map((r, ri) => (
                      <tr key={ri}>
                        {r.map((c, ci) => (
                          <td key={ci}>
                            {isEncrypted(c) ? (
                              <span style={{ color: "gray" }} title={c}>
                                🔒 Encrypted
                              </span>
                            ) : (
                              c
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="muted">
                Showing first {previewNoisy.length} rows
              </div>
            </div>
          )}
        </>
      )}

      <p className="status">{status}</p>
      <button className="logout" onClick={onLogout}>
        Logout
      </button>
    </div>
  );
}
