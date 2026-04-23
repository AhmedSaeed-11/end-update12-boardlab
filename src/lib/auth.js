import { sendPasswordResetEmail, signOut } from "firebase/auth";
import { auth } from "./firebase";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { getBlockedAccountByEmail } from "./db";

const googleProvider = new GoogleAuthProvider();

export async function registerUser(email, password, fullname) {
  try {
    const blocked = await getBlockedAccountByEmail(email);
    if (blocked?.blocked) {
      return { success: false, error: blocked.message || "This account has been disabled by the admin.", blocked: true };
    }

    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;

    if (fullname) {
      await updateProfile(user, { displayName: fullname });
    }

    return { success: true, user };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function loginUser(email, password) {
  try {
    const blocked = await getBlockedAccountByEmail(email);
    if (blocked?.blocked) {
      return { success: false, error: blocked.message || "This account has been disabled by the admin.", blocked: true };
    }

    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    return { success: true, user: userCredential.user };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function googleLogin() {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const blocked = await getBlockedAccountByEmail(result.user?.email);

    if (blocked?.blocked) {
      await signOut(auth);
      return { success: false, error: blocked.message || "This account has been disabled by the admin.", blocked: true };
    }

    return { success: true, user: result.user };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function resetPassword(email) {
  try {
    await sendPasswordResetEmail(auth, email);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}