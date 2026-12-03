// Account panel (top of the Profile page). Talks to src/cloud.js.
import {
  initCloud,
  onCloudChange,
  signInGoogle,
  signInEmail,
  signUpEmail,
  resetPassword,
  logOut,
  getNick,
  nickReady,
  nickFailed,
  saveName,
  checkName,
} from "./cloud.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

// XP -> level: level n needs 100 * (n-1)^2 XP in total.
export function levelFromXp(xp) {
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
  const base = 100 * (level - 1) ** 2;
  const next = 100 * level ** 2;
  return { level, base, next, pct: ((xp - base) / (next - base)) * 100 };
}

function readXp() {
  try {
    return Math.max(
      0,
      Number(JSON.parse(localStorage.getItem("azurite-xp"))) || 0,
    );
  } catch {
    return 0;
  }
}

export function renderLevel() {
  const xp = readXp();
  const { level, next, pct } = levelFromXp(xp);
  const set = (id, t) => {
    const el = document.getElementById(id);
    if (el) el.textContent = t;
  };
  set("account-level", `Level ${level}`);
  set("account-xp", `${xp} / ${next} XP`);
  const fill = document.getElementById("account-level-fill");
  if (fill) fill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
}

export function initAccountUi() {
  const panel = document.getElementById("account-panel");
  const modal = document.getElementById("account-modal");
  if (!panel || !modal) return;
  const $ = (id) => document.getElementById(id);
  const out = $("account-signed-out");
  const inn = $("account-signed-in");
  const msg = $("account-message");
  const email = $("account-email");
  const pass = $("account-password");

  // ---- name step (inside this same window) ----
  // mode "signup": after e-mail and password, before the account is created.
  // mode "profile": the account has no name yet (first Google sign-in, older accounts); it cannot be skipped.
  const card = modal.querySelector(".account-card");
  const title = card?.querySelector("h2");
  const closeBtn = $("account-close");
  const step = document.createElement("div");
  step.hidden = true;
  step.innerHTML = `<p class="account-note">This is the name other players see. It is unique: 3 to 16 letters, numbers or underscores. Your real name and e-mail stay private.</p>
    <input type="text" id="account-nickname" maxlength="16" autocomplete="off" placeholder="e.g. Numan_TR" />
    <div class="account-row">
      <button type="button" id="account-name-back">Back</button>
      <button type="button" id="account-name-go">Create account</button>
    </div>`;
  msg.before(step);
  const nameInput = step.querySelector("#account-nickname");
  const nameBack = step.querySelector("#account-name-back");
  const nameGo = step.querySelector("#account-name-go");
  let nameMode = null;
  let lastStatus = { state: "signed-out", message: "" };
  const holders = () =>
    [...card.children].filter(
      (el) => el !== step && el !== title && el !== closeBtn && el !== msg,
    );
  const say = (t, state = "error") => {
    msg.textContent = t;
    msg.dataset.state = state;
  };

  function showNameStep(mode, note = "") {
    nameMode = mode;
    holders().forEach((el) => {
      el.dataset.wasHidden = el.hidden ? "1" : "0";
      el.hidden = true;
    });
    title.textContent = "Choose your name";
    step.hidden = false;
    nameBack.hidden = mode !== "signup";
    nameGo.textContent = mode === "signup" ? "Create account" : "Save";
    nameGo.disabled = false;
    if (closeBtn) closeBtn.hidden = mode === "profile";
    modal.hidden = false;
    say(note, "error");
    nameInput.focus();
  }
  function hideNameStep() {
    nameMode = null;
    if (step.hidden) return;
    step.hidden = true;
    holders().forEach((el) => {
      el.hidden = el.dataset.wasHidden === "1";
    });
    title.textContent = "Sign in";
    if (closeBtn) closeBtn.hidden = false;
  }

  const open = () => (modal.hidden = false);
  const close = () => {
    if (nameMode === "profile") return; // a name is required
    modal.hidden = true;
    hideNameStep();
  };
  $("account-open")?.addEventListener("click", open);
  $("account-close")?.addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) close();
  });

  $("account-google")?.addEventListener("click", signInGoogle);
  $("account-signin")?.addEventListener("click", () =>
    signInEmail(email.value.trim(), pass.value),
  );
  // "Create account": check e-mail and password, then ask for the name, then create everything together.
  $("account-signup")?.addEventListener("click", () => {
    const em = email.value.trim();
    if (!em) return (say("Enter your e-mail address."), email.focus());
    if (!EMAIL_RE.test(em) || em.length > 254)
      return (
        say(
          "That e-mail address does not look right. Example: name@example.com",
        ),
        email.focus()
      );
    if (!pass.value) return (say("Enter a password."), pass.focus());
    if (pass.value.length < 6)
      return say("Password must be at least 6 characters.");
    showNameStep("signup");
  });
  nameBack.addEventListener("click", () => {
    hideNameStep();
    say("", "signed-out");
  });
  const submitName = async () => {
    const name = nameInput.value.trim();
    const err = await checkName(name);
    if (err) return (say(err), nameInput.focus());
    nameGo.disabled = true;
    say("", "syncing");
    if (nameMode === "signup") {
      const ok = await signUpEmail(email.value.trim(), pass.value, name);
      nameGo.disabled = false;
      if (!ok) {
        hideNameStep(); // back to the form, with the reason (e-mail already used, ...)
        say(
          lastStatus.message || "Could not create the account.",
          lastStatus.state,
        );
      }
    } else {
      try {
        await saveName(name);
        nameMode = null;
        hideNameStep();
        modal.hidden = true;
      } catch (e) {
        nameGo.disabled = false;
        say(e.message);
      }
    }
  };
  nameGo.addEventListener("click", submitName);
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitName();
  });
  $("account-reset")?.addEventListener("click", () => {
    if (!email.value.trim()) {
      msg.textContent = "Type your e-mail first.";
      msg.dataset.state = "error";
      return;
    }
    resetPassword(email.value.trim());
  });
  $("account-signout")?.addEventListener("click", logOut);
  pass?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") signInEmail(email.value.trim(), pass.value);
  });

  onCloudChange((status, user) => {
    lastStatus = status;
    const signedIn = !!user;
    out.hidden = signedIn;
    inn.hidden = !signedIn;
    if (signedIn) {
      close();
      const name =
        getNick() || user.displayName || (user.email || "Player").split("@")[0];
      $("account-name").textContent = name;
      $("account-email-label").textContent = user.email || "";
      const av = $("account-avatar");
      av.innerHTML = "";
      if (user.photoURL) {
        const img = document.createElement("img");
        img.src = user.photoURL;
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        av.appendChild(img);
      } else {
        av.textContent = name.trim().charAt(0).toUpperCase() || "?";
      }
      renderLevel();
      // No name yet: ask for it. Every account needs one (it is shown instead of the e-mail).
      if (nickReady() && !nickFailed() && !getNick() && !nameMode)
        showNameStep("profile", status.state === "error" ? status.message : "");
    }
    if (!signedIn && nameMode === "profile") {
      nameMode = null; // signed out while the name window was open
      hideNameStep();
      modal.hidden = true;
    }
    if (!nameMode) {
      msg.textContent = status.message || "";
      msg.dataset.state = status.state;
    }
  });

  window.addEventListener("storage", renderLevel);
  initCloud();
}
