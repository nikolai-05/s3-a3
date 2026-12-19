import { onAuthStateChanged, signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth, firebaseConfigured } from "./firebase.js";

const form = document.querySelector("#login-form");
const status = document.querySelector("#login-status");
const button = document.querySelector("#login-button");

if (!firebaseConfigured) {
  status.textContent = "Firebase is not configured yet. Add your project settings in js/firebase-config.js.";
  button.disabled = true;
} else {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      window.location.replace("admin.html");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = "";
    button.disabled = true;
    const formData = new FormData(form);

    try {
      await signInWithEmailAndPassword(auth, formData.get("email"), formData.get("password"));
      window.location.replace("admin.html");
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
}
