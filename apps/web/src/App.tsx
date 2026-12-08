import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";

interface PhotoItem {
  id: number;
  status: "queued" | "processing" | "done" | "failed";
  error?: string | null;
  caption?: string | null;
  tags: string[];
  thumbUrl?: string | null;
  score?: number;
}

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4001";

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("ps_token"));
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [searchResults, setSearchResults] = useState<PhotoItem[] | null>(null);
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGallery = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/photos`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        localStorage.removeItem("ps_token");
        setToken(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { items: PhotoItem[] };
        setPhotos(data.items);
      }
    } catch {
      // ignore transient network errors
    }
  }, [token]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  // Poll while any photo is queued or processing
  useEffect(() => {
    const hasPending = photos.some((p) => p.status === "queued" || p.status === "processing");
    if (!hasPending) return;
    const timer = window.setInterval(() => {
      void loadGallery();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [photos, loadGallery]);

  async function handleAuth(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch(`${API_URL}/auth/${authMode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed");
      localStorage.setItem("ps_token", data.token);
      setToken(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  }

  async function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !token) return;

    setUploading(true);
    setError(null);
    try {
      const urlRes = await fetch(`${API_URL}/photos/upload-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ contentType: file.type || "image/jpeg" }),
      });
      const urlData = await urlRes.json();
      if (!urlRes.ok) throw new Error(urlData.error || "Failed to get upload URL");

      const putRes = await fetch(urlData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "image/jpeg" },
        body: file,
      });
      if (!putRes.ok) throw new Error("Direct upload to object storage failed");

      const completeRes = await fetch(`${API_URL}/photos/complete`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ objectKey: urlData.objectKey }),
      });
      if (!completeRes.ok) throw new Error("Failed to enqueue photo");

      await loadGallery();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!query.trim() || !token) return;
    setSearching(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/search`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ query, limit: 20 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Search failed");
      setSearchResults(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSearching(false);
    }
  }

  async function handleFindSimilar(photoId: number) {
    if (!token) return;
    setSearching(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/photos/${photoId}/similar`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Find similar failed");
      setSearchResults(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Find similar failed");
    } finally {
      setSearching(false);
    }
  }

  async function handleRetry(photoId: number) {
    if (!token) return;
    await fetch(`${API_URL}/photos/${photoId}/retry`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    await loadGallery();
  }

  if (!token) {
    return (
      <div className="container" style={{ maxWidth: 420, paddingTop: 64 }}>
        <div className="card">
          <h1 style={{ marginTop: 0 }}>PhotoSearch</h1>
          <p style={{ color: "#475569", fontSize: 14 }}>
            Sign in to upload photos and search them in plain English.
          </p>
          {error && <p style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p>}
          <form onSubmit={handleAuth} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <input
              className="input"
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              className="input"
              type="password"
              placeholder="Password (min 6 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button className="btn" type="submit">
              {authMode === "login" ? "Log In" : "Create Account"}
            </button>
          </form>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: "100%", marginTop: 10 }}
            onClick={() => setAuthMode(authMode === "login" ? "register" : "login")}
          >
            {authMode === "login" ? "Need an account? Register" : "Already have an account? Log In"}
          </button>
        </div>
      </div>
    );
  }

  const displayedPhotos = searchResults ?? photos;

  return (
    <div className="container">
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0 }}>PhotoSearch</h1>
          <p style={{ margin: "4px 0 0", color: "#475569", fontSize: 14 }}>
            CLIP + Vision LLM + Hybrid RRF Search
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <label className="btn" style={{ display: "inline-block" }}>
            {uploading ? "Uploading..." : "Upload Photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleUpload}
              disabled={uploading}
              style={{ display: "none" }}
            />
          </label>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              localStorage.removeItem("ps_token");
              setToken(null);
            }}
          >
            Log Out
          </button>
        </div>
      </header>

      <section className="card">
        <form onSubmit={handleSearch} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 240 }}
            type="text"
            placeholder="Search photos, e.g. 'the whiteboard from the hackathon'"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn" type="submit" disabled={searching}>
            {searching ? "Searching..." : "Search"}
          </button>
          {searchResults && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSearchResults(null);
                setQuery("");
              }}
            >
              Clear Search
            </button>
          )}
        </form>
      </section>

      {error && (
        <div className="card" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "#991b1b" }}>
          {error}
        </div>
      )}

      <div className="grid">
        {displayedPhotos.map((photo) => (
          <div key={photo.id} className="photo-card">
            {photo.thumbUrl ? (
              <img className="photo-img" src={photo.thumbUrl} alt={photo.caption ?? "Photo"} />
            ) : (
              <div className="photo-img" style={{ display: "flex", alignItems: "center", justifyContent: "center", color: "#64748b", fontSize: 13 }}>
                {photo.status ?? "Processing..."}
              </div>
            )}
            <div style={{ padding: 12, flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                {photo.status && <span className={`badge badge-${photo.status}`}>{photo.status}</span>}
                {typeof photo.score === "number" && (
                  <span style={{ fontSize: 11, color: "#64748b" }}>
                    score: {photo.score.toFixed(4)}
                  </span>
                )}
              </div>

              {photo.caption && <p style={{ margin: 0, fontSize: 13 }}>{photo.caption}</p>}
              {photo.error && <p style={{ margin: 0, fontSize: 12, color: "#b91c1c" }}>{photo.error}</p>}

              <div>
                {photo.tags?.map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </div>

              <div style={{ marginTop: "auto", paddingTop: 6, display: "flex", gap: 6 }}>
                {photo.status === "failed" && (
                  <button type="button" className="btn btn-secondary" onClick={() => handleRetry(photo.id)}>
                    Retry
                  </button>
                )}
                {(photo.status === "done" || typeof photo.score === "number") && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ fontSize: 12, padding: "6px 10px" }}
                    onClick={() => handleFindSimilar(photo.id)}
                  >
                    Find Similar
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
