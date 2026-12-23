import { getApp } from "https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js";
  import {
    getAuth,
    setPersistence,
    browserLocalPersistence,
    onAuthStateChanged,
    GoogleAuthProvider,
    signInWithPopup,
    signOut
  } from "https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js";

  const auth = getAuth(getApp());
  const googleProvider = new GoogleAuthProvider();
  const profileCacheKey = "site-google-profile";
  const lastAccountKey = "site-last-google-account";
  const accountSlotsKey = "site-google-account-slots";
  const maxAccountSlots = 3;

  const readAccountSlots = () => {
    try {
      const slots = JSON.parse(localStorage.getItem(accountSlotsKey) || "[]");
      return Array.isArray(slots) ? slots.slice(0, maxAccountSlots) : [];
    } catch {
      return [];
    }
  };

  const saveAccountSlot = (user) => {
    if (!user) return;
    const slot = {
      uid: user.uid,
      displayName: user.displayName || "",
      email: user.email || "",
      photoURL: user.photoURL || ""
    };
    const slots = readAccountSlots();
    const remaining = slots.filter((item) => item.uid !== slot.uid && item.email !== slot.email);
    localStorage.setItem(accountSlotsKey, JSON.stringify([slot, ...remaining].slice(0, maxAccountSlots)));
  };

  window.getGoogleAccountSlots = () => readAccountSlots();
  window.switchGoogleAccount = async (slot = null) => {
    googleProvider.setCustomParameters(slot?.email
      ? { login_hint: slot.email, prompt: "select_account" }
      : { prompt: "select_account" });
    const result = await signInWithPopup(auth, googleProvider);
    cacheProfile(result.user);
    saveAccountSlot(result.user);
    return result.user;
  };

  const readProfileCache = () => {
    try {
      const profile = JSON.parse(localStorage.getItem(profileCacheKey) || "null");
      return profile && typeof profile === "object" ? profile : null;
    } catch {
      return null;
    }
  };

  const cacheProfile = (user) => {
    try {
      if (user) {
        const profile = {
          displayName: user.displayName || "",
          email: user.email || "",
          photoURL: user.photoURL || ""
        };
        localStorage.setItem(profileCacheKey, JSON.stringify(profile));
        if (user.email) localStorage.setItem(lastAccountKey, user.email);
        saveAccountSlot(user);
      } else {
        localStorage.removeItem(profileCacheKey);
      }
    } catch {}
  };

  const applyCachedProfile = () => {
    const profile = readProfileCache();
    if (!profile) return;
    const profileAvatar = document.getElementById("videoSidebarAvatar");
    const avatarImage = profileAvatar?.querySelector("img");
    const avatarInitial = profileAvatar?.querySelector(".video-side-profile-initial");
    if (avatarInitial) {
      avatarInitial.textContent = (profile.displayName || profile.email || "P").trim().charAt(0).toUpperCase();
    }
    if (profileAvatar && avatarImage && profile.photoURL) {
      try {
        const photoUrl = new URL(profile.photoURL);
        if (photoUrl.hostname === "lh3.googleusercontent.com" && !photoUrl.searchParams.has("sz")) {
          photoUrl.searchParams.set("sz", "96");
        }
        avatarImage.onload = () => profileAvatar.classList.add("has-photo");
        avatarImage.onerror = () => profileAvatar.classList.remove("has-photo");
        avatarImage.src = photoUrl.href;
      } catch {}
    }
  };

  applyCachedProfile();

  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch (error) {
    console.warn("Persistensi login lokal tidak tersedia:", error);
  }

  onAuthStateChanged(auth, (user) => {
    cacheProfile(user);
    const profileLoginButton = document.getElementById("profileLoginButton");
    window.userSignedIn = Boolean(user);
    window.siteCurrentUser = user || null;
    window.dispatchEvent(new CustomEvent("site-auth-state-change", { detail: { signedIn: Boolean(user) } }));

    const profileAvatar = document.getElementById("videoSidebarAvatar");
    const avatarImage = profileAvatar?.querySelector("img");
    const avatarInitial = profileAvatar?.querySelector(".video-side-profile-initial");
    const initial = (user?.displayName || user?.email || "P").trim().charAt(0).toUpperCase();
    if (avatarInitial) avatarInitial.textContent = initial;
    if (profileAvatar && avatarImage) {
      if (user?.photoURL) {
        avatarImage.onload = () => {
          profileAvatar.classList.add("has-photo");
        };
        avatarImage.onerror = () => {
          profileAvatar.classList.remove("has-photo");
          avatarImage.removeAttribute("src");
        };
        try {
          const photoUrl = new URL(user.photoURL);
          if (photoUrl.hostname === "lh3.googleusercontent.com" && !photoUrl.searchParams.has("sz")) {
            photoUrl.searchParams.set("sz", "96");
          }
          avatarImage.src = photoUrl.href;
        } catch {
          avatarImage.src = user.photoURL;
        }
      } else {
        profileAvatar.classList.remove("has-photo");
        avatarImage.removeAttribute("src");
      }
    }

    if (!user) {
      window.__loginInProgress = false;
      if (profileLoginButton) {
        profileLoginButton.disabled = false;
        profileLoginButton.textContent = "Login";
      }
      profileLoginButton.hidden = false;
      return;
    }

    profileLoginButton.hidden = true;
    try { if (localStorage.getItem("site-audio-autoplay-approved") === "true") window.openSite(); } catch {}
  });

  window.logoutGoogle = async function () { await signOut(auth); };

  window.loginGoogle = async function () {
    const resetLoginButton = () => {
      window.__loginInProgress = false;
      const profileLoginButton = document.getElementById("profileLoginButton");
      if (profileLoginButton) {
        profileLoginButton.disabled = false;
        profileLoginButton.textContent = "Login";
      }
    };
    try {
      window.__loginInProgress = true;
      const profileLoginButton = document.getElementById("profileLoginButton");
      if (profileLoginButton) {
        profileLoginButton.disabled = true;
        profileLoginButton.textContent = "Sedang masuk...";
      }
      let lastAccount = "";
      try { lastAccount = localStorage.getItem(lastAccountKey) || ""; } catch {}
      googleProvider.setCustomParameters(lastAccount
        ? { login_hint: lastAccount }
        : {});
      try { localStorage.setItem("site-audio-autoplay-approved", "true"); } catch {}
      const result = await signInWithPopup(auth, googleProvider);
      cacheProfile(result.user);
      window.openSite?.(true);
      const nama = result.user.displayName || result.user.email || "pengunjung";
      const teks = document.getElementById("teks");
      if (teks) teks.textContent = `Halo, ${nama}`;
      resetLoginButton();
    } catch (error) {
      console.error("Login Google gagal:", error);
      resetLoginButton();
      if (error?.code === "auth/popup-closed-by-user" ||
          error?.code === "auth/cancelled-popup-request") {
        return;
      }
      const message = error?.code === "auth/popup-blocked"
        ? "Popup diblokir browser. Izinkan popup untuk login."
        : "Login Google belum berhasil. Pastikan popup tidak diblokir, lalu coba lagi.";
      alert(message);
    }
  };
