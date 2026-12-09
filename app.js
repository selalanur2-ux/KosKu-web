const state = {
  type: "Semua",
  favoritesOnly: false,
  account: null,
  favorites: [],
  customProperties: [],
  reviews: [],
  chatThreads: [],
  search: "",
  budget: 0,
  wifi: false,
  bathroom: false,
  sort: "recommended",
  visibleLimit: 6
};

let koskuStaticMode = false;
let ownerDashboardData = null;

function getClientId() {
  return window.KosKuUtils?.getClientId() || crypto.randomUUID();
}

async function requestApi(path, options = {}) {
  try {
    const response = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "X-Kosku-Client": getClientId(),
        ...options.headers
      },
      credentials: "same-origin"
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
    if (path.includes("api.php")) {
      koskuStaticMode = true;
      const url = new URL(path, window.location.href);
      const action = url.searchParams.get("action");
      const key = url.searchParams.get("key");
      if ((options.method === "PUT" || options.method === "POST") && action === "data" && key) {
        if (key === "kosku-properties" || key === "kosku-reviews") {
          throw new Error("Gunakan endpoint KosKu khusus untuk data ini.");
        }
        localStorage.setItem(key, options.body);
        return { ok: true };
      }
      if (action === "session") {
        return { account: JSON.parse(localStorage.getItem("kosku-static-account") || "null") };
      }
      if (action === "data") {
        const data = {};
        for (const dataKey of ["kosku-properties", "kosku-favorites", "kosku-reviews", "kosku-chats"]) {
          data[dataKey] = JSON.parse(localStorage.getItem(dataKey) || "[]");
        }
        return { data };
      }
      if (action === "logout") {
        localStorage.removeItem("kosku-static-account");
        return { ok: true };
      }
      if (action === "add-review" && options.method === "POST") {
        const body = JSON.parse(options.body || "{}");
        const account = JSON.parse(localStorage.getItem("kosku-static-account") || "null");
        if (!account) throw new Error("Masuk terlebih dahulu untuk menulis ulasan.");
        const reviews = JSON.parse(localStorage.getItem("kosku-reviews") || "[]");
        const propertyId = String(body.propertyId);
        if (reviews.some(review => String(review.propertyId) === propertyId && String(review.accountId || "") === String(account.id))) {
          throw new Error("Anda sudah mengirim ulasan untuk kos ini.");
        }
        reviews.push({
          propertyId,
          ownerId: body.ownerId || null,
          accountId: account.id,
          author: account.name,
          propertyRating: body.propertyRating,
          ownerRating: body.ownerRating,
          text: body.text,
          createdAt: new Date().toISOString()
        });
        localStorage.setItem("kosku-reviews", JSON.stringify(reviews));
        return { saved: true };
      }
      if (action === "submit-property" && options.method === "POST") {
        const body = JSON.parse(options.body || "{}");
        const account = JSON.parse(localStorage.getItem("kosku-static-account") || "null");
        if (!account || account.role !== "pemilik") throw new Error("Masuk dengan akun pemilik kos.");
        const property = body.property;
        const latitude = Number(property?.latitude);
        const longitude = Number(property?.longitude);
        if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
            !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
          throw new Error(tr("owner.coordinatesInvalid"));
        }
        if (!["available", "unavailable"].includes(property?.availability)) {
          throw new Error("Status ketersediaan kamar tidak valid.");
        }
        property.ownerId = account.id;
        property.status = "pending";
        const properties = JSON.parse(localStorage.getItem("kosku-properties") || "[]");
        properties.push(property);
        localStorage.setItem("kosku-properties", JSON.stringify(properties));
        return { submitted: true, status: "pending" };
      }
      if (action === "send-chat" && options.method === "POST") {
        throw new Error("Chat dua arah memerlukan koneksi ke server KosKu.");
      }
      if (action === "owner-reply" && options.method === "POST") {
        throw new Error("Balasan chat memerlukan koneksi ke server KosKu.");
      }
      if (action === "chat-thread") {
        throw new Error("Riwayat chat memerlukan koneksi ke server KosKu.");
      }
      if (action === "owner-listings") {
        const account = JSON.parse(localStorage.getItem("kosku-static-account") || "null");
        const properties = JSON.parse(localStorage.getItem("kosku-properties") || "[]");
        if (!account || account.role !== "pemilik") throw new Error("Masuk dengan akun pemilik kos.");
        return { properties: properties.filter(property => String(property.ownerId) === String(account.id)) };
      }
      if (action === "owner-inbox") {
        const account = JSON.parse(localStorage.getItem("kosku-static-account") || "null");
        if (!account || account.role !== "pemilik") throw new Error("Masuk dengan akun pemilik kos.");
        return { threads: [] };
      }
      if (action === "account-update" && options.method === "POST") {
        const body = JSON.parse(options.body || "{}");
        const account = JSON.parse(localStorage.getItem("kosku-static-account") || "null");
        if (!account) throw new Error("Masuk terlebih dahulu.");
        const accounts = JSON.parse(localStorage.getItem("kosku-static-accounts") || "[]");
        const item = Array.isArray(accounts)
          ? accounts.find(candidate => String(candidate.id) === String(account.id) && candidate.email === account.email)
          : null;
        if (!item) throw new Error("Data akun di browser tidak ditemukan.");
        account.name = body.name || account.name;
        item.name = account.name;
        if (Object.prototype.hasOwnProperty.call(body, "avatar")) {
          account.avatar = body.avatar;
          item.avatar = body.avatar;
        }
        if (Object.prototype.hasOwnProperty.call(body, "phone")) {
          account.phone = body.phone;
          item.phone = body.phone;
        }
        if (body.password) {
          throw new Error("Perubahan kata sandi tersedia melalui chat admin.");
        }
        localStorage.setItem("kosku-static-accounts", JSON.stringify(accounts));
        localStorage.setItem("kosku-static-account", JSON.stringify(account));
        return { updated: true };
      }
      if (action === "owner-delete-property" && options.method === "POST") {
        const account = JSON.parse(localStorage.getItem("kosku-static-account") || "null");
        if (!account || account.role !== "pemilik") throw new Error("Masuk dengan akun pemilik kos.");
        const body = JSON.parse(options.body || "{}");
        const properties = JSON.parse(localStorage.getItem("kosku-properties") || "[]");
        const remaining = properties.filter(property =>
          !(String(property.id) === String(body.id) && String(property.ownerId) === String(account.id))
        );
        if (remaining.length === properties.length) throw new Error("Listing tidak ditemukan atau bukan milik Anda.");
        localStorage.setItem("kosku-properties", JSON.stringify(remaining));
        return { deleted: true };
      }
      if (action === "owner-update-property" && options.method === "POST") {
        const account = JSON.parse(localStorage.getItem("kosku-static-account") || "null");
        if (!account || account.role !== "pemilik") throw new Error("Masuk dengan akun pemilik kos.");
        const body = JSON.parse(options.body || "{}");
        const properties = JSON.parse(localStorage.getItem("kosku-properties") || "[]");
        const index = properties.findIndex(property =>
          String(property.id) === String(body.id) && String(property.ownerId) === String(account.id)
        );
        if (index < 0) throw new Error("Listing tidak ditemukan atau bukan milik Anda.");
        const contentChanged = Object.keys(body).some(key => !["id", "availability"].includes(key));
        if (body.availability !== undefined && !["available", "unavailable"].includes(body.availability)) {
          throw new Error("Status ketersediaan kamar tidak valid.");
        }
        if (body.latitude !== undefined || body.longitude !== undefined) {
          const latitude = Number(body.latitude ?? properties[index].latitude);
          const longitude = Number(body.longitude ?? properties[index].longitude);
          if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
              !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
            throw new Error(tr("owner.coordinatesInvalid"));
          }
        }
        properties[index] = {
          ...properties[index],
          ...body,
          status: contentChanged ? "pending" : (properties[index].status || "approved")
        };
        localStorage.setItem("kosku-properties", JSON.stringify(properties));
        return {
          updated: true,
          status: properties[index].status,
          availability: properties[index].availability || "available"
        };
      }
    }
    throw error;
  }
}

function mergeLegacyData(key, currentData, legacyData) {
  if (key === "kosku-properties") {
    const properties = new Map(currentData.map(property => [String(property.id), property]));
    legacyData.forEach(property => {
      const id = String(property.id);
      if (!properties.has(id)) properties.set(id, { ...property, status: "pending" });
    });
    return [...properties.values()];
  }
  if (key === "kosku-favorites") {
    return [...new Set([...currentData, ...legacyData].map(String))];
  }
  if (key === "kosku-chats") {
    const threads = new Map(currentData.map(thread => [String(thread.propertyId), { ...thread, messages: [...thread.messages] }]));
    legacyData.forEach(thread => {
      const propertyId = String(thread.propertyId);
      const existing = threads.get(propertyId);
      if (!existing) {
        threads.set(propertyId, thread);
        return;
      }
      const messages = new Set(existing.messages.map(message => JSON.stringify(message)));
      thread.messages.forEach(message => {
        const serialized = JSON.stringify(message);
        if (!messages.has(serialized)) {
          existing.messages.push(message);
          messages.add(serialized);
        }
      });
    });
    return [...threads.values()];
  }
  const identity = item => JSON.stringify(item);
  const items = new Map(currentData.map(item => [identity(item), item]));
  legacyData.forEach(item => items.set(identity(item), item));
  return [...items.values()];
}

async function initializeApp() {
  const [session, stored] = await Promise.all([
    requestApi("api.php?action=session"),
    requestApi("api.php?action=data")
  ]);
  if (!koskuStaticMode) {
    for (const key of ["kosku-favorites", "kosku-chats"]) {
      const legacyValue = localStorage.getItem(key);
      if (!legacyValue) continue;
      try {
        const legacyData = JSON.parse(legacyValue);
        if (!Array.isArray(legacyData)) throw new Error(`Legacy ${key} data is not a list.`);
        const mergedData = mergeLegacyData(key, stored.data[key], legacyData);
        if (JSON.stringify(mergedData) !== JSON.stringify(stored.data[key])) {
          if (!await saveStoredArray(key, mergedData)) continue;
          stored.data[key] = mergedData;
        }
        localStorage.removeItem(key);
      } catch (error) {
        console.error(`Could not migrate ${key} from browser storage.`, error);
        showToast("Data lama gagal dipindahkan. Data di browser tetap disimpan.");
      }
    }
  }
  state.account = session.account;
  state.customProperties = stored.data["kosku-properties"];
  state.favorites = stored.data["kosku-favorites"];
  state.reviews = stored.data["kosku-reviews"].filter(review =>
    review && (typeof review.propertyId === "string" || typeof review.propertyId === "number") &&
    (typeof review.ownerId === "string" || typeof review.ownerId === "number" || review.ownerId === null) && Number.isInteger(review.propertyRating) &&
    review.propertyRating >= 1 && review.propertyRating <= 5 && Number.isInteger(review.ownerRating) &&
    review.ownerRating >= 1 && review.ownerRating <= 5 && typeof review.text === "string" &&
    typeof review.author === "string" && typeof review.createdAt === "string" && Number.isFinite(Date.parse(review.createdAt))
  );
  state.chatThreads = stored.data["kosku-chats"].filter(thread =>
    thread && (typeof thread.propertyId === "string" || typeof thread.propertyId === "number") && Array.isArray(thread.messages)
  );
  renderProperties();
  renderAccountNavigation();
}

const grid = document.querySelector("#listing-grid");
const emptyState = document.querySelector("#empty-state");
const resultsCount = document.querySelector("#results-count");
const listingTitle = document.querySelector("#listing-title");
const listingSubtitle = document.querySelector("#listing-subtitle");
const favoriteCount = document.querySelector("#favorite-count");
const toast = document.querySelector("#toast");
let toastTimeout;
let activeChatProperty = null;
let activeOwnerThread = null;
let chatRefreshTimer = null;
let chatRefreshSequence = 0;
let activeDetailPropertyId = null;
let profileAvatarDraft = null;
let voiceRecorder = null;
let voiceStream = null;
let voiceChunks = [];
let voiceTimer = null;
let voiceStartedAt = 0;
let saveVoiceOnStop = true;

function tr(key, values) {
  return window.koskuI18n ? window.koskuI18n.t(key, values) : key;
}

function getSignedInAccount() {
  return state.account;
}

async function saveStoredArray(key, value) {
  try {
    await requestApi(`api.php?action=data&key=${encodeURIComponent(key)}`, {
      method: "POST",
      body: JSON.stringify(value)
    });
    return true;
  } catch (error) {
    console.error(`Could not save ${key} to the local SQL database.`, error);
    showToast(error instanceof Error ? error.message : "Data gagal disimpan ke database lokal.");
    return false;
  }
}

function formatPrice(price) {
  return new Intl.NumberFormat("id-ID").format(price);
}

function allProperties() {
  return state.customProperties.filter(property =>
    property.status === undefined || property.status === "approved"
  );
}

function getOwnerId(property) {
  return String(property.ownerId || "");
}

function getReviews(property) {
  return state.reviews.filter(review => String(review.propertyId) === String(property.id));
}

function getRatingSummary(reviews, key) {
  if (!reviews.length) return { average: null, count: 0 };
  const total = reviews.reduce((sum, review) => sum + review[key], 0);
  return { average: total / reviews.length, count: reviews.length };
}

function renderRatingSummary(label, summary) {
  const average = summary.average === null ? "—" : summary.average.toFixed(1);
  const stars = summary.average === null ? "☆☆☆☆☆" : `${"★".repeat(Math.round(summary.average))}${"☆".repeat(5 - Math.round(summary.average))}`;
  const countLabel = tr(summary.count === 1 ? "reviews.countOne" : "reviews.countMany", { count: summary.count });
  return `<div class="rating-summary"><span class="rating-summary-label">${escapeHtml(label)}</span><strong>${average}</strong><span class="rating-stars" aria-label="${escapeAttribute(tr("reviews.ratingOutOf", { rating: average }))}">${stars}</span><small>${escapeHtml(countLabel)}</small></div>`;
}

function isFavorite(id) {
  return state.favorites.some(item => String(item) === String(id));
}

function matchesFilters(property) {
  const query = state.search.trim().toLocaleLowerCase("id-ID");
  const matchesSearch = !query || `${property.name} ${property.location} ${property.address}`.toLocaleLowerCase("id-ID").includes(query);
  const matchesType = state.type === "Semua" || property.type === state.type;
  const matchesBudget = !state.budget || property.price <= state.budget;
  const matchesWifi = !state.wifi || property.amenities.some(item => item.toLocaleLowerCase("id-ID").includes("wi-fi"));
  const matchesBathroom = !state.bathroom || property.amenities.some(item => item.toLocaleLowerCase("id-ID").includes("kamar mandi dalam"));
  const matchesFavorite = !state.favoritesOnly || isFavorite(property.id);
  return matchesSearch && matchesType && matchesBudget && matchesWifi && matchesBathroom && matchesFavorite;
}

function renderProperties() {
  const listings = allProperties();
  const visible = listings.filter(matchesFilters);
  if (state.sort === "price-asc") visible.sort((a, b) => a.price - b.price);
  if (state.sort === "price-desc") visible.sort((a, b) => b.price - a.price);
  const paged = visible.slice(0, state.visibleLimit);
  grid.innerHTML = paged.map(propertyCard).join("");
  grid.hidden = paged.length === 0;
  emptyState.hidden = visible.length !== 0;
  emptyState.querySelector("h3").textContent = tr(listings.length ? "listing.emptyTitle" : "listing.noListingsTitle");
  emptyState.querySelector("p").textContent = tr(listings.length ? "listing.emptyDescription" : "listing.noListingsDescription");
  document.querySelector("#reset-filters").hidden = listings.length === 0;
  resultsCount.textContent = tr("listing.results", { count: visible.length });
  favoriteCount.textContent = state.favorites.length;
  document.querySelector("#load-more").hidden = state.favoritesOnly || visible.length <= state.visibleLimit;
  const chipCount = document.querySelector(".chip-count");
  if (chipCount) chipCount.textContent = String(listings.length);
  listingTitle.textContent = state.favoritesOnly ? tr("listing.savedTitle") : state.search ? tr("listing.inArea", { location: state.search }) : tr("listing.title");
  listingSubtitle.textContent = state.favoritesOnly ? tr("listing.savedSubtitle") : tr("listing.subtitle");
}

function setActiveNavigation(activeItem) {
  document.querySelectorAll(".main-nav .nav-link").forEach(item => item.classList.toggle("active", item === activeItem));
}

function renderAccountNavigation() {
  const account = getSignedInAccount();
  const loginLink = document.querySelector("#login-nav");
  const accountNav = document.querySelector("#account-nav");
  const adminNav = document.querySelector("#admin-nav");
  const ownerListingsNav = document.querySelector("#owner-listings-nav");
  const logoutButton = document.querySelector("#logout-nav");
  const ownerActions = document.querySelectorAll("#open-add-modal, #open-add-banner");
  if (!account) {
    loginLink.hidden = false;
    accountNav.hidden = true;
    adminNav.hidden = true;
    ownerListingsNav.hidden = true;
    logoutButton.hidden = true;
    ownerActions.forEach(button => { button.hidden = true; });
    return;
  }
  loginLink.hidden = true;
  accountNav.replaceChildren();
  const avatar = document.createElement("img");
  avatar.className = "account-nav-avatar";
  avatar.src = account.avatar || "owner-avatar.svg";
  avatar.alt = "";
  const label = document.createElement("span");
  label.textContent = tr("profile.title");
  accountNav.append(avatar, label);
  accountNav.setAttribute("aria-label", tr("profile.open"));
  accountNav.hidden = false;
  accountNav.onclick = openProfileDashboard;
  adminNav.hidden = account.role !== "admin";
  ownerListingsNav.hidden = account.role !== "pemilik";
  logoutButton.hidden = false;
  logoutButton.onclick = () => {
    requestApi("api.php?action=logout", { method: "POST", body: "{}" })
      .then(() => {
        state.account = null;
        window.location.reload();
      })
      .catch(error => {
        console.error("Could not sign out of the KosKu account.", error);
        showToast(error instanceof Error ? error.message : "Tidak bisa keluar dari akun.");
      });
  };
  ownerActions.forEach(button => { button.hidden = account.role !== "pemilik"; });
}

function setProfileAvatarPreview(avatar) {
  document.querySelector("#profile-avatar-preview").src = avatar || "owner-avatar.svg";
}

function openProfileDashboard() {
  const account = getSignedInAccount();
  if (!account) return;
  profileAvatarDraft = account.avatar || null;
  document.querySelector("#profile-role").textContent = tr(
    account.role === "pemilik" ? "auth.owner" : account.role === "admin" ? "admin.adminRole" : "auth.renter"
  );
  document.querySelector("#profile-form").reset();
  document.querySelector("#profile-name").value = account.name || "";
  document.querySelector("#profile-email").value = account.email || "";
  document.querySelector("#profile-phone").value = account.phone || "";
  const memberSince = account.createdAt ? new Date(account.createdAt) : null;
  document.querySelector("#profile-member-since").textContent =
    memberSince && Number.isFinite(memberSince.getTime())
      ? memberSince.toLocaleDateString()
      : tr("profile.memberUnknown");
  setProfileAvatarPreview(profileAvatarDraft);
  openModal("#profile-modal");
}

function compressProfilePhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(tr("profile.photoReadError")));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error(tr("profile.photoReadError")));
      image.onload = () => {
        const cropSize = Math.min(image.naturalWidth, image.naturalHeight);
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error(tr("profile.photoReadError")));
          return;
        }
        context.drawImage(
          image,
          (image.naturalWidth - cropSize) / 2,
          (image.naturalHeight - cropSize) / 2,
          cropSize,
          cropSize,
          0,
          0,
          canvas.width,
          canvas.height
        );
        const avatar = canvas.toDataURL("image/jpeg", 0.82);
        if (avatar.length > 1_000_000) {
          reject(new Error(tr("profile.photoTooLarge")));
          return;
        }
        resolve(avatar);
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

document.querySelector("#profile-photo-input").addEventListener("change", async event => {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
    showToast(tr("profile.photoInvalid"));
    input.value = "";
    return;
  }
  try {
    profileAvatarDraft = await compressProfilePhoto(file);
    setProfileAvatarPreview(profileAvatarDraft);
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr("profile.photoReadError"));
  } finally {
    input.value = "";
  }
});

document.querySelector("#profile-remove-photo").addEventListener("click", () => {
  profileAvatarDraft = null;
  setProfileAvatarPreview(null);
});

document.querySelector("#profile-form").addEventListener("submit", async event => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  if (name.length < 2 || name.length > 80) {
    showToast(tr("profile.invalidName"));
    return;
  }
  if (phone && !/^[+\d\s()-]{8,20}$/.test(phone)) {
    showToast(tr("profile.invalidPhone"));
    return;
  }
  const account = getSignedInAccount();
  try {
    const result = await requestApi("api.php?action=account-update", {
      method: "POST",
      body: JSON.stringify({
        name,
        phone,
        avatar: profileAvatarDraft
      })
    });
    state.account = result.account || {
      ...account,
      name,
      phone,
      avatar: profileAvatarDraft
    };
    renderAccountNavigation();
    closeModal(document.querySelector("#profile-modal"));
    showToast(tr("profile.saved"));
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr("profile.saveError"));
  }
});

function propertyCard(property) {
  const favorite = isFavorite(property.id);
  const rating = getRatingSummary(getReviews(property), "propertyRating");
  const tags = property.amenities.slice(0, 3).map(item => `<span class="feature-tag">${escapeHtml(item)}</span>`).join("");
  const typeTranslation = { Putri: "listing.womenOnly", Putra: "listing.menOnly", Campur: "listing.mixed" };
  const availability = property.availability === "unavailable" ? "unavailable" : "available";
  return `<article class="property-card">
    <div class="property-image" style="background-image:url('${escapeAttribute(property.image)}')">
      <span class="image-tag">${escapeHtml(property.distance || tr("listing.distanceFallback"))}</span>
      <button class="favorite-button${favorite ? " is-favorite" : ""}" type="button" data-favorite="${escapeAttribute(property.id)}" aria-label="${escapeAttribute(tr(favorite ? "listing.removeFavorite" : "listing.addFavorite"))}" aria-pressed="${favorite}">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M17.4 7.1c0 4.2-7.4 9.1-7.4 9.1S2.6 11.3 2.6 7.1A3.7 3.7 0 0 1 10 6a3.7 3.7 0 0 1 7.4 1.1Z"/></svg>
      </button>
      <span class="image-location"><span>⌖</span>${escapeHtml(property.location)}</span>
    </div>
    <div class="property-body">
      <div class="property-title-row"><h3 class="property-title">${escapeHtml(property.name)}</h3><span class="property-type">${escapeHtml(tr(typeTranslation[property.type] || "listing.mixed"))}</span></div>
      <p class="property-address">${escapeHtml(property.address)}</p>
      <span class="property-availability-badge availability-${availability}">${escapeHtml(tr(`listing.availability${availability === "available" ? "Available" : "Unavailable"}`))}</span>
      <div class="property-rating-preview"><span aria-hidden="true">${rating.average === null ? "☆☆☆☆☆" : `${"★".repeat(Math.round(rating.average))}${"☆".repeat(5 - Math.round(rating.average))}`}</span><strong>${rating.average === null ? "—" : rating.average.toFixed(1)}</strong><small>${escapeHtml(tr(rating.count === 1 ? "reviews.countOne" : "reviews.countMany", { count: rating.count }))}</small></div>
      <div class="property-features">${tags}</div>
      <div class="property-card-footer">
        <span class="property-price">Rp${formatPrice(property.price)}<small> / bulan</small></span>
        <button class="detail-link" type="button" data-detail="${escapeAttribute(property.id)}">${escapeHtml(tr("listing.details"))} <span>→</span></button>
      </div>
    </div>
  </article>`;
}

function escapeHtml(value) {
  return window.KosKuUtils?.escapeHtml(value) ?? String(value);
}

function escapeAttribute(value) {
  return window.KosKuUtils?.escapeAttribute(value) ?? escapeHtml(value);
}

function propertyMapCoordinates(property) {
  if (String(property.latitude ?? "").trim() === "" || String(property.longitude ?? "").trim() === "") {
    return null;
  }
  const latitude = Number(property.latitude);
  const longitude = Number(property.longitude);
  if (property.latitude === null || property.latitude === undefined ||
      property.longitude === null || property.longitude === undefined ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return null;
  }
  return { latitude, longitude };
}

function propertyMapEmbedUrl(property) {
  const coordinates = propertyMapCoordinates(property);
  if (!coordinates) return null;
  const { latitude, longitude } = coordinates;
  const mapRange = 0.01;
  const params = new URLSearchParams({
    bbox: [
      Math.max(-180, longitude - mapRange),
      Math.max(-90, latitude - mapRange),
      Math.min(180, longitude + mapRange),
      Math.min(90, latitude + mapRange)
    ].join(","),
    layer: "mapnik",
    marker: `${latitude},${longitude}`
  });
  return `https://www.openstreetmap.org/export/embed.html?${params}`;
}

function propertyMapPageUrl(property) {
  const coordinates = propertyMapCoordinates(property);
  if (!coordinates) return null;
  const { latitude, longitude } = coordinates;
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

function showDetail(id) {
  const property = allProperties().find(item => String(item.id) === String(id));
  if (!property) return;
  activeDetailPropertyId = property.id;
  const amenityTags = property.amenities.map(item => `<span class="feature-tag">${escapeHtml(item)}</span>`).join("");
  const reviews = getReviews(property).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const propertyRating = getRatingSummary(reviews, "propertyRating");
  const ownerReviews = state.reviews.filter(review => review.ownerId === getOwnerId(property));
  const ownerRating = getRatingSummary(ownerReviews, "ownerRating");
  const typeTranslation = { Putri: "listing.womenOnly", Putra: "listing.menOnly", Campur: "listing.mixed" };
  const availability = property.availability === "unavailable" ? "unavailable" : "available";
  const mapEmbedUrl = propertyMapEmbedUrl(property);
  const mapPageUrl = propertyMapPageUrl(property);
  const account = getSignedInAccount();
  const hasRegisteredOwner = /^\d+$/.test(String(property.ownerId ?? ""));
  const canChat = hasRegisteredOwner &&
    (!account || account.role === "pencari");
  const chatUnavailable = !hasRegisteredOwner &&
    (!account || account.role === "pencari");
  const reviewCards = reviews.length
    ? reviews.map(review => {
      const date = new Intl.DateTimeFormat(window.koskuI18n?.language === "en" ? "en" : "id-ID", { dateStyle: "medium" }).format(new Date(review.createdAt));
      const stars = rating => `${"★".repeat(rating)}${"☆".repeat(5 - rating)}`;
      return `<article class="review-card">
        <div class="review-card-heading"><strong>${escapeHtml(review.author)}</strong><time datetime="${escapeAttribute(review.createdAt)}">${escapeHtml(date)}</time></div>
        <div class="review-card-ratings"><span>${escapeHtml(tr("reviews.property"))}: <b>${stars(review.propertyRating)}</b></span><span>${escapeHtml(tr("reviews.owner"))}: <b>${stars(review.ownerRating)}</b></span></div>
        <p>${escapeHtml(review.text)}</p>
      </article>`;
    }).join("")
    : `<p class="reviews-empty">${escapeHtml(tr("reviews.empty"))}</p>`;
  const starOptions = name => [5, 4, 3, 2, 1].map(rating => `
    <input id="${name}-${rating}" type="radio" name="${name}" value="${rating}" aria-label="${escapeAttribute(tr("reviews.starLabel", { rating }))}" required>
    <label for="${name}-${rating}" title="${escapeAttribute(tr("reviews.starLabel", { rating }))}" aria-hidden="true">★</label>`).join("");
  document.querySelector("#detail-content").innerHTML = `<div class="detail-image" style="background-image:url('${escapeAttribute(property.image)}')"></div>
    <div class="detail-content-body">
      <div class="property-title-row"><h2 id="detail-title">${escapeHtml(property.name)}</h2><span class="property-type">${escapeHtml(tr(typeTranslation[property.type] || "listing.mixed"))}</span></div>
      <p class="detail-location">⌖ ${escapeHtml(property.address)}${property.distance ? ` · ${escapeHtml(property.distance)}` : ""}</p>
      <p class="property-availability-badge availability-${availability}">${escapeHtml(tr(`listing.availability${availability === "available" ? "Available" : "Unavailable"}`))}</p>
      <div class="detail-price">Rp${formatPrice(property.price)} <small>${escapeHtml(tr("owner.perMonth"))}</small></div>
      <section class="property-map-section" aria-labelledby="property-map-title">
        <h3 id="property-map-title">${escapeHtml(tr("listing.mapTitle"))}</h3>
        ${mapEmbedUrl
          ? `<iframe title="${escapeAttribute(tr("listing.mapTitle"))}" src="${escapeAttribute(mapEmbedUrl)}" loading="lazy" referrerpolicy="no-referrer"></iframe><a href="${escapeAttribute(mapPageUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr("listing.mapOpen"))}</a>`
          : `<p>${escapeHtml(tr("listing.mapUnavailable"))}</p>`}
      </section>
      <h3>${escapeHtml(tr("listing.amenities"))}</h3><div class="detail-amenities">${amenityTags || `<span class="feature-tag">${escapeHtml(tr("listing.noAmenities"))}</span>`}</div>
      <h3>${escapeHtml(tr("listing.aboutRoom"))}</h3><p class="detail-description">${escapeHtml(property.description || tr("listing.askOwner"))}</p>
      <section class="reviews-section" aria-labelledby="reviews-title">
        <h3 id="reviews-title">${escapeHtml(tr("reviews.title"))}</h3>
        <div class="rating-summaries">${renderRatingSummary(tr("reviews.property"), propertyRating)}${renderRatingSummary(tr("reviews.owner"), ownerRating)}</div>
        <div class="review-list">${reviewCards}</div>
        <form class="review-form" id="review-form" data-property-id="${escapeAttribute(property.id)}">
          <h4>${escapeHtml(tr("reviews.writeReview"))}</h4>
          <fieldset class="rating-fieldset"><legend>${escapeHtml(tr("reviews.rateProperty"))}</legend><div class="star-rating">${starOptions("property-rating")}</div></fieldset>
          <fieldset class="rating-fieldset"><legend>${escapeHtml(tr("reviews.rateOwner"))}</legend><div class="star-rating">${starOptions("owner-rating")}</div></fieldset>
          <label class="review-author-label">${escapeHtml(tr("reviews.name"))}<input name="author" type="text" maxlength="50" placeholder="${escapeAttribute(tr("reviews.namePlaceholder"))}" value="${escapeAttribute(getSignedInAccount()?.name || "")}"></label>
          <label class="review-text-label">${escapeHtml(tr("reviews.review"))}<textarea name="review" rows="3" maxlength="500" placeholder="${escapeAttribute(tr("reviews.reviewPlaceholder"))}" required></textarea></label>
          <button class="button button-primary review-submit" type="submit">${escapeHtml(tr("reviews.submit"))}</button>
          <p class="review-prototype-note">${escapeHtml(tr("reviews.prototypeNote"))}</p>
        </form>
      </section>
      ${canChat ? `<button class="button contact-owner" type="button" data-chat="${escapeAttribute(property.id)}">${escapeHtml(tr("chat.start"))}</button>` : chatUnavailable ? `<p class="chat-unavailable-note">${escapeHtml(tr("chat.ownerUnavailable"))}</p>` : ""}
    </div>`;
  openModal("#detail-modal");
}

function openChat(id) {
  const property = allProperties().find(item => String(item.id) === String(id));
  if (!property) return;
  if (!/^\d+$/.test(String(property.ownerId ?? ""))) {
    showToast(tr("chat.ownerUnavailable"));
    return;
  }
  if (!getSignedInAccount()) {
    showToast(tr("auth.loginRequired"));
    window.location.href = "login.html";
    return;
  }
  activeChatProperty = property;
  activeOwnerThread = null;
  chatRefreshSequence++;
  document.querySelector("#chat-title").textContent = tr("chat.owner");
  document.querySelector("#chat-property-name").textContent = property.name;
  const contact = property.contact ? property.contact.replace(/\D/g, "").replace(/^0/, "62") : "";
  const whatsappLink = document.querySelector("#chat-whatsapp");
  const callLink = document.querySelector("#chat-call");
  document.querySelector(".chat-avatar").alt = tr("chat.ownerPhoto");
  callLink.hidden = false;
  whatsappLink.hidden = !contact;
  document.querySelector("#chat-input").placeholder = tr("chat.messagePlaceholder");
  document.querySelector(".chat-notice").textContent = tr("chat.prototypeNotice");
  if (contact) {
    const message = `Halo, saya tertarik dengan ${property.name}. Apakah masih tersedia?`;
    whatsappLink.href = `https://wa.me/${escapeAttribute(contact)}?text=${encodeURIComponent(message)}`;
    callLink.href = `tel:+${escapeAttribute(contact)}`;
    callLink.dataset.available = "true";
    callLink.setAttribute("aria-label", "Telepon pemilik kos");
    callLink.title = "Telepon pemilik kos";
  } else {
    whatsappLink.removeAttribute("href");
    callLink.href = "#";
    callLink.dataset.available = "false";
    callLink.setAttribute("aria-label", "Telepon pemilik kos, nomor belum tersedia");
    callLink.title = "Nomor telepon pemilik belum dicantumkan";
  }
  renderChatMessages();
  closeModal(document.querySelector("#detail-modal"));
  openModal("#chat-modal");
  document.querySelector("#chat-input").focus();
  void refreshChatThread();
  startChatPolling();
}

function openOwnerChat(thread) {
  const property = allProperties().find(item => String(item.id) === String(thread.propertyId))
    || ownerDashboardData?.properties.find(item => String(item.id) === String(thread.propertyId))
    || state.customProperties.find(item => String(item.id) === String(thread.propertyId))
    || (thread.propertyId ? { id: thread.propertyId, name: thread.propertyName || tr("owner.roomListing") } : null);
  if (!property) {
    showToast("Listing percakapan tidak ditemukan.");
    return;
  }
  activeChatProperty = property;
  activeOwnerThread = {
    propertyId: thread.propertyId,
    recipientId: thread.participantId,
    participantName: thread.participantName,
    messages: []
  };
  chatRefreshSequence++;
  document.querySelector("#chat-title").textContent = thread.participantName || "Pencari kos";
  document.querySelector("#chat-property-name").textContent = property.name;
  document.querySelector(".chat-avatar").alt = tr("chat.seeker");
  document.querySelector("#chat-whatsapp").hidden = true;
  document.querySelector("#chat-call").hidden = true;
  document.querySelector("#chat-input").placeholder = tr("chat.replyPlaceholder");
  document.querySelector(".chat-notice").textContent = tr("chat.replyNotice");
  renderChatMessages();
  closeModal(document.querySelector("#detail-modal"));
  openModal("#chat-modal");
  document.querySelector("#chat-input").focus();
  void refreshChatThread();
  startChatPolling();
}

function stopChatPolling() {
  if (chatRefreshTimer !== null) {
    window.clearInterval(chatRefreshTimer);
    chatRefreshTimer = null;
  }
}

function startChatPolling() {
  stopChatPolling();
  if (koskuStaticMode) return;
  chatRefreshTimer = window.setInterval(() => {
    if (!document.querySelector("#chat-modal").hidden) void refreshChatThread();
  }, 5_000);
}

async function refreshChatThread() {
  if (!activeChatProperty || !getSignedInAccount() || koskuStaticMode) return;
  const refreshSequence = ++chatRefreshSequence;
  const propertyId = String(activeChatProperty.id);
  const ownerThread = activeOwnerThread;
  const params = new URLSearchParams({
    propertyId
  });
  if (ownerThread) params.set("recipientId", String(ownerThread.recipientId));
  try {
    const result = await requestApi(`api.php?action=chat-thread&${params}`);
    if (refreshSequence !== chatRefreshSequence ||
        String(activeChatProperty?.id) !== propertyId || activeOwnerThread !== ownerThread) return;
    const messages = Array.isArray(result.messages) ? result.messages : [];
    if (ownerThread) {
      ownerThread.messages = messages;
    } else {
      let thread = state.chatThreads.find(item => String(item.propertyId) === propertyId);
      if (!thread) {
        thread = { propertyId, messages: [] };
        state.chatThreads.push(thread);
      }
      thread.messages = messages;
    }
    renderChatMessages();
  } catch (error) {
    if (refreshSequence !== chatRefreshSequence ||
        String(activeChatProperty?.id) !== propertyId || activeOwnerThread !== ownerThread) return;
    stopChatPolling();
    console.error("Could not refresh chat conversation.", error);
    showToast(error instanceof Error ? error.message : "Percakapan gagal diperbarui.");
  }
}

function renderChatMessages() {
  const messagesContainer = document.querySelector("#chat-messages");
  const thread = state.chatThreads.find(item => String(item.propertyId) === String(activeChatProperty.id));
  const sourceMessages = activeOwnerThread ? activeOwnerThread.messages : thread?.messages;
  const messages = Array.isArray(sourceMessages) ? sourceMessages.filter(message =>
    message && typeof message.sentAt === "string" && (
      typeof message.text === "string" ||
      (message.type === "image" && typeof message.image === "string" && /^data:image\/(?:jpeg|png|webp);base64,/.test(message.image)) ||
      (message.type === "location" && Number.isFinite(message.latitude) && Number.isFinite(message.longitude)) ||
      (message.type === "audio" && typeof message.audio === "string" && /^data:audio\/(?:webm|ogg|mp4|mpeg);base64,/.test(message.audio))
    )
  ) : [];
  messagesContainer.innerHTML = messages.length
    ? messages.map(message => {
      const currentAccount = getSignedInAccount();
      const isSent = message.senderId === undefined
        ? !activeOwnerThread
        : String(message.senderId) === String(currentAccount?.id);
      return `<article class="chat-bubble ${isSent ? "chat-bubble-sent" : "chat-bubble-received"}">
        ${message.type === "image"
          ? `<img class="chat-photo" src="${escapeAttribute(message.image)}" alt="${escapeAttribute(tr("chat.photoAlt"))}">`
          : message.type === "location"
            ? `<a class="chat-location-card" href="https://www.google.com/maps?q=${encodeURIComponent(message.latitude)},${encodeURIComponent(message.longitude)}" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">⌖</span><span><strong>${escapeHtml(tr("chat.locationShared"))}</strong><small>${escapeHtml(tr("chat.openMaps"))}</small></span></a>`
            : message.type === "audio"
              ? `<audio class="chat-audio" controls preload="metadata" src="${escapeAttribute(message.audio)}">Browser tidak mendukung pemutar audio.</audio>`
            : `<p>${escapeHtml(message.text)}</p>`}
        <time datetime="${escapeAttribute(message.sentAt)}">${escapeHtml(new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(new Date(message.sentAt)))}</time>
      </article>`;
    }).join("")
    : `<p class="chat-empty">${escapeHtml(tr("chat.empty"))}</p>`;
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

async function saveChatMessage(propertyId, message) {
  if (koskuStaticMode) {
    showToast(tr("chat.requiresServer"));
    return false;
  }
  if (activeOwnerThread) {
    const ownerThread = activeOwnerThread;
    try {
      const result = await requestApi("api.php?action=owner-reply", {
        method: "POST",
        body: JSON.stringify({
          propertyId,
          recipientId: ownerThread.recipientId,
          message
        })
      });
      chatRefreshSequence++;
      if (activeOwnerThread === ownerThread &&
          String(activeChatProperty?.id) === String(propertyId)) {
        ownerThread.messages.push(result.message);
        renderChatMessages();
      }
      showToast(tr("chat.sent"));
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : tr("chat.notSaved"));
      return false;
    }
  }
  let thread = state.chatThreads.find(item => String(item.propertyId) === String(propertyId));
  const createdThread = !thread;
  if (!thread) {
    thread = { propertyId, messages: [] };
    state.chatThreads.push(thread);
  }
  message = { ...message, senderId: getSignedInAccount()?.id };
  thread.messages.push(message);
  try {
    const result = await requestApi("api.php?action=send-chat", {
      method: "POST",
      body: JSON.stringify({ propertyId, message })
    });
    chatRefreshSequence++;
    thread.messages[thread.messages.length - 1] = result.message || message;
  } catch (error) {
    thread.messages.pop();
    if (createdThread) state.chatThreads.pop();
    showToast(error instanceof Error ? error.message : "Pesan gagal dikirim.");
    return false;
  }
  if (activeChatProperty && String(activeChatProperty.id) === String(propertyId)) renderChatMessages();
  showToast(tr("chat.sent"));
  return true;
}

function resizeChatPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Pilih file gambar yang valid."));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error("Ukuran foto maksimal 10 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Foto tidak dapat dibaca."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Format foto tidak dapat dibuka."));
      image.onload = () => {
        const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        const compressedPhoto = canvas.toDataURL("image/jpeg", 0.75);
        if (compressedPhoto.length > 900_000) {
          reject(new Error("Foto terlalu besar untuk disimpan. Coba pilih foto lain."));
          return;
        }
        resolve(compressedPhoto);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function updateVoiceStatus() {
  const elapsed = Math.floor((Date.now() - voiceStartedAt) / 1000);
  const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const seconds = String(elapsed % 60).padStart(2, "0");
  document.querySelector("#chat-recording-status").textContent = tr("voice.recordingStatus", { time: `${minutes}:${seconds}` });
}

function finishVoiceRecording(saveRecording) {
  if (!voiceRecorder || voiceRecorder.state === "inactive") return;
  saveVoiceOnStop = saveRecording;
  window.clearInterval(voiceTimer);
  voiceTimer = null;
  voiceRecorder.stop();
}

async function startVoiceRecording() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    showToast(tr("chat.noVoiceSupport"));
    return;
  }
  const propertyId = activeChatProperty?.id;
  if (propertyId === undefined) return;
  try {
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const supportedType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"]
      .find(type => MediaRecorder.isTypeSupported(type));
    voiceRecorder = supportedType ? new MediaRecorder(voiceStream, { mimeType: supportedType }) : new MediaRecorder(voiceStream);
    voiceChunks = [];
    saveVoiceOnStop = true;
    voiceStartedAt = Date.now();
    voiceRecorder.addEventListener("dataavailable", event => {
      if (event.data.size) voiceChunks.push(event.data);
    });
    voiceRecorder.addEventListener("error", () => {
      showToast(tr("chat.recordingError"));
      finishVoiceRecording(false);
    }, { once: true });
    voiceRecorder.addEventListener("stop", () => {
      const recorder = voiceRecorder;
      const chunks = voiceChunks;
      const shouldSave = saveVoiceOnStop;
      voiceRecorder = null;
      voiceChunks = [];
      voiceStream.getTracks().forEach(track => track.stop());
      voiceStream = null;
      document.querySelector("#chat-voice-button").classList.remove("is-recording");
      document.querySelector("#chat-voice-button").setAttribute("aria-label", tr("chat.recordVoice"));
      document.querySelector("#chat-voice-button").title = tr("chat.recordVoice");
      document.querySelector("#chat-recording-status").hidden = true;
      if (!shouldSave) return;
      const audioType = (recorder.mimeType || chunks[0]?.type || "audio/webm").split(";")[0];
      const audioBlob = new Blob(chunks, { type: audioType });
      if (!audioBlob.size) {
        showToast(tr("chat.emptyAudio"));
        return;
      }
      if (audioBlob.size > 900_000) {
        showToast(tr("chat.audioTooLarge"));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => showToast(tr("chat.audioSaveError"));
      reader.onload = () => {
        if (!String(reader.result).match(/^data:audio\/(?:webm|ogg|mp4|mpeg);base64,/)) {
          showToast(tr("chat.audioFormatError"));
          return;
        }
        if (String(reader.result).length > 900_000) {
          showToast(tr("chat.audioTooLarge"));
          return;
        }
        void saveChatMessage(propertyId, { type: "audio", audio: reader.result, sentAt: new Date().toISOString() });
      };
      reader.readAsDataURL(audioBlob);
    }, { once: true });
    voiceRecorder.start();
    document.querySelector("#chat-voice-button").classList.add("is-recording");
    document.querySelector("#chat-voice-button").setAttribute("aria-label", tr("chat.finishVoice"));
    document.querySelector("#chat-voice-button").title = tr("chat.finishVoice");
    const status = document.querySelector("#chat-recording-status");
    status.hidden = false;
    updateVoiceStatus();
    voiceTimer = window.setInterval(() => {
      updateVoiceStatus();
      if (Date.now() - voiceStartedAt >= 60000) {
        showToast(tr("chat.maxDuration"));
        finishVoiceRecording(true);
      }
    }, 1000);
  } catch (error) {
    if (voiceStream) voiceStream.getTracks().forEach(track => track.stop());
    voiceStream = null;
    showToast(error.name === "NotAllowedError"
      ? tr("chat.microphoneDenied")
      : tr("chat.microphoneMissing"));
  }
}

function openModal(selector) {
  const modal = document.querySelector(selector);
  modal.hidden = false;
  document.body.classList.add("modal-open");
  modal.querySelector(".modal-close").focus();
}

function closeModal(modal) {
  if (modal.id === "chat-modal" && voiceRecorder?.state === "recording") finishVoiceRecording(false);
  if (modal.id === "chat-modal") stopChatPolling();
  if (modal.id === "detail-modal") {
    modal.querySelector(".detail-modal").classList.remove("owner-dashboard-modal");
    modal.classList.remove("owner-dashboard-backdrop");
    ownerDashboardData = null;
  }
  modal.hidden = true;
  if (document.querySelector(".modal-backdrop:not([hidden])") === null) document.body.classList.remove("modal-open");
}

function ownerDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? tr("owner.noDate")
    : new Intl.DateTimeFormat(window.koskuI18n?.language === "en" ? "en-US" : "id-ID", { dateStyle: "medium" }).format(date);
}

function renderOwnerDashboardListings() {
  if (!ownerDashboardData) return;
  const query = document.querySelector("#owner-listing-search").value.trim().toLocaleLowerCase();
  const selectedStatus = document.querySelector("#owner-listing-status").value;
  const sort = document.querySelector("#owner-listing-sort").value;
  const listings = [...ownerDashboardData.properties].filter(property =>
    `${property.name || ""} ${property.location || ""}`.toLocaleLowerCase().includes(query) &&
    (selectedStatus === "all" || (property.status || "approved") === selectedStatus)
  );
  listings.sort((left, right) => {
    if (sort === "price-asc") return Number(left.price || 0) - Number(right.price || 0);
    if (sort === "price-desc") return Number(right.price || 0) - Number(left.price || 0);
    const leftDate = Date.parse(left.submittedAt || left.createdAt || left.updatedAt || "") || 0;
    const rightDate = Date.parse(right.submittedAt || right.createdAt || right.updatedAt || "") || 0;
    return rightDate - leftDate;
  });
  const statusLabels = {
    approved: tr("admin.approved"),
    pending: tr("admin.pending"),
    rejected: tr("admin.rejected")
  };
  const container = document.querySelector("#owner-listing-cards");
  container.innerHTML = listings.map(property => {
    const status = ["approved", "pending", "rejected"].includes(property.status)
      ? property.status
      : "approved";
    const availability = property.availability === "unavailable" ? "unavailable" : "available";
    const availabilityLabel = availability === "available"
      ? tr("owner.availabilityAvailable")
      : tr("owner.availabilityUnavailable");
    const rating = Number(property.averageRating);
    const ratingLabel = property.averageRating !== null && property.averageRating !== undefined && Number.isFinite(rating)
      ? rating.toFixed(1)
      : "—";
    const date = ownerDate(property.submittedAt || property.createdAt || property.updatedAt);
    return `
      <article class="owner-listing-card">
        <img class="owner-listing-image" src="${escapeAttribute(property.image || "owner-avatar.svg")}" alt="" loading="lazy">
        <div class="owner-listing-main">
          <div class="owner-listing-heading">
            <div><strong>${escapeHtml(property.name || tr("admin.noName"))}</strong><p class="owner-listing-location">${escapeHtml(property.location || property.address || "—")}</p></div>
            <span class="owner-status-badge status-${status}">${statusLabels[status]}</span>
          </div>
          <div class="owner-listing-meta">
            <span>${escapeHtml(property.type || "—")}</span>
            <strong>Rp${new Intl.NumberFormat(window.koskuI18n?.language === "en" ? "en-US" : "id-ID").format(Number(property.price) || 0)} / ${window.koskuI18n?.language === "en" ? "month" : "bulan"}</strong>
          </div>
          <label class="owner-availability-control">
            <span>${escapeHtml(tr("owner.availability"))}</span>
            <select data-owner-availability="${escapeAttribute(property.id)}">
              <option value="available"${availability === "available" ? " selected" : ""}>${escapeHtml(tr("owner.availabilityAvailable"))}</option>
              <option value="unavailable"${availability === "unavailable" ? " selected" : ""}>${escapeHtml(tr("owner.availabilityUnavailable"))}</option>
            </select>
            <span class="property-availability-badge availability-${availability}">${escapeHtml(availabilityLabel)}</span>
          </label>
          <div class="owner-listing-performance">
            <span>${escapeHtml(tr("owner.favoriteCount"))}: <strong>${Number(property.favoriteCount) || 0}</strong></span>
            <span>${escapeHtml(tr("owner.reviewCount"))}: <strong>${Number(property.reviewCount) || 0}</strong></span>
            <span>${escapeHtml(tr("owner.averageRating"))}: <strong>${ratingLabel}</strong></span>
          </div>
          <small class="owner-listing-date">${escapeHtml(tr("owner.submitted"))}: ${escapeHtml(date)}</small>
          ${property.description || (Array.isArray(property.amenities) && property.amenities.length)
            ? `<details class="owner-listing-details"><summary>${escapeHtml(tr("owner.viewDetails"))}</summary><p>${escapeHtml(property.description || tr("owner.noDescription"))}</p>${Array.isArray(property.amenities) && property.amenities.length ? `<small>${escapeHtml(property.amenities.join(" · "))}</small>` : ""}</details>`
            : ""}
          <div class="owner-listing-actions">
            <button type="button" class="detail-link owner-action-button" data-edit-owner-property="${escapeAttribute(property.id)}" data-edit-name="${escapeAttribute(property.name)}" data-edit-location="${escapeAttribute(property.location)}" data-edit-price="${escapeAttribute(property.price)}">${escapeHtml(tr("owner.editListing"))}</button>
            <button type="button" class="detail-link owner-action-button" data-edit-owner-map="${escapeAttribute(property.id)}" data-edit-latitude="${escapeAttribute(property.latitude ?? "")}" data-edit-longitude="${escapeAttribute(property.longitude ?? "")}">${escapeHtml(tr("owner.updateMap"))}</button>
            <button type="button" class="detail-link owner-action-button owner-action-delete" data-delete-owner-property="${escapeAttribute(property.id)}">${escapeHtml(tr("owner.deleteListing"))}</button>
          </div>
        </div>
      </article>`;
  }).join("");
  const emptyState = document.querySelector("#owner-listing-empty");
  emptyState.hidden = listings.length !== 0;
  emptyState.querySelector(".owner-empty-copy").textContent = ownerDashboardData.properties.length
    ? tr("owner.noMatchingListings")
    : `${tr("owner.noListingsTitle")}. ${tr("owner.noListingsDescription")}`;
  document.querySelector("#owner-listing-count").textContent = String(listings.length);
}

function renderOwnerDashboard(data) {
  ownerDashboardData = data;
  const listings = data.properties;
  const statusCounts = listings.reduce((counts, property) => {
    const status = ["approved", "pending", "rejected"].includes(property.status) ? property.status : "approved";
    counts[status]++;
    return counts;
  }, { approved: 0, pending: 0, rejected: 0 });
  const inboxThreads = data.threads;
  const content = document.querySelector("#detail-content");
  content.innerHTML = `
    <section class="owner-dashboard">
      <aside class="owner-dashboard-sidebar" aria-label="${escapeAttribute(tr("owner.dashboardTitle"))}">
        <span class="owner-dashboard-brand">KosKu <small>${escapeHtml(tr("owner.dashboardTitle"))}</small></span>
        <nav class="owner-dashboard-nav" aria-label="${escapeAttribute(tr("admin.navigation"))}">
          <a href="#owner-dashboard-overview">${escapeHtml(tr("owner.dashboardOverview"))}</a>
          <a href="#owner-dashboard-listings">${escapeHtml(tr("owner.dashboardListings"))}</a>
          <a href="#owner-dashboard-messages">${escapeHtml(tr("owner.dashboardMessages"))}</a>
        </nav>
        <button class="button button-primary owner-dashboard-add" type="button" data-owner-add-listing>${escapeHtml(tr("owner.dashboardAdd"))}</button>
      </aside>
      <div class="owner-dashboard-main">
        <section class="owner-dashboard-overview" id="owner-dashboard-overview">
          <header class="owner-dashboard-header">
            <div><span class="owner-dashboard-kicker">${escapeHtml(tr("owner.dashboardTitle"))}</span><h2 id="detail-title">${escapeHtml(tr("owner.dashboardTitle"))}</h2><p>${escapeHtml(tr("owner.dashboardIntro"))}</p></div>
            <span class="owner-dashboard-user">${escapeHtml(state.account?.name || "")}</span>
          </header>
          <div class="owner-dashboard-stats">
            <article><span>${escapeHtml(tr("owner.totalListings"))}</span><strong>${listings.length}</strong></article>
            <article><span>${escapeHtml(tr("owner.activeListings"))}</span><strong>${statusCounts.approved}</strong></article>
            <article><span>${escapeHtml(tr("owner.pendingListings"))}</span><strong>${statusCounts.pending}</strong></article>
            <article><span>${escapeHtml(tr("owner.rejectedListings"))}</span><strong>${statusCounts.rejected}</strong></article>
          </div>
        </section>
        <section class="owner-dashboard-panel" id="owner-dashboard-listings" aria-labelledby="owner-listings-heading">
          <header class="owner-panel-header">
            <div><h3 id="owner-listings-heading">${escapeHtml(tr("owner.dashboardListings"))}</h3><p>${escapeHtml(tr("owner.listingsDescription"))}</p></div>
            <span class="owner-panel-count" id="owner-listing-count">${listings.length}</span>
          </header>
          <div class="owner-dashboard-filters">
            <label class="owner-dashboard-search"><span class="visually-hidden">${escapeHtml(tr("owner.searchListings"))}</span><input id="owner-listing-search" type="search" placeholder="${escapeAttribute(tr("owner.searchListingsPlaceholder"))}"></label>
            <label><span class="visually-hidden">${escapeHtml(tr("admin.filterStatus"))}</span><select id="owner-listing-status"><option value="all">${escapeHtml(tr("owner.allStatuses"))}</option><option value="approved">${escapeHtml(tr("admin.approved"))}</option><option value="pending">${escapeHtml(tr("admin.pending"))}</option><option value="rejected">${escapeHtml(tr("admin.rejected"))}</option></select></label>
            <label><span class="visually-hidden">${escapeHtml(tr("admin.sortBy"))}</span><select id="owner-listing-sort"><option value="recent">${escapeHtml(tr("owner.sortRecent"))}</option><option value="price-asc">${escapeHtml(tr("owner.sortPriceLow"))}</option><option value="price-desc">${escapeHtml(tr("owner.sortPriceHigh"))}</option></select></label>
          </div>
          <div class="owner-card-list" id="owner-listing-cards"></div>
          <p class="owner-empty-state" id="owner-listing-empty" hidden><span aria-hidden="true">⌂</span><span class="owner-empty-copy"></span></p>
        </section>
        <section class="owner-dashboard-panel" id="owner-dashboard-messages" aria-labelledby="owner-inbox-heading">
          <header class="owner-panel-header"><div><h3 id="owner-inbox-heading">${escapeHtml(tr("owner.dashboardMessages"))}</h3><p>${escapeHtml(tr("owner.noMessagesDescription"))}</p></div><span class="owner-panel-count">${inboxThreads.length}</span></header>
          ${inboxThreads.length ? `<div class="owner-card-list">${inboxThreads.map(thread => `
            <article class="owner-message-card">
              <div class="owner-message-heading"><strong>${escapeHtml(thread.participantName || tr("owner.tenant"))}</strong><small>${escapeHtml(tr("owner.messageCount", { count: Number(thread.messageCount) || 0 }))}</small></div>
              <p class="owner-message-property">${escapeHtml(thread.propertyName || tr("owner.roomListing"))}</p>
              <p class="owner-message-preview">${escapeHtml(thread.preview || tr("owner.newMessage"))}</p>
              <button type="button" class="detail-link owner-action-button" data-owner-chat-property="${escapeAttribute(thread.propertyId)}" data-owner-chat-recipient="${escapeAttribute(thread.participantId)}" data-owner-chat-name="${escapeAttribute(thread.participantName || tr("owner.tenant"))}">${escapeHtml(tr("owner.openConversation"))}</button>
            </article>
          `).join("")}</div>` : `<p class="owner-empty-state"><span aria-hidden="true">✉</span>${escapeHtml(tr("owner.noMessagesTitle"))}</p>`}
        </section>
      </div>
    </section>`;
  renderOwnerDashboardListings();
}

async function loadOwnerDashboard(showLoading = false) {
  const content = document.querySelector("#detail-content");
  if (showLoading) {
    content.innerHTML = `<section class="owner-dashboard-loading" role="status"><span class="owner-loading-indicator" aria-hidden="true"></span>${escapeHtml(tr("admin.loading"))}</section>`;
  }
  const [result, inbox] = await Promise.all([
    requestApi("api.php?action=owner-listings"),
    requestApi("api.php?action=owner-inbox")
  ]);
  renderOwnerDashboard({
    properties: Array.isArray(result.properties) ? result.properties : [],
    threads: Array.isArray(inbox.threads) ? inbox.threads : []
  });
}

function showOwnerDashboardError(error) {
  const message = error instanceof Error ? error.message : tr("owner.listingsLoadFailed");
  document.querySelector("#detail-content").innerHTML = `<section class="owner-dashboard-loading owner-dashboard-error" role="alert">${escapeHtml(message)}<button class="button button-outline" type="button" data-owner-reload>${escapeHtml(tr("admin.retry"))}</button></section>`;
}

document.querySelector("#search-form").addEventListener("submit", event => {
  event.preventDefault();
  state.search = document.querySelector("#location-input").value;
  state.budget = Number(document.querySelector("#budget-input").value);
  state.favoritesOnly = false;
  setActiveNavigation(document.querySelector('.main-nav a[href="#beranda"]'));
  renderProperties();
  document.querySelector("#daftar-kos").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.querySelector("#detail-content").addEventListener("click", event => {
  const chatButton = event.target.closest("[data-chat]");
  if (chatButton) openChat(chatButton.dataset.chat);
});

document.querySelector("#detail-content").addEventListener("submit", async event => {
  if (!event.target.matches("#review-form")) return;
  event.preventDefault();
  const form = event.target;
  if (!form.reportValidity()) return;
  const property = allProperties().find(item => String(item.id) === form.dataset.propertyId);
  if (!property) {
    showToast(tr("reviews.propertyMissing"));
    return;
  }
  const formData = new FormData(form);
  const text = String(formData.get("review")).trim();
  if (!text) {
    form.elements.review.focus();
    return;
  }
  const account = getSignedInAccount();
  const review = {
    propertyId: property.id,
    ownerId: getOwnerId(property),
    propertyRating: Number(formData.get("property-rating")),
    ownerRating: Number(formData.get("owner-rating")),
    text
  };
  if (!Number.isInteger(review.propertyRating) || review.propertyRating < 1 || review.propertyRating > 5 ||
      !Number.isInteger(review.ownerRating) || review.ownerRating < 1 || review.ownerRating > 5) {
    showToast(tr("reviews.ratingsRequired"));
    return;
  }
  if (!account) {
    showToast(tr("auth.loginRequired"));
    window.location.href = "login.html";
    return;
  }
  try {
    await requestApi("api.php?action=add-review", {
      method: "POST",
      body: JSON.stringify(review)
    });
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr("reviews.saveError"));
    return;
  }
  const localReview = {
    ...review,
    accountId: account.id,
    author: account.name,
    createdAt: new Date().toISOString()
  };
  state.reviews = [...state.reviews, localReview];
  renderProperties();
  showDetail(property.id);
  showToast(tr("reviews.saved"));
});

document.querySelector("#chat-call").addEventListener("click", event => {
  if (event.currentTarget.dataset.available !== "true") {
    event.preventDefault();
    showToast(tr("chat.noPhone"));
  }
});

document.querySelector("#chat-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.querySelector("#chat-input");
  const text = input.value.trim();
  if (!text || !activeChatProperty) return;
  if (await saveChatMessage(activeChatProperty.id, { type: "text", text, sentAt: new Date().toISOString() })) {
    input.value = "";
  }
});

document.querySelector("#chat-photo-input").addEventListener("change", async event => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file || !activeChatProperty) return;
  const propertyId = activeChatProperty.id;
  try {
    const image = await resizeChatPhoto(file);
    await saveChatMessage(propertyId, { type: "image", image, sentAt: new Date().toISOString() });
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr("chat.photoError"));
  } finally {
    input.value = "";
  }
});

document.querySelector("#chat-location-button").addEventListener("click", () => {
  if (!activeChatProperty) return;
  if (!navigator.geolocation) {
    showToast(tr("chat.noLocationSupport"));
    return;
  }
  const propertyId = activeChatProperty.id;
  navigator.geolocation.getCurrentPosition(
    position => {
      void saveChatMessage(propertyId, {
        type: "location",
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        sentAt: new Date().toISOString()
      });
    },
    error => {
      const messages = {
        1: tr("chat.locationDenied"),
        2: tr("chat.locationMissing"),
        3: tr("chat.locationTimeout")
      };
      showToast(messages[error.code] || tr("chat.locationError"));
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
  );
});

document.querySelector("#chat-voice-button").addEventListener("click", () => {
  if (voiceRecorder?.state === "recording") {
    finishVoiceRecording(true);
    return;
  }
  startVoiceRecording();
});

document.querySelector("#type-filters").addEventListener("click", event => {
  const button = event.target.closest("[data-type]");
  if (!button) return;
  state.type = button.dataset.type;
  document.querySelectorAll(".filter-chip").forEach(chip => chip.classList.toggle("selected", chip === button));
  renderProperties();
});

document.querySelector("#wifi-filter").addEventListener("change", event => {
  state.wifi = event.target.checked;
  renderProperties();
});
document.querySelector("#bathroom-filter").addEventListener("change", event => {
  state.bathroom = event.target.checked;
  renderProperties();
});
document.querySelector("#sort-select").addEventListener("change", event => {
  state.sort = event.target.value;
  renderProperties();
});

grid.addEventListener("click", async event => {
  const favoriteButton = event.target.closest("[data-favorite]");
  if (favoriteButton) {
    const id = favoriteButton.dataset.favorite;
    const updatedFavorites = isFavorite(id)
      ? state.favorites.filter(item => String(item) !== id)
      : [...state.favorites, id];
    if (!await saveStoredArray("kosku-favorites", updatedFavorites)) return;
    state.favorites = updatedFavorites;
    renderProperties();
    showToast(isFavorite(id) ? tr("favorite.saved") : tr("favorite.removed"));
    return;
  }
  const detailButton = event.target.closest("[data-detail]");
  if (detailButton) showDetail(detailButton.dataset.detail);
});

document.querySelector("#favorite-nav").addEventListener("click", event => {
  state.favoritesOnly = !state.favoritesOnly;
  setActiveNavigation(event.currentTarget);
  renderProperties();
  document.querySelector("#daftar-kos").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.querySelector("#reset-filters").addEventListener("click", () => {
  state.type = "Semua";
  state.favoritesOnly = false;
  state.visibleLimit = 6;
  state.search = "";
  state.budget = 0;
  state.wifi = false;
  state.bathroom = false;
  document.querySelector("#location-input").value = "";
  document.querySelector("#budget-input").value = "";
  document.querySelector("#wifi-filter").checked = false;
  document.querySelector("#bathroom-filter").checked = false;
  document.querySelectorAll(".filter-chip").forEach(chip => chip.classList.toggle("selected", chip.dataset.type === "Semua"));
  setActiveNavigation(document.querySelector('.main-nav a[href="#beranda"]'));
  renderProperties();
});

document.querySelector("#load-more").addEventListener("click", () => {
  state.favoritesOnly = false;
  state.visibleLimit += 6;
  document.querySelector("#favorite-nav").classList.remove("active");
  setActiveNavigation(document.querySelector('.main-nav a[href="#hasil-kos"]'));
  renderProperties();
  document.querySelector("#hasil-kos").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.querySelectorAll("#open-add-modal, #open-add-banner").forEach(button => {
  button.addEventListener("click", () => openModal("#add-modal"));
});

document.querySelector("#owner-listings-nav").addEventListener("click", async () => {
  const detailModal = document.querySelector("#detail-modal");
  detailModal.querySelector(".detail-modal").classList.add("owner-dashboard-modal");
  detailModal.classList.add("owner-dashboard-backdrop");
  openModal("#detail-modal");
  try {
    await loadOwnerDashboard(true);
  } catch (error) {
    showOwnerDashboardError(error);
    showToast(error instanceof Error ? error.message : tr("owner.listingsLoadFailed"));
  }
});

document.querySelector("#detail-content").addEventListener("input", event => {
  if (event.target.matches("#owner-listing-search")) renderOwnerDashboardListings();
});

document.querySelector("#detail-content").addEventListener("change", async event => {
  if (event.target.matches("#owner-listing-status, #owner-listing-sort")) {
    renderOwnerDashboardListings();
    return;
  }
  const availabilitySelect = event.target.closest("[data-owner-availability]");
  if (!availabilitySelect || !ownerDashboardData) return;
  const propertyId = availabilitySelect.dataset.ownerAvailability;
  const property = ownerDashboardData.properties.find(item => String(item.id) === String(propertyId));
  if (!property) return;
  const previousAvailability = property.availability === "unavailable" ? "unavailable" : "available";
  const availability = availabilitySelect.value;
  availabilitySelect.disabled = true;
  try {
    await requestApi("api.php?action=owner-update-property", {
      method: "POST",
      body: JSON.stringify({ id: propertyId, availability })
    });
    property.availability = availability;
    state.customProperties.forEach(item => {
      if (String(item.id) === String(propertyId)) item.availability = availability;
    });
    renderOwnerDashboardListings();
    renderProperties();
    showToast(tr("owner.availabilitySaved"));
  } catch (error) {
    availabilitySelect.value = previousAvailability;
    availabilitySelect.disabled = false;
    showToast(error instanceof Error ? error.message : tr("owner.availabilitySaveFailed"));
  }
});

document.querySelector("#detail-content").addEventListener("click", async event => {
  const reloadButton = event.target.closest("[data-owner-reload]");
  if (reloadButton) {
    try {
      await loadOwnerDashboard(true);
    } catch (error) {
      showOwnerDashboardError(error);
      showToast(error instanceof Error ? error.message : tr("owner.listingsLoadFailed"));
    }
    return;
  }
  const addListingButton = event.target.closest("[data-owner-add-listing]");
  if (addListingButton) {
    closeModal(document.querySelector("#detail-modal"));
    openModal("#add-modal");
    return;
  }
  const ownerChatButton = event.target.closest("[data-owner-chat-property]");
  if (ownerChatButton) {
    openOwnerChat({
      propertyId: ownerChatButton.dataset.ownerChatProperty,
      participantId: Number(ownerChatButton.dataset.ownerChatRecipient),
      participantName: ownerChatButton.dataset.ownerChatName
    });
    return;
  }
  const mapButton = event.target.closest("[data-edit-owner-map]");
  if (mapButton) {
    const latitude = window.prompt(tr("owner.latitude"), mapButton.dataset.editLatitude || "");
    if (latitude === null) return;
    const longitude = window.prompt(tr("owner.longitude"), mapButton.dataset.editLongitude || "");
    if (longitude === null) return;
    const latitudeValue = Number(latitude.trim());
    const longitudeValue = Number(longitude.trim());
    if (!latitude.trim() || !longitude.trim() ||
        !Number.isFinite(latitudeValue) || latitudeValue < -90 || latitudeValue > 90 ||
        !Number.isFinite(longitudeValue) || longitudeValue < -180 || longitudeValue > 180) {
      showToast(tr("owner.coordinatesInvalid"));
      return;
    }
    try {
      const result = await requestApi("api.php?action=owner-update-property", {
        method: "POST",
        body: JSON.stringify({
          id: mapButton.dataset.editOwnerMap,
          latitude: latitudeValue,
          longitude: longitudeValue
        })
      });
      const property = ownerDashboardData?.properties.find(item => String(item.id) === String(mapButton.dataset.editOwnerMap));
      if (property) {
        property.latitude = latitudeValue;
        property.longitude = longitudeValue;
        property.status = result.status || "pending";
        property.submittedAt = new Date().toISOString();
      }
      state.customProperties.forEach(item => {
        if (String(item.id) === String(mapButton.dataset.editOwnerMap)) {
          item.latitude = latitudeValue;
          item.longitude = longitudeValue;
          item.status = result.status || "pending";
        }
      });
      if (ownerDashboardData) renderOwnerDashboard(ownerDashboardData);
      renderProperties();
      showToast(tr("owner.mapUpdated"));
    } catch (error) {
      showToast(error instanceof Error ? error.message : tr("owner.mapUpdateFailed"));
    }
    return;
  }
  const editButton = event.target.closest("[data-edit-owner-property]");
  if (editButton) {
    const name = window.prompt(tr("owner.propertyName"), editButton.dataset.editName);
    if (name === null) return;
    const location = window.prompt(tr("owner.location"), editButton.dataset.editLocation);
    if (location === null) return;
    const price = window.prompt(tr("owner.monthlyPrice"), editButton.dataset.editPrice);
    if (price === null) return;
    const trimmedName = name.trim();
    const trimmedLocation = location.trim();
    const numericPrice = Number(price.trim());
    if (trimmedName.length < 2 || trimmedName.length > 60 ||
        trimmedLocation.length < 2 || trimmedLocation.length > 60 ||
        !Number.isInteger(numericPrice) || numericPrice < 1 || numericPrice > 1_000_000_000) {
      showToast(tr("owner.invalidEditFields"));
      return;
    }
    try {
      const result = await requestApi("api.php?action=owner-update-property", {
        method: "POST",
        body: JSON.stringify({
          id: editButton.dataset.editOwnerProperty,
          name: trimmedName,
          location: trimmedLocation,
          price: numericPrice
        })
      });
      const targetId = String(editButton.dataset.editOwnerProperty);
      const updatedStatus = result.status || "pending";
      const nowIso = new Date().toISOString();
      const ownerItem = ownerDashboardData?.properties.find(item => String(item.id) === targetId);
      if (ownerItem) {
        ownerItem.name = trimmedName;
        ownerItem.location = trimmedLocation;
        ownerItem.address = trimmedLocation;
        ownerItem.price = numericPrice;
        ownerItem.status = updatedStatus;
        ownerItem.submittedAt = nowIso;
      }
      state.customProperties.forEach(item => {
        if (String(item.id) === targetId) {
          item.name = trimmedName;
          item.location = trimmedLocation;
          item.address = trimmedLocation;
          item.price = numericPrice;
          item.status = updatedStatus;
          item.submittedAt = nowIso;
        }
      });
      if (ownerDashboardData) renderOwnerDashboard(ownerDashboardData);
      renderProperties();
      showToast(tr("owner.updatedPending"));
    } catch (error) {
      showToast(error instanceof Error ? error.message : tr("owner.updateFailed"));
    }
    return;
  }
  const deleteButton = event.target.closest("[data-delete-owner-property]");
  if (!deleteButton || !window.confirm(tr("owner.confirmDelete"))) return;
  try {
    await requestApi("api.php?action=owner-delete-property", {
      method: "POST",
      body: JSON.stringify({ id: deleteButton.dataset.deleteOwnerProperty })
    });
    state.customProperties = state.customProperties.filter(property =>
      String(property.id) !== String(deleteButton.dataset.deleteOwnerProperty)
    );
    if (ownerDashboardData) {
      ownerDashboardData.properties = ownerDashboardData.properties.filter(property =>
        String(property.id) !== String(deleteButton.dataset.deleteOwnerProperty)
      );
      renderOwnerDashboard(ownerDashboardData);
    } else {
      closeModal(document.querySelector("#detail-modal"));
    }
    renderProperties();
    showToast(tr("admin.deleted", { label: tr("admin.listingLabel") }));
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr("owner.deleteFailed"));
  }
});

function compressListingPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      reject(new Error(tr("owner.photoInvalid")));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(tr("owner.photoReadError")));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error(tr("owner.photoReadError")));
      image.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error(tr("owner.photoReadError")));
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL("image/jpeg", 0.82);
        if (compressed.length > 2_500_000) {
          reject(new Error(tr("owner.photoInvalid")));
          return;
        }
        resolve(compressed);
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

document.querySelector("#add-property-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const contact = String(formData.get("contact")).trim();
  if (!/^[+\d\s()-]{8,20}$/.test(contact)) {
    showToast(tr("owner.invalidPhone"));
    form.elements.contact.focus();
    return;
  }
  const amenities = String(formData.get("amenities") || "").split(",").map(item => item.trim()).filter(Boolean);
  const latitude = Number(formData.get("latitude"));
  const longitude = Number(formData.get("longitude"));
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    showToast(tr("owner.coordinatesInvalid"));
    return;
  }
  let listingImage = "https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=900&q=85";
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    try {
      listingImage = await compressListingPhoto(photo);
    } catch (error) {
      showToast(error instanceof Error ? error.message : tr("owner.photoReadError"));
      return;
    }
  }
  const newProperty = {
    id: `custom-${Date.now()}`,
    ownerId: getSignedInAccount()?.id || null,
    name: String(formData.get("name")).trim(),
    location: String(formData.get("location")).trim(),
    address: String(formData.get("location")).trim(),
    latitude,
    longitude,
    price: Number(formData.get("price")),
    type: String(formData.get("type")),
    availability: String(formData.get("availability") || "available"),
    amenities,
    contact,
    description: String(formData.get("description") || "").trim(),
    image: listingImage
  };
  try {
    await requestApi("api.php?action=submit-property", {
      method: "POST",
      body: JSON.stringify({ property: newProperty })
    });
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr("owner.submitFailed"));
    return;
  }
  state.customProperties = [{ ...newProperty, status: "pending" }, ...state.customProperties];
  state.favoritesOnly = false;
  state.search = "";
  state.budget = 0;
  state.wifi = false;
  state.bathroom = false;
  document.querySelector("#location-input").value = "";
  document.querySelector("#budget-input").value = "";
  document.querySelector("#wifi-filter").checked = false;
  document.querySelector("#bathroom-filter").checked = false;
  setActiveNavigation(document.querySelector('.main-nav a[href="#beranda"]'));
  document.querySelectorAll(".filter-chip").forEach(chip => chip.classList.toggle("selected", chip.dataset.type === "Semua"));
  state.type = "Semua";
  closeModal(document.querySelector("#add-modal"));
  form.reset();
  renderProperties();
  document.querySelector("#daftar-kos").scrollIntoView({ behavior: "smooth", block: "start" });
  showToast(tr("owner.submittedPending"));
});

document.querySelectorAll(".modal-backdrop").forEach(modal => {
  modal.addEventListener("click", event => {
    if (event.target === modal || event.target.closest(".modal-close")) closeModal(modal);
  });
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") document.querySelectorAll(".modal-backdrop:not([hidden])").forEach(closeModal);
});

document.querySelector("#menu-toggle").addEventListener("click", event => {
  const nav = document.querySelector(".main-nav");
  const expanded = event.currentTarget.getAttribute("aria-expanded") === "true";
  event.currentTarget.setAttribute("aria-expanded", String(!expanded));
  nav.classList.toggle("open", !expanded);
});
document.querySelectorAll(".main-nav a").forEach(link => link.addEventListener("click", () => {
  if (link.matches('[href="#beranda"], [href="#hasil-kos"]')) {
    setActiveNavigation(link);
    if (link.matches('[href="#hasil-kos"]') && state.favoritesOnly) {
      state.favoritesOnly = false;
      document.querySelector("#favorite-nav").classList.remove("active");
      renderProperties();
    }
  }
  document.querySelector(".main-nav").classList.remove("open");
  document.querySelector("#menu-toggle").setAttribute("aria-expanded", "false");
}));
document.querySelector("#favorite-nav").addEventListener("click", () => {
  document.querySelector(".main-nav").classList.remove("open");
  document.querySelector("#menu-toggle").setAttribute("aria-expanded", "false");
});

const initialNavigation = document.querySelector(`.main-nav a[href="${window.location.hash === "#hasil-kos" ? "#hasil-kos" : "#beranda"}"]`);
setActiveNavigation(initialNavigation);

initializeApp().catch(error => {
  console.error("Could not connect to the local KosKu server.", error);
  showToast("Tidak bisa terhubung ke database. Periksa Apache dan MySQL XAMPP, lalu muat ulang halaman.");
});
document.addEventListener("kosku:languagechange", () => {
  renderProperties();
  renderAccountNavigation();
  if (ownerDashboardData && document.querySelector("#detail-modal .detail-modal").classList.contains("owner-dashboard-modal")) {
    renderOwnerDashboard(ownerDashboardData);
  }
  if (activeDetailPropertyId !== null && !document.querySelector("#detail-modal").hidden) showDetail(activeDetailPropertyId);
  if (activeChatProperty && !document.querySelector("#chat-modal").hidden) renderChatMessages();
});
