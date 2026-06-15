// Wizard.jsx
import { useEffect, useMemo, useRef, useState } from "react";
import Papa from "papaparse";

const API_URL = "http://127.0.0.1:8000";

export default function Wizard({ onLogout }) {
  // Steps
  const [step, setStep] = useState(1);

  // File / data
  const [rawRows, setRawRows] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [clean, setClean] = useState(true);
  const [scale, setScale] = useState(true);

  // LDP + preview
  const [epsilon, setEpsilon] = useState(1.0);
  const [mechanism, setMechanism] = useState("laplace");
  const [noisyRows, setNoisyRows] = useState([]);

  // upload / datasets
  const [datasetName, setDatasetName] = useState("");
  const [datasets, setDatasets] = useState([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [uploadedThisSession, setUploadedThisSession] = useState(false);

  // OTP download flow
  // OTP download flow
const [otpRequested, setOtpRequested] = useState(false);
const [otp, setOtp] = useState("");

const [resendDisabled, setResendDisabled] = useState(false);
const [otpTimer, setOtpTimer] = useState(0);


  // status
  const [status, setStatus] = useState("");

  // backend metrics & previews
  const [encryptionSuccess, setEncryptionSuccess] = useState(null); // NEW
  const [mre, setMre] = useState(null);
  const [previewRaw, setPreviewRaw] = useState([]);
  const [previewNoisy, setPreviewNoisy] = useState([]);

  const email = localStorage.getItem("userEmail") || "";
  const initialLoad = useRef(true);
  useEffect(() => {
  let timer;
  if (otpTimer > 0) {
    timer = setTimeout(() => setOtpTimer(otpTimer - 1), 1000);
  } else {
    setResendDisabled(false);
  }
  return () => clearTimeout(timer);
}, [otpTimer]);


  // ---------- Utilities ----------
  const isNumericCol = (colIdx, rows) => {
    let count = 0, nums = 0;
    for (const r of rows) {
      if (r[colIdx] !== undefined && r[colIdx] !== null && String(r[colIdx]).trim() !== "") {
        count++;
        if (!isNaN(parseFloat(r[colIdx]))) nums++;
      }
    }
    return count > 0 && nums / count > 0.6;
  };

  const cleanRows = (rows) => {
    const trimmed = rows.map(r => r.map(c => (typeof c === "string" ? c.trim() : c)));
    return trimmed.filter(r => r.some(c => String(c ?? "").trim() !== ""));
  };

  const minMaxScale = (rows) => {
    if (!rows.length) return rows;
    const cols = Math.max(...rows.map(r => r.length));
    const numericFlags = Array.from({ length: cols }, (_, i) => isNumericCol(i, rows));
    const mins = Array(cols).fill(Infinity);
    const maxs = Array(cols).fill(-Infinity);
    rows.forEach(r => {
      for (let i = 0; i < cols; i++) {
        const v = parseFloat(r[i]);
        if (numericFlags[i] && !isNaN(v)) {
          if (v < mins[i]) mins[i] = v;
          if (v > maxs[i]) maxs[i] = v;
        }
      }
    });
    return rows.map(r =>
      r.map((cell, i) => {
        const v = parseFloat(cell);
        if (!numericFlags[i] || isNaN(v)) return cell;
        const range = (maxs[i] - mins[i]);
        if (range === 0 || !isFinite(range)) return 0;
        return +((v - mins[i]) / range).toFixed(4);
      })
    );
  };

  const preview = (rows, n = 5) => rows.slice(0, n);

  // derived
  const cleaned = useMemo(() => clean ? cleanRows(rawRows) : rawRows, [rawRows, clean]);
  const preprocessed = useMemo(() => scale ? minMaxScale(cleaned) : cleaned, [cleaned, scale]);

  // ---------- LDP noise samplers ----------
  const sampleLaplace = (scale) => {
    const u = Math.random() - 0.5;
    return -scale * Math.sign(u) * Math.log(1 - 2 * Math.abs(u));
  };

  const sampleGaussian = (sigma) => {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  const applyRandomizedResponse = (rows, eps = 1.0) => {
    const p = Math.exp(eps) / (Math.exp(eps) + 1);
    return rows.map(r =>
      r.map(cell => {
        if (cell === "1" || cell === "0") {
          return Math.random() < p ? cell : (cell === "1" ? "0" : "1");
        }
        return cell;
      })
    );
  };

  const applyLDP = (rows, eps = 1.0, sensitivity = 1.0) => {
    if (!rows.length) return rows;
    const cols = Math.max(...rows.map(r => r.length));
    const numericFlags = Array.from({ length: cols }, (_, i) => isNumericCol(i, rows));
    const b = sensitivity / Math.max(eps, 0.0001);

    if (mechanism === "laplace") {
      return rows.map(r =>
        r.map((cell, i) => {
          const v = parseFloat(cell);
          if (!numericFlags[i] || isNaN(v)) return cell;
          return +(v + sampleLaplace(b)).toFixed(4);
        })
      );
    }

    if (mechanism === "gaussian") {
      const sigma = Math.sqrt(2 * Math.log(1.25 / 0.01)) * sensitivity / eps;
      return rows.map(r =>
        r.map((cell, i) => {
          const v = parseFloat(cell);
          if (!numericFlags[i] || isNaN(v)) return cell;
          return +(v + sampleGaussian(sigma)).toFixed(4);
        })
      );
    }

    if (mechanism === "rr") {
      return applyRandomizedResponse(rows, eps);
    }

    return rows;
  };

  // ---------- File handling ----------
  const handleFile = async (file) => {
    setStatus("Parsing file…");
    const ext = (file.name || "").split(".").pop().toLowerCase();

    if (ext === "csv") {
      Papa.parse(file, {
        skipEmptyLines: "greedy",
        complete: (res) => {
          const rows = res.data;
          const first = rows[0] || [];
          const likelyHeader = first.some(c => isNaN(parseFloat(c))) && rows.length > 1;
          setHeaders(likelyHeader ? first : []);
          setRawRows(likelyHeader ? rows.slice(1) : rows);
          setStatus("✅ CSV parsed");
          setStep(2);
        },
        error: (err) => setStatus("CSV error: " + err.message)
      });
      return;
    }

    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_URL}/convert-to-csv`, {
        method: "POST",
        body: form
      });
      const js = await res.json();

      // --- Handle image matrix response from backend ---
      if (js.status === "success" && js.type === "image_matrix") {
        // js.preview_rows is a nested numeric array (rows of pixels)
        // Convert numbers to strings so downstream preprocessing / LDP UI works consistently
        const rowsAsStrings = (js.preview_rows || []).map(row => row.map(cell => String(cell)));
       setHeaders(rowsAsStrings[0].map((_, i) => `Pixel_${i+1}`));
 // images don't have column headers like CSV
        setRawRows(rowsAsStrings);
        setStatus(`✅ Image converted to matrix (${js.shape ? js.shape.join("x") : "rows x cols"})`);
        setStep(2);
        return;
      }

      if (js.status === "success") {
        setHeaders(js.headers || []);
        setRawRows(js.rows || []);
        setStatus(`✅ Converted ${ext.toUpperCase()} to CSV`);
        setStep(2);
      } else {
        setStatus("❌ Conversion failed: " + (js.detail || "unknown"));
      }
    } catch (e) {
      setStatus("❌ Upload error: " + e.message);
    }
  };

  // ---------- Actions ----------
  const doLdp = () => {
    if (!preprocessed.length) {
      setStatus("No data");
      return;
    }
    const noisy = applyLDP(preprocessed, epsilon, 1.0);
    setNoisyRows(noisy);
    setStatus(`✅ LDP applied using ${mechanism}`);
    setStep(4);
  };

  const sendToBackend = async () => {
    try {
      if (!datasetName.trim()) {
        setStatus("❌ Please enter a dataset name");
        return false;
      }
      setStatus("Uploading data…");

      // Convert preprocessed rows into numeric where possible (backend expects numeric for MRE calc)
      const convertRow = (r) => r.map(cell => {
        const n = parseFloat(cell);
        return isNaN(n) ? cell : n;
      });

      const raw_payload = preprocessed.map(convertRow);
      const noisy_payload = noisyRows.map(convertRow);

      const res = await fetch(`${API_URL}/upload-data`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          dataset_name: datasetName,
          mechanism,
          headers,
          raw_data: raw_payload,
          noisy_data: noisy_payload
        })
      });
      const js = await res.json();
      if (js.status === "success") {
        setStatus(`✅ Uploaded ${js.rows_received} rows.`);

        setUploadedThisSession(true);
        // save backend metrics and previews
        setEncryptionSuccess(js.encryption_success_percent ?? null); // NEW
        setMre(js.average_mre ?? null);

        // preview arrays come as strings in backend; keep them as-is for table preview
        setPreviewRaw(js.preview_raw ?? []);
        setPreviewNoisy(js.preview_noisy ?? []);

        // refresh dataset listing
        fetchDatasets();

        setStep(5);
        return true;
      } else {
        setStatus("❌ " + js.detail);
        return false;
      }
    } catch (e) {
      setStatus("❌ " + e.message);
      return false;
    }
  };

  const fetchDatasets = async () => {
    try {
      const res = await fetch(`${API_URL}/list-datasets?email=${encodeURIComponent(email)}`);
      const js = await res.json();
      if (js.status === "success") {
        setDatasets(js.datasets || []);
        if (js.datasets.length > 0 && !selectedKey) {
          setSelectedKey(js.datasets[0]);
        }
      } else {
        setStatus("❌ " + (js.detail || "Could not fetch datasets"));
      }
    } catch (e) {
      setStatus("❌ " + e.message);
    }
  };

  const requestOtpDownload = async () => {
  try {
    const res = await fetch(`${API_URL}/request-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });

    const js = await res.json();

    if (js.status === "success") {
      setOtpRequested(true);
      setStatus("✅ OTP sent to your email");
      setResendDisabled(true);
      setOtpTimer(30); // ✅ 30s expiry like Register
    } else {
      setStatus("❌ " + js.detail);
    }
  } catch (e) {
    setStatus("❌ " + e.message);
  }
};

  const verifyOtpAndDownload = async (fileKey) => {
  try {
    const res = await fetch(`${API_URL}/verify-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp, key: fileKey })
    });

    const js = await res.json();

    if (js.status === "success") {
      window.open(js.url, "_blank");
      setStatus("✅ Download started");
      setOtp("");
      setOtpRequested(false);
    } else {
      setStatus("❌ " + js.detail);
    }
  } catch (e) {
    setStatus("❌ " + e.message);
  }
};


  const fetchPublicPreview = async () => {
    try {
      const res = await fetch(`${API_URL}/public-preview?key=${encodeURIComponent(selectedKey)}`);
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

  // ---------- Initial load: list datasets if any ----------
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      try {
        if (!email) return;
        const res = await fetch(`${API_URL}/list-datasets?email=${encodeURIComponent(email)}`);
        const js = await res.json();
        if (!mounted) return;
        if (js.status === "success") {
          setDatasets(js.datasets || []);
          if (js.datasets.length > 0) {
            setSelectedKey(js.datasets[0]);
            if (initialLoad.current) setStep(5);
          } else {
            if (initialLoad.current) setStep(1);
          }
        }
      } catch (e) {
        console.error("init fetch datasets failed:", e);
      } finally {
        initialLoad.current = false;
      }
    };
    init();
    return () => { mounted = false; };
  }, [email]);

  const resetForNewUpload = () => {
    setRawRows([]);
    setHeaders([]);
    setClean(true);
    setScale(true);
    setEpsilon(1.0);
    setMechanism("laplace");
    setStatus("");
    setNoisyRows([]);
    setOtpRequested(false);
    setOtp("");
    setDatasetName("");
    setUploadedThisSession(false);
    setStep(1);
    setEncryptionSuccess(null);
    setMre(null);
    setPreviewRaw([]);
    setPreviewNoisy([]);
  };

  // ---------- UI components ----------
  const Stepper = () => (
    <div className="stepper">
      {["Upload", "Preprocess", "LDP", "Store", "Download"].map((label, i) => (
        <div key={i} className={step === i + 1 ? "active" : step > i + 1 ? "done" : ""}>
          <div className="dot">{i + 1}</div>
          <div className="label">{label}</div>
        </div>
      ))}
    </div>
  );

  // Helper to detect encrypted values (AES-ish base64 ciphertext)
  const isEncrypted = (val) => {
    if (!val || typeof val !== "string") return false;
    // Permissive base64-ish detection + length threshold
    return /[A-Za-z0-9+/=_-]/.test(val) && val.length > 20;
  };

  const TablePreview = ({ rows, headers }) => {
    if (!rows || !rows.length) return <div className="muted">No data</div>;
    const sample = preview(rows);
    const colCount = Math.max(...sample.map(r => r.length));

    return (
      <div className="table-wrap">
        <table className="table">
          {headers && headers.length ? (
            <thead>
              <tr>
                {headers.slice(0, colCount).map((h, i) => (
                  <th key={i}>{h || ""}</th>
                ))}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {sample.map((r, ri) => (
              <tr key={ri}>
                {Array.from({ length: colCount }).map((_, ci) => (
                  <td key={ci}>
                    {isEncrypted(r[ci]) ? (
                      <span style={{ color: "gray" }} title={r[ci]}>🔒 Encrypted</span>
                    ) : (
                      r[ci] ?? ""
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="muted">Showing first {sample.length} rows</div>
      </div>
    );
  };

  // ---------- Render ----------
  return (
    <div className="wizard-container">
      <Stepper />

      {step === 1 && (
        <>
          <h2>Step 1 · Upload CSV</h2>
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 8 }}>
            <input
              type="file"
              accept=".csv,.xls,.xlsx,.json,.txt,.tsv,.png,.jpg,.jpeg"
              onChange={e => e.target.files[0] && handleFile(e.target.files[0])}
            />

            <button
              className="secondary"
              onClick={() => { fetchDatasets().then(() => setStep(5)); }}
              disabled={!datasets.length}
              title={datasets.length ? "Go to downloads" : "No datasets available"}
            >
              ⤓ Go to Downloads
            </button>
          </div>
          <p className="muted">CSV with headers recommended. Empty rows skipped.</p>

          <div className="nav-arrows">
            <div />
            <button className="primary" onClick={() => setStep(2)} disabled={!rawRows.length}>Next ➡</button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <h2>Step 2 · Preprocess</h2>
          <div className="row">
            <label className="switch">
              <input type="checkbox" checked={clean} onChange={e => setClean(e.target.checked)} /> Remove empty rows
            </label>
            <label className="switch">
              <input type="checkbox" checked={scale} onChange={e => setScale(e.target.checked)} /> Normalize numeric columns
            </label>
          </div>
          <TablePreview rows={preprocessed} headers={headers} />
          <div className="nav-arrows">
            <button className="secondary" onClick={() => setStep(1)}>⬅ Back</button>
            <button className="primary" onClick={() => setStep(3)}>Next ➡</button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <h2>Step 3 · Apply Local Differential Privacy</h2>

          <label>Epsilon: {epsilon}</label>
          <input
            type="range"
            min="0.1"
            max="5"
            step="0.1"
            value={epsilon}
            onChange={e => setEpsilon(parseFloat(e.target.value))}
          />

          <label>Mechanism:</label>
          <select value={mechanism} onChange={e => setMechanism(e.target.value)}>
            <option value="laplace">Laplace</option>
            <option value="gaussian">Gaussian</option>
            <option value="rr">Randomized Response</option>
          </select>

          <div className="info-card">
            {mechanism === "laplace" && (
              <>
                <h4>🔹 Laplace Mechanism</h4>
                <p>Adds random noise to <b>numerical values</b>.</p>
              </>
            )}
            {mechanism === "gaussian" && (
              <>
                <h4>🔹 Gaussian Mechanism</h4>
                <p>Adds smoother noise, often better for ML.</p>
              </>
            )}
            {mechanism === "rr" && (
              <>
                <h4>🔹 Randomized Response</h4>
                <p>Randomly flips binary/categorical responses.</p>
              </>
            )}
          </div>

          <div style={{ marginTop: 12 }}>
            <button onClick={doLdp} className="primary">Apply LDP</button>
          </div>

          <div className="nav-arrows" style={{ marginTop: 12 }}>
            <button className="secondary" onClick={() => setStep(2)}>⬅ Back</button>
            <button className="primary" onClick={() => setStep(4)} disabled={!noisyRows.length}>Next ➡</button>
          </div>
        </>
      )}

      {step === 4 && (
        <>
          <h2>Step 4 · Preview Noisy Data</h2>
          <TablePreview rows={noisyRows} headers={headers} />
          <div style={{ marginTop: 8 }}>
            <input
              type="text"
              placeholder="Enter dataset name"
              value={datasetName}
              onChange={e => setDatasetName(e.target.value)}
            />
          </div>

          <div style={{ marginTop: 12 }}>
            <button className="primary" onClick={sendToBackend} disabled={!noisyRows.length || !datasetName.trim()}>Upload to Backend</button>
          </div>

          <div className="nav-arrows" style={{ marginTop: 12 }}>
            <button className="secondary" onClick={() => setStep(3)}>⬅ Back</button>
            <button
              className="primary"
              onClick={async () => {
                if (uploadedThisSession) { setStep(5); return; }
                if (!noisyRows.length) { setStatus("❌ No noisy data"); return; }
                if (!datasetName.trim()) { setStatus("❌ Please enter a dataset name"); return; }
                await sendToBackend();
              }}
              disabled={!noisyRows.length || !datasetName.trim()}
            >
              Next ➡
            </button>
          </div>
        </>
      )}

      {step === 5 && (
  <>
    <h2>Step 5 · Download Data</h2>

    {datasets.length === 0 ? (
      <p>No datasets uploaded yet.</p>
    ) : (
      <>
        <label>Select dataset:</label>
        <select value={selectedKey} onChange={e => setSelectedKey(e.target.value)}>
          {datasets.map((d, i) => (
            <option key={i} value={d}>{d}</option>
          ))}
        </select>

        {/* 📂 Info card */}
        <div className="info-card" style={{ marginTop: 12, background: "#f8f9fa", padding: "10px", borderRadius: "8px" }}>
          <h4>📂 Public Download Policy</h4>
          <ul style={{ margin: 0, paddingLeft: "20px" }}>
            <li>🔒 <b>Sensitive columns</b> remain <b>encrypted</b>.</li>
            <li>🔢 <b>Non-sensitive columns</b> show <b>noisy numeric values</b>.</li>
            <li>✅ Ensures <b>privacy + usability</b>.</li>
          </ul>
        </div>

        {/* ✅ OTP SECTION */}
        {!otpRequested ? (
          <div style={{ marginTop: 8 }}>
            <button className="primary" onClick={requestOtpDownload}>
              Request OTP to Download
            </button>
          </div>
        ) : (
          <>
            <p>Enter OTP sent to your email:</p>

            <input
              type="text"
              value={otp}
              onChange={e => setOtp(e.target.value)}
              placeholder="Enter OTP"
            />

            <div style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
              <button
                className="primary"
                onClick={() => verifyOtpAndDownload(selectedKey)}
              >
                Verify & Download
              </button>

              <button
                className="secondary"
                onClick={requestOtpDownload}
                disabled={resendDisabled}
              >
                Resend OTP {resendDisabled && `(${otpTimer}s)`}
              </button>
            </div>
          </>
        )}

        {/* ✅ METRICS */}
        {(encryptionSuccess !== null || mre !== null) && (
          <div style={{ marginTop: 16, fontWeight: 600 }}>
            Encryption success %: {encryptionSuccess !== null ? `${encryptionSuccess}%` : "—"} <br />
            MRE: {mre !== null ? mre : "—"}
          </div>
        )}

        {/* ✅ RAW PREVIEW TABLE */}
        {previewRaw && previewRaw.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <h4>Raw preview (from last upload)</h4>

            <div className="table-wrap">
              <table className="table">
                {headers && headers.length > 0 && (
                  <thead>
                    <tr>
                      {headers.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                )}

                <tbody>
                  {previewRaw.map((r, ri) => (
                    <tr key={ri}>
                      {r.map((c, ci) => (
                        <td key={ci}>
                          {isEncrypted(c) ? (
                            <span style={{ color: "gray" }} title={c}>🔒 Encrypted</span>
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
          </div>
        )}

        {/* ✅ NOISY PREVIEW TABLE */}
        {previewNoisy && previewNoisy.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <h4>Noisy preview (from last upload)</h4>

            <div className="table-wrap">
              <table className="table">
                {headers && headers.length > 0 && (
                  <thead>
                    <tr>
                      {headers.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                )}

                <tbody>
                  {previewNoisy.map((r, ri) => (
                    <tr key={ri}>
                      {r.map((c, ci) => (
                        <td key={ci}>
                          {isEncrypted(c) ? (
                            <span style={{ color: "gray" }} title={c}>🔒 Encrypted</span>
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
          </div>
        )}
      </>
    )}

    {/* ✅ RESET BUTTON */}
    <div style={{ marginTop: 16 }}>
      <button className="secondary" onClick={resetForNewUpload}>
        ⬆ Upload New Dataset
      </button>
    </div>
  </>
)}
      <p className="status">{status}</p>

      <button className="logout" onClick={onLogout}>
        Logout
      </button>
    </div>
  );
}

