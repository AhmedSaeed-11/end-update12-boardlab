import { useEffect, useState } from "react";
import { deleteUser, updateProfile, updatePassword } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "../lib/firebase";
import { deleteUserData } from "../lib/db";
import { useNavigate } from "react-router-dom";

export default function Settings() {
  const user = auth.currentUser;
  const nav = useNavigate();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // profile fields
  const [displayName, setDisplayName] = useState("");
  const [photoURL, setPhotoURL] = useState("");

  // password fields
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // messages
  const [msg, setMsg] = useState({ type: "", text: "" });

  useEffect(() => {
    (async () => {
      try {
        if (!user) return;

        // 1) from auth
        setDisplayName(user.displayName || "");
        setPhotoURL(user.photoURL || "");

        // 2) Optional fallback from Firestore users/{uid}.
        const ref = doc(db, "users", user.uid);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const data = snap.data();
          setDisplayName(data.displayName ?? user.displayName ?? "");
          setPhotoURL(data.photoURL ?? user.photoURL ?? "");
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  const toast = (type, text) => setMsg({ type, text });

  const handleSaveProfile = async () => {
    try {
      if (!user) return;
      setSaving(true);
      setMsg({ type: "", text: "" });

      // update in Firebase Auth
      await updateProfile(user, {
        displayName: displayName.trim(),
        photoURL: photoURL.trim() || null,
      });

      // update in Firestore users/{uid}
      const ref = doc(db, "users", user.uid);
      await setDoc(
        ref,
        {
          uid: user.uid,
          email: user.email,
          displayName: displayName.trim(),
          photoURL: photoURL.trim(),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      toast("success", "Profile updated ✅");
    } catch (e) {
      console.error(e);
      toast("danger", e?.message || "Failed to update profile");
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async () => {
    try {
      if (!user) return;

      if (!newPassword || newPassword.length < 6) {
        return toast("warning", "Password must be at least 6 characters");
      }
      if (newPassword !== confirmPassword) {
        return toast("warning", "Passwords do not match");
      }

      setSaving(true);
      setMsg({ type: "", text: "" });

      await updatePassword(user, newPassword);

      setNewPassword("");
      setConfirmPassword("");
      toast("success", "Password changed ✅");
    } catch (e) {
      console.error(e);
      // If Firebase returns "requires-recent-login", ask the user to sign in again first.
      toast("danger", e?.message || "Failed to change password");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user) return;

    const ok = confirm(
      "Are you sure you want to delete your account? This cannot be undone."
    );
    if (!ok) return;

    setSaving(true);
    setMsg({ type: "", text: "" });
    try {
      // 1) delete Firestore data (best-effort)
      await deleteUserData(user.uid);

      // 2) delete auth user
      await deleteUser(user);

      toast("success", "Account deleted ✅");
      nav("/auth", { replace: true });
    } catch (e) {
      console.error(e);
      // Most common: requires-recent-login
      toast(
        "danger",
        e?.code === "auth/requires-recent-login"
          ? "For security: please logout/login then try delete again."
          : e?.message || "Failed to delete account"
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="container py-5">
        <p className="text-muted">Loading settings...</p>
      </div>
    );
  }

  return (
    <div className="container py-5" style={{ maxWidth: 900 }}>
      <div className="d-flex align-items-center justify-content-between mb-4">
        <div>
          <h2 className="fw-bold m-0">Settings</h2>
          <p className="text-muted m-0">Manage your profile & security</p>
        </div>
      </div>

      {msg.text ? (
        <div className={`alert alert-${msg.type}`} role="alert">
          {msg.text}
        </div>
      ) : null}

      <div className="row g-4">
        {/* Profile */}
        <div className="col-lg-7">
          <div className="card shadow-sm">
            <div className="card-body p-4">
              <h5 className="fw-bold mb-3">Profile</h5>

              <div className="mb-3">

            <label className="form-label">Display name</label>
                <input
                  className="form-control"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name"
                />
              </div>

              <div className="mb-3">
                <label className="form-label">Photo URL</label>
                <input
                  className="form-control"
                  value={photoURL}
                  onChange={(e) => setPhotoURL(e.target.value)}
                  placeholder="https://..."
                />
                <div className="form-text">Optional. Put an image link.</div>
              </div>

              <div className="d-flex align-items-center gap-3 mb-4">
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: "50%",
                    overflow: "hidden",
                    background: "#eee",
                    flexShrink: 0,
                  }}
                >
                  {photoURL ? (
                    <img
                      src={photoURL}
                      alt="avatar"
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : null}
                </div>
                <div className="small text-muted">
                  <div><b>Email:</b> {user?.email}</div>
                  <div><b>UID:</b> {user?.uid}</div>
                </div>
              </div>

              <button
                className="btn btn-dark"
                onClick={handleSaveProfile}
                disabled={saving}
              >
                {saving ? "Saving..." : "Save profile"}
              </button>
            </div>
          </div>
        </div>

        {/* Security */}
        <div className="col-lg-5">
          <div className="card shadow-sm mb-4">
            <div className="card-body p-4">
              <h5 className="fw-bold mb-3">Security</h5>

              <div className="mb-3">
                <label className="form-label">New password</label>
                <input
                  type="password"
                  className="form-control"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="******"
                />
              </div>

              <div className="mb-3">
                <label className="form-label">Confirm password</label>
                <input
                  type="password"
                  className="form-control"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="******"
                />
              </div>

              <button
                className="btn btn-outline-dark"
                onClick={handleChangePassword}
                disabled={saving}
              >
                {saving ? "Updating..." : "Change password"}
              </button>

              <div className="form-text mt-3">
                If you see <b>requires-recent-login</b>, log out, sign in again, and retry.
              </div>
            </div>
          </div>

          {/* Danger zone (optional) */}
          <div className="card border-danger">
            <div className="card-body p-4">
              <h6 className="fw-bold text-danger">Danger zone</h6>
              <p className="text-muted small mb-3">
                Delete your account permanently.
              </p>
              <button className="btn btn-danger" onClick={handleDeleteAccount} disabled={saving}>
                {saving ? "Deleting..." : "Delete account"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}