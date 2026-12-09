(function (global) {
  function getClientId() {
    let clientId = localStorage.getItem("kosku-client-id");
    if (!clientId) {
      clientId = crypto.randomUUID();
      localStorage.setItem("kosku-client-id", clientId);
    }
    return clientId;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);
  }

  function escapeAttribute(value) {
    return escapeHtml(value);
  }

  async function createPasswordCredential(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt,
      iterations: 120000,
      hash: "SHA-256"
    }, key, 256);
    return {
      passwordSalt: btoa(String.fromCharCode(...salt)),
      passwordHash: btoa(String.fromCharCode(...new Uint8Array(bits)))
    };
  }

  global.KosKuUtils = {
    getClientId,
    escapeHtml,
    escapeAttribute,
    createPasswordCredential
  };
})(window);
