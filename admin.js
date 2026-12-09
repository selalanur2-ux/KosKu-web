let adminCsrfToken = "";
let dashboardData = null;
let alertTimeout;

function translate(key, values) {
  return window.koskuI18n.t(key, values);
}

function currentLocale() {
  return window.koskuI18n.language === "en" ? "en-US" : "id-ID";
}

function escapeHtml(value) {
  return window.KosKuUtils?.escapeHtml(value) ?? String(value ?? "");
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat(currentLocale(), { dateStyle: "medium" }).format(date);
}

function formatPrice(value) {
  const price = Number(value);
  return Number.isFinite(price) ? `Rp${new Intl.NumberFormat(currentLocale()).format(price)}` : "—";
}

function showAlert(message, success = false, durationMs = 4000) {
  const alert = document.querySelector("#admin-alert");
  alert.textContent = message;
  alert.classList.toggle("is-success", success);
  alert.hidden = false;
  window.clearTimeout(alertTimeout);
  alertTimeout = window.setTimeout(() => { alert.hidden = true; }, durationMs);
}

async function requestAdminApi(action, options = {}) {
  const response = await fetch(`api.php?action=${encodeURIComponent(action)}`, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Kosku-Client": window.KosKuUtils?.getClientId() || "",
      ...options.headers
    }
  });
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error(translate("admin.dashboardLoadFailed"));
  }
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "Permintaan admin gagal.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function renderStats(stats) {
  document.querySelector("#stat-users").textContent = stats.users;
  document.querySelector("#stat-properties").textContent = stats.properties;
  document.querySelector("#stat-pending-properties").textContent = stats.pendingProperties;
  document.querySelector("#stat-reviews").textContent = stats.reviews;
  document.querySelector("#stat-owners").textContent = stats.owners;
}

function renderListings(properties, users) {
  const ownerNames = new Map();
  users.forEach(user => {
    ownerNames.set(String(user.id), user.name);
    if (user.email) ownerNames.set(String(user.email).toLowerCase(), user.name);
  });
  const typeLabels = { Putri: "admin.typeWomen", Putra: "admin.typeMen", Campur: "admin.typeMixed" };
  const query = document.querySelector("#listing-search").value.trim().toLocaleLowerCase(currentLocale());
  const filtered = properties.filter(property =>
    `${property.name || ""} ${property.location || ""} ${property.address || ""}`
      .toLocaleLowerCase(currentLocale()).includes(query)
  );
  document.querySelector("#listing-rows").innerHTML = filtered.map(property => {
    const ownerKey = String(property.ownerId ?? "");
    const ownerLabel = ownerNames.get(ownerKey) || ownerNames.get(ownerKey.toLowerCase()) || (ownerKey ? `#${ownerKey}` : "—");
    return `
    <tr>
      <td><span class="admin-primary-cell">${escapeHtml(property.name || translate("admin.noName"))}</span><span class="admin-secondary-cell">${escapeHtml(property.id)}</span></td>
      <td>${escapeHtml(property.location || property.address || "—")}</td>
      <td><span class="admin-type-badge">${escapeHtml(typeLabels[property.type] ? translate(typeLabels[property.type]) : property.type || "—")}</span></td>
      <td><span class="admin-money">${formatPrice(property.price)}</span></td>
      <td>${escapeHtml(ownerLabel)}</td>
      <td><span class="admin-status-badge status-${escapeHtml(property.status || "approved")}">${translate(property.status === "pending" ? "admin.pending" : property.status === "rejected" ? "admin.rejected" : "admin.approved")}</span></td>
      <td class="admin-actions-cell">
        ${property.status !== "approved" ? `<button class="admin-approve" type="button" data-approve-property="${escapeHtml(property.id)}">${translate("admin.approve")}</button>` : ""}
        ${property.status === "pending" ? `<button class="admin-reject" type="button" data-reject-property="${escapeHtml(property.id)}">${translate("admin.reject")}</button>` : ""}
        <button class="admin-delete" type="button" data-delete-property="${escapeHtml(property.id)}">${translate("admin.delete")}</button>
      </td>
    </tr>
  `;
  }).join("");
  const emptyEl = document.querySelector("#listing-empty");
  emptyEl.textContent = translate(properties.length ? "admin.noListingMatches" : "admin.noListings");
  emptyEl.hidden = filtered.length !== 0;
}

function renderUsers(users) {
  const currentAdminId = Number(dashboardData?.account?.id || 0);
  const queryInput = document.querySelector("#user-search");
  const query = queryInput ? queryInput.value.trim().toLocaleLowerCase(currentLocale()) : "";
  const filtered = users.filter(user =>
    !query || `${user.name || ""} ${user.email || ""}`.toLocaleLowerCase(currentLocale()).includes(query)
  );
  document.querySelector("#user-rows").innerHTML = filtered.map(user => {
    const isSelf = Number(user.id) === currentAdminId;
    return `
    <tr>
      <td><span class="admin-primary-cell">${escapeHtml(user.name)}</span><span class="admin-secondary-cell">#${escapeHtml(user.id)}${user.blockedAt ? ` · ${escapeHtml(translate("admin.blocked"))}` : ""}</span></td>
      <td>${escapeHtml(user.email)}</td>
      <td>
        <select class="admin-user-role" data-user-role="${escapeHtml(user.id)}" aria-label="${escapeHtml(translate("admin.role"))}"${isSelf ? " disabled" : ""}>
          <option value="pencari" ${user.role === "pencari" ? "selected" : ""}>${escapeHtml(translate("admin.renterRole"))}</option>
          <option value="pemilik" ${user.role === "pemilik" ? "selected" : ""}>${escapeHtml(translate("admin.ownerRole"))}</option>
          <option value="admin" ${user.role === "admin" ? "selected" : ""}>${escapeHtml(translate("admin.adminRole"))}</option>
        </select>
      </td>
      <td>${formatDate(user.createdAt)}</td>
      <td>${isSelf
        ? `<span class="admin-secondary-cell">${escapeHtml(translate("admin.currentAccount"))}</span>`
        : `<button class="admin-delete" type="button" data-toggle-user="${escapeHtml(user.id)}" data-blocked="${user.blockedAt ? "false" : "true"}">${escapeHtml(translate(user.blockedAt ? "admin.activate" : "admin.block"))}</button>`}</td>
    </tr>
  `;
  }).join("");
  const emptyEl = document.querySelector("#user-empty");
  emptyEl.textContent = translate(users.length ? "admin.noUserMatches" : "admin.noUsers");
  emptyEl.hidden = filtered.length !== 0;
}

function renderReviews(reviews) {
  document.querySelector("#review-rows").innerHTML = reviews.map(review => {
    const rating = Number(review.propertyRating);
    const stars = Number.isInteger(rating) && rating >= 1 && rating <= 5
      ? `${"★".repeat(rating)}${"☆".repeat(5 - rating)}`
      : "—";
    return `
      <tr>
        <td><span class="admin-primary-cell">${escapeHtml(review.author || translate("admin.tenant"))}</span><span class="admin-secondary-cell">${escapeHtml(translate("admin.propertyRef", { id: review.propertyId }))}</span></td>
        <td><span class="review-text">${escapeHtml(review.text || "")}</span></td>
        <td><span class="review-stars" aria-label="${escapeHtml(translate("admin.ratingOutOf", { rating }))}">${stars}</span></td>
        <td>${formatDate(review.createdAt)}</td>
        <td><button class="admin-delete" type="button" data-delete-review="${escapeHtml(review.id)}">${translate("admin.delete")}</button></td>
      </tr>
    `;
  }).join("");
  document.querySelector("#review-empty").hidden = reviews.length !== 0;
}

function renderSupportTickets(tickets) {
  const container = document.querySelector("#support-ticket-list");
  container.innerHTML = tickets.map(ticket => `
    <article class="support-ticket">
      <header class="support-ticket-heading">
        <div><strong>${escapeHtml(ticket.email)}</strong><small>${escapeHtml(formatDate(ticket.createdAt))}</small></div>
        <button class="admin-reject" type="button" data-issue-support-reset="${escapeHtml(ticket.ticketId)}">${translate("admin.issueResetCode")}</button>
      </header>
      <div class="support-ticket-messages">
        ${(Array.isArray(ticket.messages) ? ticket.messages : []).map(message => `
          <article class="support-ticket-message support-ticket-message-${message.sender === "admin" ? "admin" : message.sender === "system" ? "system" : "user"}">
            <strong>${escapeHtml(message.sender === "admin" ? translate("admin.supportAdmin") : message.sender === "system" ? "KosKu" : translate("admin.supportUser"))}</strong>
            <p>${escapeHtml(message.text || "")}</p>
            <small>${escapeHtml(formatDate(message.sentAt))}</small>
          </article>
        `).join("")}
      </div>
      <form class="support-ticket-reply" data-support-reply="${escapeHtml(ticket.ticketId)}">
        <label class="visually-hidden" for="support-reply-${escapeHtml(ticket.ticketId)}">${translate("admin.supportReply")}</label>
        <textarea id="support-reply-${escapeHtml(ticket.ticketId)}" name="message" rows="2" maxlength="1000" required placeholder="${escapeHtml(translate("admin.supportReplyPlaceholder"))}"></textarea>
        <button class="admin-approve" type="submit">${translate("admin.sendReply")}</button>
      </form>
    </article>
  `).join("");
  document.querySelector("#support-empty").hidden = tickets.length !== 0;
}

function renderDashboard(data) {
  dashboardData = data;
  adminCsrfToken = data.csrfToken;
  document.querySelector("#admin-user").textContent = `${data.account.name} · ${translate("admin.member")}`;
  document.querySelector("#admin-user").hidden = false;
  document.querySelector("#admin-logout").hidden = false;
  document.querySelector("#admin-date").textContent = new Intl.DateTimeFormat(currentLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date());
  renderStats(data.stats);
  renderListings(data.properties, data.users);
  renderUsers(data.users);
  renderSupportTickets(Array.isArray(data.supportTickets) ? data.supportTickets : []);
  renderReviews(data.reviews);
  document.querySelector("#admin-loading").hidden = true;
  document.querySelector("#admin-access").hidden = true;
  document.querySelector("#admin-content").hidden = false;
}

async function loadDashboard() {
  try {
    const data = await requestAdminApi("admin-dashboard");
    renderDashboard(data);
  } catch (error) {
    if (error.status === 403) {
      document.querySelector("#admin-loading").hidden = true;
      document.querySelector("#admin-content").hidden = true;
      document.querySelector("#admin-access").hidden = false;
      return;
    }
    console.error("Could not load the KosKu admin dashboard.", error);
    document.querySelector("#admin-loading").textContent = error.message || translate("admin.dashboardLoadFailed");
  }
}

async function deleteAdminItem(action, id, label) {
  if (!window.confirm(translate("admin.confirmDelete", { label }))) return;
  try {
    await requestAdminApi(action, {
      method: "POST",
      headers: { "X-Kosku-CSRF": adminCsrfToken },
      body: JSON.stringify({ id, csrfToken: adminCsrfToken })
    });
    await loadDashboard();
    showAlert(translate("admin.deleted", { label }), true);
  } catch (error) {
    console.error(`Could not delete ${label}.`, error);
    showAlert(error.message || translate("admin.deleteFailed", { label }));
  }
}

async function reviewProperty(id, status) {
  const action = translate(status === "approved" ? "admin.approving" : "admin.rejecting");
  if (!window.confirm(translate("admin.confirmReview", { action }))) return;
  try {
    await requestAdminApi("admin-review-property", {
      method: "POST",
      headers: { "X-Kosku-CSRF": adminCsrfToken },
      body: JSON.stringify({ id, status, csrfToken: adminCsrfToken })
    });
    await loadDashboard();
    showAlert(translate(status === "approved" ? "admin.approvedNotice" : "admin.rejectedNotice"), true);
  } catch (error) {
    console.error(`Could not ${status} the property listing.`, error);
    showAlert(error.message || translate("admin.reviewFailed", { action }));
  }
}

document.querySelector("#listing-search").addEventListener("input", () => {
  if (dashboardData) renderListings(dashboardData.properties, dashboardData.users);
});

document.querySelector("#user-search")?.addEventListener("input", () => {
  if (dashboardData) renderUsers(dashboardData.users);
});

document.querySelector("#listing-rows").addEventListener("click", event => {
  const approveButton = event.target.closest("[data-approve-property]");
  if (approveButton) {
    void reviewProperty(approveButton.dataset.approveProperty, "approved");
    return;
  }
  const rejectButton = event.target.closest("[data-reject-property]");
  if (rejectButton) {
    void reviewProperty(rejectButton.dataset.rejectProperty, "rejected");
    return;
  }
  const button = event.target.closest("[data-delete-property]");
  if (!button) return;
  void deleteAdminItem("admin-delete-property", button.dataset.deleteProperty, translate("admin.listingLabel"));
});

document.querySelector("#user-rows").addEventListener("change", event => {
  const select = event.target.closest("[data-user-role]");
  if (!select) return;
  void updateUser(select.dataset.userRole, { role: select.value });
});

document.querySelector("#user-rows").addEventListener("click", event => {
  const button = event.target.closest("[data-toggle-user]");
  if (!button) return;
  void updateUser(button.dataset.toggleUser, { blocked: button.dataset.blocked === "true" });
});

async function updateUser(id, changes) {
  try {
    await requestAdminApi("admin-update-user", {
      method: "POST",
      headers: { "X-Kosku-CSRF": adminCsrfToken },
      body: JSON.stringify({ id: Number(id), ...changes, csrfToken: adminCsrfToken })
    });
    await loadDashboard();
    showAlert(translate("admin.userUpdated"), true);
  } catch (error) {
    showAlert(error.message || translate("admin.userUpdateFailed"));
  }
}

document.querySelector("#review-rows").addEventListener("click", event => {
  const button = event.target.closest("[data-delete-review]");
  if (!button) return;
  void deleteAdminItem("admin-delete-review", button.dataset.deleteReview, translate("admin.reviewLabel"));
});

document.querySelector("#support-ticket-list").addEventListener("click", async event => {
  const button = event.target.closest("[data-issue-support-reset]");
  if (!button || !window.confirm(translate("admin.confirmSupportReset"))) return;
  button.disabled = true;
  try {
    const result = await requestAdminApi("admin-support-reset", {
      method: "POST",
      headers: { "X-Kosku-CSRF": adminCsrfToken },
      body: JSON.stringify({ ticketId: button.dataset.issueSupportReset, csrfToken: adminCsrfToken })
    });
    await loadDashboard();
    showAlert(translate("admin.supportResetIssued", { code: result.code || "" }), true, 60000);
  } catch (error) {
    showAlert(error.message || translate("admin.supportReplyFailed"));
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#support-ticket-list").addEventListener("submit", async event => {
  const form = event.target.closest("[data-support-reply]");
  if (!form) return;
  event.preventDefault();
  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    await requestAdminApi("admin-support-reply", {
      method: "POST",
      headers: { "X-Kosku-CSRF": adminCsrfToken },
      body: JSON.stringify({
        ticketId: form.dataset.supportReply,
        message: String(form.elements.message.value).trim(),
        csrfToken: adminCsrfToken
      })
    });
    await loadDashboard();
    showAlert(translate("admin.supportReplySent"), true);
  } catch (error) {
    showAlert(error.message || translate("admin.supportReplyFailed"));
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#admin-logout").addEventListener("click", async () => {
  try {
    await requestAdminApi("logout", { method: "POST", body: "{}" });
    window.location.href = "index.html";
  } catch (error) {
    console.error("Could not sign out from the admin dashboard.", error);
    showAlert(error.message || translate("admin.signOutFailed"));
  }
});

document.querySelectorAll(".admin-side-link").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".admin-side-link").forEach(item => item.classList.toggle("is-active", item === link));
  });
});

document.addEventListener("kosku:languagechange", () => {
  if (dashboardData) renderDashboard(dashboardData);
  else document.querySelector("#admin-loading").textContent = translate("admin.loading");
});

void loadDashboard();
