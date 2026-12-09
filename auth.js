function tr(key) {
  return window.koskuI18n ? window.koskuI18n.t(key) : key;
}

function getClientId() {
  return window.KosKuUtils?.getClientId() || crypto.randomUUID();
}

async function requestApi(path, body) {
  try {
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Kosku-Client": getClientId()
      },
      body: JSON.stringify({ ...body, clientId: getClientId() })
    });
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      throw new Error("KosKu PHP API tidak tersedia.");
    }
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error || "Permintaan ke server gagal.");
      error.status = response.status;
      throw error;
    }
    return result;
  } catch (error) {
    if (error.status) throw error;
    if (!path.includes("api.php")) throw error;
    const action = new URL(path, window.location.href).searchParams.get("action");
    if (action.startsWith("support-")) {
      throw new Error("Chat dengan admin untuk bantuan sandi memerlukan koneksi ke server KosKu.");
    }
    if (action === "register") {
      const accounts = JSON.parse(localStorage.getItem("kosku-static-accounts") || "[]");
      if (!Array.isArray(accounts)) throw new Error(tr("auth.storageError"));
      if (accounts.some(account => account.email === body.email)) throw new Error("Email sudah digunakan.");
      if (!crypto.subtle) throw new Error(tr("auth.storageError"));
      const account = {
        id: accounts.length + 1,
        name: body.name,
        email: body.email,
        role: body.role,
        avatar: null,
        phone: "",
        createdAt: new Date().toISOString(),
        ...await window.KosKuUtils.createPasswordCredential(body.password)
      };
      accounts.push(account);
      localStorage.setItem("kosku-static-accounts", JSON.stringify(accounts));
      localStorage.setItem("kosku-static-account", JSON.stringify({
        id: account.id,
        name: account.name,
        email: account.email,
        role: account.role,
        avatar: account.avatar || null,
        phone: account.phone || "",
        createdAt: account.createdAt || ""
      }));
      return { ok: true };
    }
    if (action === "login") {
      const account = await verifyLegacyAccount(body.email, body.password);
      if (!account) {
        const accounts = JSON.parse(localStorage.getItem("kosku-static-accounts") || "[]");
        const item = Array.isArray(accounts)
          ? accounts.find(candidate => candidate.email === body.email && candidate.passwordSalt && candidate.passwordHash)
          : null;
        if (!item) {
          const loginError = new Error("Email atau kata sandi salah.");
          loginError.status = 401;
          throw loginError;
        }
        const valid = await verifyStoredAccount(item, body.password);
        if (!valid) {
          const loginError = new Error("Email atau kata sandi salah.");
          loginError.status = 401;
          throw loginError;
        }
        localStorage.setItem("kosku-static-account", JSON.stringify({
          id: item.id,
          name: item.name,
          email: item.email,
          role: item.role,
          avatar: item.avatar || null,
          phone: item.phone || "",
          createdAt: item.createdAt || ""
        }));
        return { ok: true };
      }
      localStorage.setItem("kosku-static-account", JSON.stringify({
        id: account.id,
        name: account.name,
        email: account.email,
        role: account.role,
        avatar: account.avatar || null,
        phone: account.phone || "",
        createdAt: account.createdAt || ""
      }));
      return { ok: true };
    }
    throw error;
  }
}

function decodeBase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function verifyLegacyAccount(email, password) {
  const accounts = JSON.parse(localStorage.getItem("kosku-accounts") || "[]");
  if (!Array.isArray(accounts)) return null;
  const account = accounts.find(item => item.email === email && item.passwordSalt && item.passwordHash);
  if (!account || !crypto.subtle) return null;
  if (!await verifyStoredAccount(account, password)) return null;
  return account;
}

async function verifyStoredAccount(account, password) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: decodeBase64(account.passwordSalt),
    iterations: 120000,
    hash: "SHA-256"
  }, key, 256);
  const submittedHash = new Uint8Array(bits);
  const storedHash = decodeBase64(account.passwordHash);
  return submittedHash.length === storedHash.length &&
    submittedHash.every((byte, index) => byte === storedHash[index]);
}

function showAuthMessage(message) {
  const element = document.querySelector("#auth-message");
  element.textContent = message;
  element.classList.add("visible");
}

document.querySelectorAll("[data-password-toggle]").forEach(button => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.passwordToggle);
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    button.textContent = tr(reveal ? "auth.hide" : "auth.show");
    button.setAttribute("aria-label", tr(reveal ? "auth.hidePassword" : "auth.showPassword"));
  });
});

function showResetMessage(message) {
  const element = document.querySelector("#reset-message");
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("visible", Boolean(message));
}

const forgotButton = document.querySelector("#forgot-password-button");
const supportPanel = document.querySelector("#forgot-password-form");
const forgotClose = document.querySelector("#forgot-password-close");
const supportStartForm = document.querySelector("#support-start-form");
const supportConversation = document.querySelector("#support-conversation");
const supportReplyForm = document.querySelector("#support-reply-form");
const supportResetForm = document.querySelector("#support-reset-form");
let activeSupportTicketId = "";
let activeSupportEmail = "";
let supportRefreshTimer = null;

function supportTicketStorageKey(email) {
  return `kosku-support-ticket:${email}`;
}

async function getSupportThread(ticketId) {
  const response = await fetch(`api.php?action=support-thread&ticketId=${encodeURIComponent(ticketId)}`, {
    credentials: "same-origin"
  });
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("Chat dengan admin untuk bantuan sandi memerlukan koneksi ke server KosKu.");
  }
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || tr("auth.supportLoadError"));
    error.status = response.status;
    throw error;
  }
  return result;
}

function renderSupportMessages(messages) {
  const container = document.querySelector("#support-messages");
  container.replaceChildren();
  for (const message of messages) {
    const bubble = document.createElement("article");
    const senderType = ["admin", "system"].includes(message.sender) ? message.sender : "user";
    bubble.className = `support-message support-message-${senderType}`;
    const sender = document.createElement("strong");
    sender.textContent = senderType === "admin" ? tr("auth.supportAdmin")
      : senderType === "system" ? "KosKu" : tr("auth.supportYou");
    const text = document.createElement("p");
    text.textContent = String(message.text || "");
    bubble.append(sender, text);
    container.append(bubble);
  }
  container.scrollTop = container.scrollHeight;
}

async function refreshSupportThread() {
  if (!activeSupportTicketId || supportPanel.hidden) return;
  try {
    const result = await getSupportThread(activeSupportTicketId);
    renderSupportMessages(Array.isArray(result.messages) ? result.messages : []);
    supportResetForm.hidden = !result.resetAvailable;
  } catch (error) {
    window.clearInterval(supportRefreshTimer);
    supportRefreshTimer = null;
    if (error && error.status === 404) {
      if (activeSupportEmail) localStorage.removeItem(supportTicketStorageKey(activeSupportEmail));
      activeSupportTicketId = "";
      supportConversation.hidden = true;
      supportStartForm.hidden = false;
    }
    showResetMessage(error instanceof Error ? error.message : tr("auth.supportLoadError"));
  }
}

function openSupportThread(ticketId, email) {
  activeSupportTicketId = ticketId;
  activeSupportEmail = email;
  supportStartForm.hidden = true;
  supportConversation.hidden = false;
  void refreshSupportThread();
  window.clearInterval(supportRefreshTimer);
  supportRefreshTimer = window.setInterval(() => void refreshSupportThread(), 5000);
}

if (forgotButton && supportPanel) {
  forgotButton.addEventListener("click", () => {
    supportPanel.hidden = false;
    document.querySelector("#login-form").hidden = true;
    document.querySelector("#support-email").value = document.querySelector("#login-email").value || "";
    showResetMessage("");
    const email = document.querySelector("#support-email").value.trim().toLowerCase();
    const savedTicket = email ? localStorage.getItem(supportTicketStorageKey(email)) : null;
    if (savedTicket) {
      openSupportThread(savedTicket, email);
    } else {
      supportStartForm.hidden = false;
      supportConversation.hidden = true;
      document.querySelector("#support-email").focus();
    }
  });
  forgotClose?.addEventListener("click", () => {
    supportPanel.hidden = true;
    document.querySelector("#login-form").hidden = false;
    window.clearInterval(supportRefreshTimer);
    supportRefreshTimer = null;
  });

  supportStartForm.addEventListener("submit", async event => {
    event.preventDefault();
    const email = String(supportStartForm.elements.email.value).trim().toLowerCase();
    const message = String(supportStartForm.elements.message.value).trim();
    const submitButton = supportStartForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const result = await requestApi("api.php?action=support-create", { email, message });
      localStorage.setItem(supportTicketStorageKey(email), result.ticketId);
      supportStartForm.reset();
      openSupportThread(result.ticketId, email);
    } catch (error) {
      showResetMessage(error instanceof Error ? error.message : tr("auth.supportSendError"));
    } finally {
      submitButton.disabled = false;
    }
  });

  supportReplyForm.addEventListener("submit", async event => {
    event.preventDefault();
    const message = String(supportReplyForm.elements.message.value).trim();
    const submitButton = supportReplyForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      await requestApi("api.php?action=support-message", {
        ticketId: activeSupportTicketId,
        message
      });
      supportReplyForm.reset();
      await refreshSupportThread();
    } catch (error) {
      showResetMessage(error instanceof Error ? error.message : tr("auth.supportSendError"));
    } finally {
      submitButton.disabled = false;
    }
  });

  supportResetForm.addEventListener("submit", async event => {
    event.preventDefault();
    const code = String(supportResetForm.elements.code.value).trim();
    const password = supportResetForm.elements.password.value;
    const confirmPassword = supportResetForm.elements.confirmPassword.value;
    if (password !== confirmPassword) {
      showResetMessage(tr("auth.passwordMismatch"));
      supportResetForm.elements.confirmPassword.focus();
      return;
    }
    const submitButton = supportResetForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      await requestApi("api.php?action=support-reset-password", {
        ticketId: activeSupportTicketId,
        code,
        password
      });
      localStorage.removeItem(supportTicketStorageKey(activeSupportEmail));
      window.clearInterval(supportRefreshTimer);
      supportRefreshTimer = null;
      supportResetForm.reset();
      supportPanel.hidden = true;
      document.querySelector("#login-form").hidden = false;
      document.querySelector("#login-email").value = activeSupportEmail;
      document.querySelector("#login-password").value = "";
      showAuthMessage(tr("auth.resetSuccess"));
      document.querySelector("#login-password").focus();
    } catch (error) {
      showResetMessage(error instanceof Error ? error.message : tr("auth.supportResetError"));
    } finally {
      submitButton.disabled = false;
    }
  });
}

if (forgotButton && window.location.hash === "#support") {
  forgotButton.click();
}

const registrationForm = document.querySelector("#register-form");
if (registrationForm) {
  registrationForm.addEventListener("submit", async event => {
    event.preventDefault();
    const password = registrationForm.elements.password;
    const confirmPassword = registrationForm.elements.confirmPassword;
    if (password.value !== confirmPassword.value) {
      confirmPassword.setCustomValidity(tr("auth.passwordMismatch"));
      confirmPassword.reportValidity();
      confirmPassword.addEventListener("input", () => confirmPassword.setCustomValidity(""), { once: true });
      return;
    }

    const email = String(registrationForm.elements.email.value).trim().toLocaleLowerCase("id-ID");
    const role = String(registrationForm.elements.role.value);
    if (!["pencari", "pemilik"].includes(role)) {
      showAuthMessage(tr("auth.invalidRole"));
      return;
    }
    const submitButton = registrationForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const result = await requestApi("api.php?action=register", {
        name: String(registrationForm.elements.name.value).trim(),
        email,
        role,
        password: password.value
      });
      window.location.href = "index.html";
    } catch (error) {
      console.error("Could not create the KosKu account in the local SQL database.", error);
      showAuthMessage(error instanceof Error ? error.message : tr("auth.storageError"));
    } finally {
      submitButton.disabled = false;
    }
  });
}

const loginForm = document.querySelector("#login-form");
if (loginForm) {
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const email = String(loginForm.elements.email.value).trim().toLocaleLowerCase("id-ID");
    const password = String(loginForm.elements.password.value);
    const submitButton = loginForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      await requestApi("api.php?action=login", { email, password });
      window.location.href = "index.html";
    } catch (error) {
      if (error.status === 401) {
        try {
          const legacyAccount = await verifyLegacyAccount(email, password);
          if (legacyAccount) {
            const migratedAccount = await requestApi("api.php?action=register", {
              name: legacyAccount.name,
              email: legacyAccount.email,
              role: legacyAccount.role,
              password
            });
            const accounts = JSON.parse(localStorage.getItem("kosku-accounts") || "[]");
            const remainingAccounts = accounts.filter(account => account.email !== email);
            if (remainingAccounts.length) localStorage.setItem("kosku-accounts", JSON.stringify(remainingAccounts));
            else localStorage.removeItem("kosku-accounts");
            window.location.href = "index.html";
            return;
          }
        } catch (migrationError) {
          error = migrationError;
        }
      }
      console.error("Could not sign in to the KosKu account using the local SQL database.", error);
      showAuthMessage(error instanceof Error ? error.message : tr("auth.loginError"));
    } finally {
      submitButton.disabled = false;
    }
  });
}
