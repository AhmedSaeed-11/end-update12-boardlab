import { db, storage } from "./firebase.js";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  query,
  updateDoc,
  deleteDoc,
  orderBy,
  onSnapshot,
  increment,
  serverTimestamp,
  limit,
  where,
  runTransaction,
  writeBatch,
  deleteField,
} from "firebase/firestore";

import { ref, uploadBytes, getDownloadURL } from "firebase/storage";

const USERS_COLUT = "users";
const LESSONS_COLUT = "lessons";
const COMMUNITY_THREADS_COLUT = "threads";
export const BLOG_COLLECTION = "posts";
const COURSES_COL = "courses";
const BLOCKED_ACCOUNTS_COL = "blockedAccounts";

async function getAll(colName) {
  const q = query(collection(db, colName));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function getById(colName, id) {
  const r = doc(db, colName, id);
  const snap = await getDoc(r);
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

async function create(colName, data) {
  const payload = { ...data, createdAt: new Date().toISOString() };
  const r = await addDoc(collection(db, colName), payload);
  return { id: r.id, ...payload };
}

export async function getAllLessons() {
  return await getAll(LESSONS_COLUT);
}
export async function getLessonById(coursesId) {
  return await getById(LESSONS_COLUT, coursesId);
}
export async function createLesson(lessonData) {
  return await create(LESSONS_COLUT, lessonData);
}

export async function getCourseQuizzes(courseId) {
  const q = query(collection(db, "courses", courseId, "quizzes"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function addCourseQuestion(courseId, qData) {
  const payload = {
    ...qData,
    randomKey: Math.random(),
    createdAt: new Date().toISOString(),
  };
  const refDoc = await addDoc(collection(db, "courses", courseId, "questions"), payload);
  return { id: refDoc.id, ...payload };
}

export async function bulkAddCourseQuestions(courseId, questions) {
  const results = [];
  for (const q of questions) {
    results.push(await addCourseQuestion(courseId, q));
  }
  return results;
}

export async function getRandomQuestions(courseId, n = 10) {
  const questionsCol = collection(db, "courses", courseId, "questions");
  const r = Math.random();

  const q1 = query(questionsCol, where("randomKey", ">=", r), limit(n));
  const snap1 = await getDocs(q1);
  let items = snap1.docs.map((d) => ({ id: d.id, ...d.data() }));

  if (items.length < n) {
    const q2 = query(questionsCol, where("randomKey", "<", r), limit(n - items.length));
    const snap2 = await getDocs(q2);
    items = items.concat(snap2.docs.map((d) => ({ id: d.id, ...d.data() })));
  }

  return items.map((q) => {
    const indexed = (q.options || []).map((opt, idx) => ({ opt, idx }));
    for (let i = indexed.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
    }
    const options = indexed.map((x) => x.opt);
    const correctIndex = indexed.findIndex((x) => x.idx === q.correctIndex);
    return { ...q, options, correctIndex };
  });
}

export function gradeQuiz(questions, answersById) {
  let score = 0;
  for (const q of questions) {
    const ans = answersById[q.id];
    if (typeof ans === "number" && ans === q.correctIndex) score++;
  }
  return { score, total: questions.length };
}

export async function getAttemptInfo(userId, courseId) {
  const refDoc = doc(db, "users", userId, "attempts", courseId);
  const snap = await getDoc(refDoc);
  if (!snap.exists()) return { attempts: 0, remaining: 3, locked: false };

  const data = snap.data() || {};
  const attempts = data.attempts ?? 0;
  const lockedAt = data.lockedAt || null;

  return {
    attempts,
    remaining: Math.max(0, 3 - attempts),
    locked: Boolean(lockedAt) && attempts >= 3,
    lockedAt,
  };
}

export async function lockQuizAttempts(userId, courseId) {
  const attemptRef = doc(db, "users", userId, "attempts", courseId);
  const nowIso = new Date().toISOString();
  await setDoc(attemptRef, { attempts: 3, lockedAt: nowIso, updatedAt: nowIso }, { merge: true });
}

export async function tryUnlockQuizAttemptsAfterContent(userId, courseId) {
  const attemptRef = doc(db, "users", userId, "attempts", courseId);
  const progressRef = doc(db, "users", userId, "progress", courseId);

  const [aSnap, pSnap] = await Promise.all([getDoc(attemptRef), getDoc(progressRef)]);
  if (!aSnap.exists()) return false;

  const a = aSnap.data() || {};
  const lockedAt = a.lockedAt;
  const attempts = a.attempts ?? 0;

  if (!lockedAt || attempts < 3) return false;
  if (!pSnap.exists()) return false;

  const p = pSnap.data() || {};
  const hasResetCycle = Boolean(p.quizResetStartAt || p.quizResetCompletedAt);
  const startAt = hasResetCycle ? p.quizResetStartAt || null : p.contentStartAt || null;
  const doneAt = hasResetCycle ? p.quizResetCompletedAt || null : p.contentCompletedAt || null;

  const rereadCompleted = Boolean(doneAt && doneAt > lockedAt);
  const rereadStarted = Boolean(startAt && startAt > lockedAt);

  if (rereadCompleted && (rereadStarted || doneAt > lockedAt)) {
    const nowIso = new Date().toISOString();
    await setDoc(attemptRef, { attempts: 0, lockedAt: deleteField(), updatedAt: nowIso }, { merge: true });
    return true;
  }

  return false;
}

export async function claimQuizAttempt(userId, courseId) {
  const attemptRef = doc(db, "users", userId, "attempts", courseId);
  const progressRef = doc(db, "users", userId, "progress", courseId);
  const nowIso = new Date().toISOString();

  const attemptNumber = await runTransaction(db, async (tx) => {
    const snap = await tx.get(attemptRef);
    const pSnap = await tx.get(progressRef);

    const progress = pSnap.exists() ? pSnap.data() || {} : {};
    const hasResetCycle = Boolean(progress.quizResetStartAt || progress.quizResetCompletedAt);
    const contentStartAt = hasResetCycle ? progress.quizResetStartAt || null : progress.contentStartAt || null;
    const contentCompletedAt = hasResetCycle ? progress.quizResetCompletedAt || null : progress.contentCompletedAt || null;

    if (!snap.exists()) {
      tx.set(attemptRef, { attempts: 1, updatedAt: nowIso });
      return 1;
    }

    const data = snap.data() || {};
    const current = data.attempts ?? 0;
    const lockedAt = data.lockedAt || null;

    if (current >= 3) {
      if (lockedAt) {
        const canUnlock = Boolean(contentCompletedAt && contentCompletedAt > lockedAt && ((contentStartAt && contentStartAt > lockedAt) || contentCompletedAt > lockedAt));

        if (canUnlock) {
          tx.set(attemptRef, { attempts: 1, lockedAt: deleteField(), updatedAt: nowIso }, { merge: true });
          return 1;
        }
      }
      throw new Error("You have reached the maximum number of attempts.");
    }

    const next = current + 1;
    tx.set(attemptRef, { attempts: next, updatedAt: nowIso }, { merge: true });
    return next;
  });

  return attemptNumber;
}

export async function markCourseContentStarted(userId, courseId) {
  await setDoc(
    doc(db, "users", userId, "progress", courseId),
    { contentStartAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    { merge: true }
  );
}

export async function markCourseContentCompleted(userId, courseId) {
  await setDoc(
    doc(db, "users", userId, "progress", courseId),
    { contentCompletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    { merge: true }
  );
}

export async function getCourseQuestions(courseId) {
  const colRef = collection(db, "courses", courseId, "questions");
  const snap = await getDocs(query(colRef, orderBy("createdAt", "asc")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function deleteCourseQuestion(courseId, questionId) {
  return await deleteDoc(doc(db, "courses", courseId, "questions", questionId));
}

export async function updateCourseQuestion(courseId, questionId, data) {
  return await updateDoc(doc(db, "courses", courseId, "questions", questionId), data);
}

export async function deleteAllCourseQuestions(courseId) {
  const colRef = collection(db, "courses", courseId, "questions");
  const snap = await getDocs(colRef);
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return snap.size;
}

export async function submitQuizAttempt(data) {
  return await create("submissions", {
    ...data,
    submittedAt: new Date().toISOString(),
  });
}

export async function createCourseThread(courseId, title, desc, authorName) {
  return await create("threads", {
    courseId,
    title,
    desc,
    author: authorName,
    replies: 0,
    views: 0,
    date: new Date().toISOString(),
  });
}

export async function getCourseThreads(courseId) {
  const q = query(collection(db, "threads"), orderBy("date", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => String(t.courseId) === String(courseId));
}

export async function getUserProfile(uid) {
  return await getById(USERS_COLUT, uid);
}

export async function createUserProfile(uid, data) {
  await setDoc(doc(db, USERS_COLUT, uid), { ...data, createdAt: new Date().toISOString() }, { merge: true });
  return { id: uid, ...data };
}

export async function updateUserProfile(uid, data) {
  await setDoc(doc(db, USERS_COLUT, uid), { ...data, updatedAt: new Date().toISOString() }, { merge: true });
}

export async function createPost(data) {
  return await create(BLOG_COLLECTION, {
    title: (data.title || "").trim(),
    content: (data.content || "").trim(),
    coverUrl: (data.coverUrl || "").trim(),
    courseId: data.courseId || "",
    courseName: (data.courseName || "").trim() || "General",
    authorId: data.authorId || "",
    authorEmail: data.authorEmail || "",
    authorName: data.authorName || "User",
    date: new Date().toISOString(),
  });
}

export async function getPosts() {
  const q = query(collection(db, BLOG_COLLECTION), orderBy("date", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function updatePost(id, data) {
  await updateDoc(doc(db, BLOG_COLLECTION, id), {
    ...data,
    updatedAt: new Date().toISOString(),
  });
}

export async function deletePost(id) {
  await deleteDoc(doc(db, BLOG_COLLECTION, id));
}

export async function getPostById(id) {
  return await getById(BLOG_COLLECTION, id);
}

export async function deleteThread(id) {
  const batch = writeBatch(db);
  const threadRef = doc(db, COMMUNITY_THREADS_COLUT, id);
  const repliesSnap = await getDocs(collection(db, COMMUNITY_THREADS_COLUT, id, "replies"));
  repliesSnap.docs.forEach((replyDoc) => batch.delete(replyDoc.ref));
  batch.delete(threadRef);
  await batch.commit();
}

export async function updateThread(id, data) {
  await updateDoc(doc(db, COMMUNITY_THREADS_COLUT, id), {
    ...data,
    updatedAt: new Date().toISOString(),
  });
}

export async function createThread({
  title,
  desc,
  authorName,
  authorEmail = "",
  category = "General Discussion",
  courseId = "",
  courseName = "General",
  imageUrl = "",
  authorUid = "",
}) {
  return await create(COMMUNITY_THREADS_COLUT, {
    title: (title || "").trim(),
    desc: (desc || "").trim(),
    category: (category || "General Discussion").trim(),
    courseId: courseId || "",
    courseName: (courseName || "General").trim() || "General",
    imageUrl: (imageUrl || "").trim(),
    author: authorName || "User",
    authorEmail: (authorEmail || "").trim().toLowerCase(),
    authorUid: (authorUid || "").trim(),
    replies: 0,
    views: 0,
    date: new Date().toISOString(),
  });
}

export function subscribeToThreads(callback) {
  const q = query(collection(db, COMMUNITY_THREADS_COLUT), orderBy("date", "desc"));
  return onSnapshot(q, (snapshot) => {
    const threads = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
    callback(threads);
  });
}

export async function getRecentThreads(limitNum = 3) {
  const q = query(collection(db, "threads"), orderBy("date", "desc"), limit(limitNum));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function uploadFile(file, path) {
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file);
  return await getDownloadURL(snapshot.ref);
}

export async function getAllCourses() {
  const snap = await getDocs(collection(db, COURSES_COL));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function getCourseById(courseId) {
  const r = doc(db, COURSES_COL, courseId);
  const snap = await getDoc(r);
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function createCourse(courseData) {
  const payload = {
    title: (courseData.title || "").trim(),
    description: (courseData.description || "").trim(),
    level: (courseData.level || "").trim(),
    contentMdUrl: (courseData.contentMdUrl || "").trim(),
    contentMdText: courseData.contentMdText || "",
    arCourseKey: (courseData.arCourseKey || "").trim(),
    arApkUrl: (courseData.arApkUrl || courseData.apkUrl || "").trim(),
    arApkLabel: (courseData.arApkLabel || courseData.apkLabel || "").trim(),
    arDeepLink: (courseData.arDeepLink || courseData.appDeepLink || "").trim(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const refDoc = await addDoc(collection(db, COURSES_COL), payload);
  return { id: refDoc.id, ...payload };
}

export async function updateCourse(courseId, data) {
  const payload = {
    ...data,
    title: (data.title || "").trim(),
    description: (data.description || "").trim(),
    level: (data.level || "").trim(),
    contentMdUrl: (data.contentMdUrl || "").trim(),
    contentMdText: data.contentMdText || "",
    arCourseKey: (data.arCourseKey || "").trim(),
    arApkUrl: (data.arApkUrl || data.apkUrl || "").trim(),
    arApkLabel: (data.arApkLabel || data.apkLabel || "").trim(),
    arDeepLink: (data.arDeepLink || data.appDeepLink || "").trim(),
    updatedAt: new Date().toISOString(),
  };
  await updateDoc(doc(db, COURSES_COL, courseId), payload);
  return true;
}

export async function deleteUserCourseEnrollment(uid, courseId) {
  const subcols = ["progress", "grades", "attempts"];
  await Promise.all(
    subcols.map((sub) => deleteDoc(doc(db, "users", uid, sub, courseId)).catch(() => {}))
  );
  return true;
}

export async function deleteCourse(courseId) {
  const usersSnap = await getDocs(collection(db, "users"));
  const batch = writeBatch(db);

  batch.delete(doc(db, COURSES_COL, courseId));

  const questionSnap = await getDocs(collection(db, COURSES_COL, courseId, "questions"));
  questionSnap.docs.forEach((d) => batch.delete(d.ref));

  const quizSnap = await getDocs(collection(db, COURSES_COL, courseId, "quizzes"));
  quizSnap.docs.forEach((d) => batch.delete(d.ref));

  usersSnap.docs.forEach((userDoc) => {
    ["progress", "grades", "attempts"].forEach((sub) => {
      batch.delete(doc(db, "users", userDoc.id, sub, courseId));
    });
  });

  await batch.commit();
  return true;
}

export async function ensureUserProfile(uid, data) {
  const existing = await getUserProfile(uid);
  if (existing) return existing;

  await createUserProfile(uid, {
    fullname: data?.fullname || "User",
    bio: data?.bio || "Full Stack Developer & Lifelong Learner",
    photoURL: data?.photoURL || "",
  });

  return await getUserProfile(uid);
}

export async function getThreadById(threadId) {
  const r = doc(db, "threads", threadId);
  const snap = await getDoc(r);
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function incrementThreadViews(threadId) {
  await updateDoc(doc(db, "threads", threadId), {
    views: increment(1),
  });
}

export function subscribeToReplies(threadId, callback) {
  const q = query(collection(db, "threads", threadId, "replies"), orderBy("date", "asc"));
  return onSnapshot(q, (snapshot) => {
    const replies = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
    callback(replies);
  });
}

export async function addReply(threadId, replyData, legacyAuthorName) {
  const normalized =
    typeof replyData === "string"
      ? { text: replyData, author: legacyAuthorName || "User", authorEmail: "", authorUid: "" }
      : {
          text: replyData?.text || "",
          author: replyData?.author || "User",
          authorEmail: (replyData?.authorEmail || "").trim().toLowerCase(),
          authorUid: (replyData?.authorUid || "").trim(),
          imageUrl: replyData?.imageUrl || "",
        };

  await addDoc(collection(db, "threads", threadId, "replies"), {
    ...normalized,
    date: new Date().toISOString(),
    createdAt: serverTimestamp(),
  });

  await updateDoc(doc(db, "threads", threadId), {
    replies: increment(1),
  });

  return { success: true };
}

export async function updateReply(threadId, replyId, data) {
  await updateDoc(doc(db, "threads", threadId, "replies", replyId), {
    ...data,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteReply(threadId, replyId) {
  await deleteDoc(doc(db, "threads", threadId, "replies", replyId));
  await updateDoc(doc(db, "threads", threadId), {
    replies: increment(-1),
  });
}

export async function getReplies(threadId) {
  const q = query(collection(db, "threads", threadId, "replies"), orderBy("date", "asc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}


export async function updateFinalGrade(userId, courseId, score, total) {
  const gradeRef = doc(db, "users", userId, "grades", courseId);
  const snap = await getDoc(gradeRef);
  const prev = snap.exists() ? snap.data() || {} : {};
  const previousBest = Number(prev.bestScore || 0);
  const nextBest = Math.max(previousBest, Number(score || 0));

  await setDoc(
    gradeRef,
    {
      courseId,
      bestScore: nextBest,
      latestScore: Number(score || 0),
      total: Number(total || 0),
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return nextBest;
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export async function getBlockedAccountByEmail(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return null;

  const blockedRef = doc(db, BLOCKED_ACCOUNTS_COL, normalizedEmail);
  const snap = await getDoc(blockedRef);
  if (!snap.exists()) return null;

  return { id: snap.id, ...snap.data() };
}

export async function blockAccountByEmail(email, adminMessage) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("Email is required.");

  const payload = {
    email: normalizedEmail,
    message: String(adminMessage || "").trim(),
    blocked: true,
    updatedAt: new Date().toISOString(),
  };

  await setDoc(doc(db, BLOCKED_ACCOUNTS_COL, normalizedEmail), payload, { merge: true });
  return { id: normalizedEmail, ...payload };
}

export async function unblockAccountByEmail(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("Email is required.");
  await deleteDoc(doc(db, BLOCKED_ACCOUNTS_COL, normalizedEmail));
  return true;
}

export async function getBlockedAccounts() {
  const q = query(collection(db, BLOCKED_ACCOUNTS_COL), orderBy("updatedAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getAllSubmissions() {
  let snap;
  try {
    const q = query(collection(db, "submissions"), orderBy("submittedAt", "desc"));
    snap = await getDocs(q);
  } catch (e) {
    snap = await getDocs(collection(db, "submissions"));
  }

  const subs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const uniqueUserIds = [...new Set(subs.map((s) => s.userId).filter(Boolean))];

  const userMap = {};
  await Promise.all(
    uniqueUserIds.map(async (uid) => {
      try {
        const u = await getDoc(doc(db, "users", uid));
        if (u.exists()) userMap[uid] = u.data();
      } catch (e) {
        // ignore
      }
    })
  );

  return subs.map((s) => {
    const u = s.userId ? userMap[s.userId] : null;
    return {
      ...s,
      email: s.email || u?.email || "-",
      displayName: u?.displayName || "-",
    };
  });
}

export async function getUserProgress(uid) {
  const snap = await getDocs(collection(db, "users", uid, "progress"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function upsertUserProgress(uid, courseId, data) {
  await setDoc(doc(db, "users", uid, "progress", courseId), { courseId, ...data, updatedAt: serverTimestamp() }, { merge: true });
}

export async function updateUserStreak(uid) {
  const refDoc = doc(db, "users", uid);
  const snap = await getDoc(refDoc);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  let streakDays = 1;
  let lastActiveAt = null;

  if (snap.exists()) {
    const data = snap.data() || {};
    streakDays = Number(data.streakDays || 0) || 0;
    lastActiveAt = data.lastActiveAt || null;

    if (lastActiveAt) {
      const last = new Date(lastActiveAt);
      const lastDay = new Date(last.getFullYear(), last.getMonth(), last.getDate());
      const diffDays = Math.round((today - lastDay) / (1000 * 60 * 60 * 24));

      if (diffDays === 0) {
      } else if (diffDays === 1) {
        streakDays = (Number(streakDays) || 0) + 1;
      } else {
        streakDays = 1;
      }
    } else {
      streakDays = 1;
    }
  }

  await setDoc(refDoc, { streakDays, lastActiveAt: now.toISOString(), updatedAt: now.toISOString() }, { merge: true });

  return { streakDays };
}

export async function deleteUserData(uid) {
  const subcols = ["progress", "grades", "attempts"];
  for (const sub of subcols) {
    const snap = await getDocs(collection(db, "users", uid, sub));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  }
  await deleteDoc(doc(db, "users", uid));
  return true;
}
