import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../state/AuthContext";
import { getAllCourses, getUserProfile, createUserProfile, updateUserProfile, uploadFile, getUserProgress, deleteUserCourseEnrollment } from "../lib/db";
import { ADMIN_EMAILS } from "../lib/adminConfig";


export default function Profile() {
  const { user } = useAuth();
  const nav = useNavigate();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);

  // Edit modal state
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editAbout, setEditAbout] = useState("");
  const [editAvatarFile, setEditAvatarFile] = useState(null);
  const [saving, setSaving] = useState(false);

  const displayName = useMemo(() => {
    return profile?.fullname || user?.displayName || "User";
  }, [profile, user]);

  const email = user?.email || "";
  const bio = profile?.bio || "Full Stack Developer & Lifelong Learner";
  const about = profile?.about || "";

  const avatar = useMemo(() => {
    const fromDb = profile?.photoURL;
    const fromAuth = user?.photoURL;
    if (fromDb) return fromDb;
    if (fromAuth) return fromAuth;
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=0D2B6B&color=fff;`
  }, [profile, user, displayName]);

  // Demo data for the UI until a full Firestore-based profile is used.
  /*const stats = useMemo(() => {
    return {
      coursesCompleted: 12,
      hoursLearned: 156,
      certificates: 8,
      streakDays: 7,
    };
  }, []);

  const myCourses = useMemo(() => {
    return [
      { title: "Advanced React", progress: 75 },
      { title: "TypeScript", progress: 100 },
      { title: "Web Basics", progress: 100 },
    ];
  }, []);

  const skills = useMemo(() => {
    return [
      { name: "React", level: 85 },
      { name: "Node.js", level: 70 },
      { name: "AWS", level: 55 },
    ];
  }, []);
*/
  const [stats, setStats] = useState({
    coursesCompleted: 0,
    hoursLearned: 0,
    certificates: 0,
    streakDays: 0,
  });

  const [myCourses, setMyCourses] = useState([]);
  const [completedCourses, setCompletedCourses] = useState([]);

  const refreshLearningData = async () => {
    if (!user?.uid) return;

    const [progressDocs, courses] = await Promise.all([
      getUserProgress(user.uid),
      getAllCourses(),
    ]);

    const courseMap = new Map((courses || []).map((c) => [String(c.id), c]));
    const stale = (progressDocs || []).filter((pr) => !courseMap.has(String(pr.courseId || pr.id)));

    if (stale.length > 0) {
      await Promise.all(stale.map((pr) => deleteUserCourseEnrollment(user.uid, pr.courseId || pr.id)));
    }

    const my = (progressDocs || [])
      .filter((pr) => courseMap.has(String(pr.courseId || pr.id)))
      .map((pr) => {
        const c = courseMap.get(String(pr.courseId || pr.id)) || {};
        const pct = Number(pr.progressPct || 0);
        return {
          id: pr.courseId || pr.id,
          title: c.title || pr.courseTitle || "Course",
          progress: pct,
          quizPassed: !!pr.quizPassed,
        };
      })
      .sort((a, b) => (b.progress || 0) - (a.progress || 0));

    setMyCourses(my);

    const completed = my.filter((x) => (Number(x.progress) || 0) >= 100);
    setCompletedCourses(completed);

    const hoursLearned = completed.length * 3;
    const coursesCompleted = completed.length;

    return { hoursLearned, coursesCompleted };
  };






  const achievements = useMemo(() => {
    return [
      { emoji: "🏆", title: "Course Master", desc: "Completed 10+ lessons this month." },
      { emoji: "🚀", title: "Early Adopter", desc: "Joined MicroLab in the first wave." },
    ];
  }, []);

  function getProgressClass(pct) {
    if (pct >= 85) return "progress-bar bg-success";
    if (pct >= 60) return "progress-bar bg-primary";
    if (pct >= 35) return "progress-bar bg-warning";
    return "progress-bar bg-danger";
  }

  useEffect(() => {
    (async () => {
      if (!user) return;

      try {
        let p = await getUserProfile(user.uid);

        if (!p) {
          const role = ADMIN_EMAILS.includes((user.email || "").toLowerCase())
  ? "admin"
  : "student";

await createUserProfile(user.uid, {
  fullname: user.displayName || (user.email ? user.email.split("@")[0] : "User"),
  bio: "Full Stack Developer & Lifelong Learner",
  photoURL: user.photoURL || "",
  email: user.email || "",
  role,
});
        }

        // After creating the profile for the first time, fetch it again to refresh the page state.
        if (!p) p = await getUserProfile(user.uid);

        setProfile(p || null);
        setEditName(p?.fullname || user.displayName || "");
        setEditBio(p?.bio || "Full Stack Developer & Lifelong Learner");
        setEditAbout(p?.about || "");

        const learningStats = await refreshLearningData();

        const streakDays = Number(p?.streakDays || 0);
        setStats((prev) => ({
          ...prev,
          streakDays,
          coursesCompleted: Number(learningStats?.coursesCompleted || 0),
          hoursLearned: Number(learningStats?.hoursLearned || 0),
          certificates: Number(learningStats?.coursesCompleted || 0),
        }));
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  const streakLevel = useMemo(() => {
    const s = Number(stats.streakDays || 0);
    if (s >= 70) return "Advanced";
    if (s >= 20) return "Intermediate";
    return "Beginner";
  }, [stats.streakDays]);








  const closeModal = () => {
    const el = document.getElementById("editProfileModal");
    if (!el) return;
    const modal = window.bootstrap?.Modal.getInstance(el);
    modal?.hide();
  };

  const handleDeleteMyCourse = async () => {
    if (!user?.uid || myCourses.length === 0) return;

    const optionsText = myCourses
      .map((course, index) => `${index + 1}) ${course.title}`)
      .join("\n");

    const answer = window.prompt(`Enter the course number you want to remove from My Courses:\n\n${optionsText}`);
    if (answer == null) return;

    const selectedIndex = Number(answer) - 1;
    const selectedCourse = myCourses[selectedIndex];

    if (!selectedCourse) {
      window.alert("Please enter a valid course number.");
      return;
    }

    if (!window.confirm(`Remove "${selectedCourse.title}" from My Courses?`)) return;

    try {
      await deleteUserCourseEnrollment(user.uid, selectedCourse.id);
      const learningStats = await refreshLearningData();
      setStats((prev) => ({
        ...prev,
        coursesCompleted: Number(learningStats?.coursesCompleted || 0),
        hoursLearned: Number(learningStats?.hoursLearned || 0),
        certificates: Number(learningStats?.coursesCompleted || 0),
      }));
      window.alert("Course removed successfully.");
    } catch (e) {
      window.alert(e?.message || "Failed to remove the course.");
    }
  };

  const onSave = async () => {
    if (!user) return;
    setSaving(true);

    try {
      let newPhotoURL = profile?.photoURL || "";
      if (editAvatarFile) {
        newPhotoURL = await uploadFile(
          editAvatarFile,
          `avatars/${user.uid}/${Date.now()}-${editAvatarFile.name}`
        );
      }

      await updateUserProfile(user.uid, {
        fullname: editName.trim() || displayName,
        bio: editBio.trim() || bio,
        about: (editAbout || "").slice(0, 100),
        photoURL: newPhotoURL,
      });

      const updated = await getUserProfile(user.uid);
      setProfile(updated || null);

      alert("Profile updated ✅");
      closeModal();
    } catch (e) {
      alert(e?.message || "Update failed");
    } finally {
      setSaving(false);
    }
  };

  if (!user) return <div className="container py-5">Please sign in first.</div>;
  if (loading) return <div className="container py-5 text-muted">Loading...</div>;

  return (
    <div className="container py-4">

      {/* HERO */}
      <div className="profile-hero d-flex flex-wrap align-items-center justify-content-between gap-3">
        <div className="d-flex align-items-center gap-3">
          <img className="profile-avatar" src={avatar} alt="avatar" />
          <div>
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <h4 className="m-0 fw-bold">{displayName}</h4>
              <span className="badge-soft">{streakLevel}</span>
              <span className="badge-soft">🔥 {stats.streakDays} day streak</span>
            </div>
            <div className="profile-subtitle">{email}</div>
            <div className="profile-subtitle">{bio}</div>
          </div>
        </div>

        {/* ✅ Keep Edit Profile button as you like */}
        <button
          className="btn btn-hero btn-sm"
          data-bs-toggle="modal"
          data-bs-target="#editProfileModal"
        >
          Edit Profile
        </button>
      </div>

      {/* STATS */}
      <div className="row g-3 mt-2">
        <div className="col-md-3">
          <div className="dash-card">
            <div className="dash-title">Courses Completed</div>
            <div className="dash-value">{stats.coursesCompleted}</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="dash-card">
            <div className="dash-title">Hours Learned</div>
            <div className="dash-value">{stats.hoursLearned}</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="dash-card">
            <div className="dash-title">Certificates</div>
            <div className="dash-value">{stats.certificates}</div>
          </div>
        </div>
        <div className="col-md-3">
          <div className="dash-card">
            <div className="dash-title">Streak</div>
            <div className="dash-value">{stats.streakDays} days</div>
          </div>
        </div>
      </div>

      {/* GRID */}
      <div className="row g-3 mt-1">
        {/* About */}
        <div className="col-lg-8">
          <div className="dash-card">
            <div className="section-title">About</div>
            <div className="muted-text">{about || "(Add a short About from Edit Profile)"}</div>
          </div>
        </div>

        {/* Skills */}
        <div className="col-lg-4">
          <div className="dash-card">
            <div className="section-title">Skills</div>
            {completedCourses.length === 0 ? (
              <div className="text-muted small">Finish a course 100% to see it here ✅</div>
            ) : (
              <div>
                {completedCourses.map((c, idx) => (
                  <div key={c.id}>
                    <div className="d-flex justify-content-between align-items-center py-2">
                      <div className="fw-semibold">{c.title}</div>
                      <span className="badge bg-success">✓</span>
                    </div>
                    {idx !== completedCourses.length - 1 ? (
                      <div style={{ height: 1, background: "#eee" }} />
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* My Courses */}
        <div className="col-lg-8">
          <div className="dash-card">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <div className="section-title m-0">My Courses</div>
              <div className="d-flex gap-2">
                <button className="btn btn-outline-primary btn-sm" onClick={() => nav("/personaldevelopment")}>
                  View Courses
                </button>
                <button className="btn btn-outline-danger btn-sm" onClick={handleDeleteMyCourse} disabled={myCourses.length === 0}>
                  Delete Course
                </button>
              </div>
            </div>

            <div className="d-flex flex-column gap-3">
              {myCourses.length === 0 ? (
                <div className="text-muted small">When you open any course, it will appear here.</div>
              ) : myCourses.map((c) => (
                <div key={c.id}>
                  <div className="d-flex justify-content-between align-items-center mb-1">
                    <div className="course-name">{c.title}</div>
                    <div className="course-pct">{c.progress}%</div>
                  </div>
                  <div className="progress course-progress">
<div className={getProgressClass(c.progress)} style={{ width: `${c.progress}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Achievements */}
        <div className="col-lg-4">
          <div className="dash-card">
            <div className="section-title">Recent Achievements</div>
            <div className="ach-list">
              {achievements.map((a) => (
                <div className="ach-item" key={a.title}>
                  <div className="ach-emoji">{a.emoji}</div>
                  <div>
                    <div className="fw-bold">{a.title}</div>
                    <div className="text-muted" style={{ fontSize: 13 }}>{a.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* EDIT MODAL */}
      <div className="modal fade" id="editProfileModal" tabIndex="-1" aria-hidden="true">
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title">Edit Profile</h5>
              <button className="btn-close" data-bs-dismiss="modal" />
            </div>

            <div className="modal-body">
              <div className="mb-3">
                <label className="form-label">Full Name</label>
                <input className="form-control" value={editName} onChange={(e) => setEditName(e.target.value)} />
              </div>

              <div className="mb-3">
                <label className="form-label">Bio</label>
                <textarea className="form-control" rows={3} value={editBio} onChange={(e) => setEditBio(e.target.value)} />
              </div>

              <div className="mb-3">
                <label className="form-label">About (max 100 chars)</label>
                <textarea
                  className="form-control"
                  rows={2}
                  maxLength={100}
                  value={editAbout}
                  onChange={(e) => setEditAbout(e.target.value)}
                  placeholder="Write something short about you..."
                />
                <div className="form-text">{(editAbout || "").length}/100</div>
              </div>

              <div className="mb-3">
                <label className="form-label">Profile Image</label>
                <input
                  type="file"
                  className="form-control"
                  accept="image/*"
                  onChange={(e) => setEditAvatarFile(e.target.files?.[0] || null)}
                />
              </div>
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" data-bs-dismiss="modal">
                Cancel
              </button>
              <button className="btn btn-primary" type="button" onClick={onSave} disabled={saving}>
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      </div>

    </div>
  );

  
}
              