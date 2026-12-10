import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const ADMIN_EMAIL = "vditvemissora@gmail.com";
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

const DEFAULT_PORTAL_CONFIG = {
  portalName: "Topa-Tudo do Produtor",
  regionLabel: "Mariana & Distritos",
  heroTitle: "Negócios Direto do Campo & Comércio Regional",
  heroSubtitle: "Gado, queijo artesanal, silagem, ferramentas, fretes rurais e terras direto com quem tem raiz e palavra na região.",
  whatsapp: "5531999999999",
  vipPriceText: "R$ 15,00 por 7 dias em destaque no topo",
  quoteBoi: "R$ 315,00/@",
  quoteLeite: "R$ 2,65/L",
  quoteMilho: "R$ 68,00/sc",
  quoteQueijo: "R$ 28,00/un",
  quoteSilagem: "R$ 380,00/t",
  quoteExtra: "Bezerro: R$ 1.850",
  districts: [
    "Sede / Centro",
    "Vargem do Itacolomi",
    "Padre Viegas",
    "Cachoeira do Brumado",
    "Monsenhor Horta",
    "Furquim",
    "Bandeirantes",
    "Camargos",
    "Santa Rita Durão",
    "Passagem de Mariana"
  ]
};

const firebaseConfig = {
  apiKey: "AIzaSyB9mD_j41PkVt7AiJw07jTI-gYScdTItlw",
  authDomain: "orcamentos-online-2e98e.firebaseapp.com",
  projectId: "orcamentos-online-2e98e",
  storageBucket: "orcamentos-online-2e98e.firebasestorage.app",
  messagingSenderId: "855035391412",
  appId: "1:855035391412:web:531035cf7032133ad216e1",
  measurementId: "G-RGC8RY8T9S"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ================= ESTADO GLOBAL =================
let currentUser = null;
let userProfile = null;
let isAdmin = false;
let portalConfig = { ...DEFAULT_PORTAL_CONFIG };
let allAds = [];
let allUsersMap = {};
let allSellerRatings = [];
let compressedPhotosBuffer = [];
let authMode = "login";
let afterAuthAction = null;
let temAlteracoesNaoSalvas = false;
let pendingExitAction = null;
let isCompactLayout = false;

// ================= UTILITÁRIOS =================
function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2700);
}

function cleanDigits(str) {
  return (str || "").replace(/\D/g, "");
}

function timeAgo(ts) {
  if (!ts) return "Agora";
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return "Agora";
  if (diffMin < 60) return `Há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `Há ${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  return `Há ${diffD} dia${diffD > 1 ? "s" : ""}`;
}

function renderStars(n) {
  const s = Math.min(5, Math.max(1, Math.round(Number(n) || 5)));
  return "★".repeat(s) + "☆".repeat(5 - s);
}

function getSellerRatingSummary(ownerUid) {
  const items = allSellerRatings.filter(r => r.sellerUid === ownerUid);
  if (items.length === 0) return null;
  const avg = items.reduce((acc, cur) => acc + (Number(cur.stars) || 5), 0) / items.length;
  return { avg: avg.toFixed(1), count: items.length };
}

function compressImageFile(file, maxWidth = 820, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const ratio = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ================= CONFIGURAÇÃO WHITE-LABEL & COTAÇÕES =================
function applyPortalConfig(cfg) {
  document.getElementById("portalBrandName").textContent = cfg.portalName || DEFAULT_PORTAL_CONFIG.portalName;
  document.getElementById("portalRegionPill").textContent = cfg.regionLabel || DEFAULT_PORTAL_CONFIG.regionLabel;
  document.getElementById("portalHeroTitle").textContent = cfg.heroTitle || DEFAULT_PORTAL_CONFIG.heroTitle;
  document.getElementById("portalHeroSubtitle").textContent = cfg.heroSubtitle || DEFAULT_PORTAL_CONFIG.heroSubtitle;

  const quotes = [
    cfg.quoteBoi ? `Boi Gordo: <strong>${cfg.quoteBoi}</strong>` : "",
    cfg.quoteLeite ? `Leite: <strong>${cfg.quoteLeite}</strong>` : "",
    cfg.quoteMilho ? `Milho: <strong>${cfg.quoteMilho}</strong>` : "",
    cfg.quoteQueijo ? `Queijo: <strong>${cfg.quoteQueijo}</strong>` : "",
    cfg.quoteSilagem ? `Silagem: <strong>${cfg.quoteSilagem}</strong>` : "",
    cfg.quoteExtra ? `<strong>${cfg.quoteExtra}</strong>` : ""
  ].filter(Boolean);

  document.getElementById("quotesTickerList").innerHTML = quotes
    .map(q => `<span class="market-item">${q}</span>`)
    .join("");

  const districts = Array.isArray(cfg.districts) && cfg.districts.length > 0
    ? cfg.districts
    : DEFAULT_PORTAL_CONFIG.districts;

  const filterDist = document.getElementById("filterDistrict");
  const currentFilterVal = filterDist.value;
  filterDist.innerHTML = `<option value="">Todos os distritos</option>` +
    districts.map(d => `<option value="${d}">${d}</option>`).join("");
  if (districts.includes(currentFilterVal)) filterDist.value = currentFilterVal;

  const propDist = document.getElementById("propDistrict");
  propDist.innerHTML = districts.map(d => `<option value="${d}">${d}</option>`).join("");
}

function populateAdminFields(cfg) {
  document.getElementById("admPortalName").value = cfg.portalName ?? DEFAULT_PORTAL_CONFIG.portalName;
  document.getElementById("admRegionLabel").value = cfg.regionLabel ?? DEFAULT_PORTAL_CONFIG.regionLabel;
  document.getElementById("admHeroTitle").value = cfg.heroTitle ?? DEFAULT_PORTAL_CONFIG.heroTitle;
  document.getElementById("admHeroSubtitle").value = cfg.heroSubtitle ?? DEFAULT_PORTAL_CONFIG.heroSubtitle;
  document.getElementById("admWhatsapp").value = cfg.whatsapp ?? DEFAULT_PORTAL_CONFIG.whatsapp;
  document.getElementById("admVipPriceText").value = cfg.vipPriceText ?? DEFAULT_PORTAL_CONFIG.vipPriceText;
  document.getElementById("admQuoteBoi").value = cfg.quoteBoi ?? DEFAULT_PORTAL_CONFIG.quoteBoi;
  document.getElementById("admQuoteLeite").value = cfg.quoteLeite ?? DEFAULT_PORTAL_CONFIG.quoteLeite;
  document.getElementById("admQuoteMilho").value = cfg.quoteMilho ?? DEFAULT_PORTAL_CONFIG.quoteMilho;
  document.getElementById("admQuoteQueijo").value = cfg.quoteQueijo ?? DEFAULT_PORTAL_CONFIG.quoteQueijo;
  document.getElementById("admQuoteSilagem").value = cfg.quoteSilagem ?? DEFAULT_PORTAL_CONFIG.quoteSilagem;
  document.getElementById("admQuoteExtra").value = cfg.quoteExtra ?? DEFAULT_PORTAL_CONFIG.quoteExtra;
  document.getElementById("admDistrictsList").value = (cfg.districts || DEFAULT_PORTAL_CONFIG.districts).join(", ");
  setAdminDirty(false);
}

function setAdminDirty(dirty) {
  temAlteracoesNaoSalvas = dirty;
  const badge = document.getElementById("adminDirtyBadge");
  if (!badge) return;
  badge.textContent = dirty ? "● Alterações não salvas" : "✓ Tudo salvo";
  badge.classList.toggle("unsaved", dirty);
}

async function saveAdminConfig() {
  if (!isAdmin) return;
  const rawDistricts = document.getElementById("admDistrictsList").value
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  const newCfg = {
    portalName: document.getElementById("admPortalName").value.trim() || DEFAULT_PORTAL_CONFIG.portalName,
    regionLabel: document.getElementById("admRegionLabel").value.trim() || DEFAULT_PORTAL_CONFIG.regionLabel,
    heroTitle: document.getElementById("admHeroTitle").value.trim() || DEFAULT_PORTAL_CONFIG.heroTitle,
    heroSubtitle: document.getElementById("admHeroSubtitle").value.trim() || DEFAULT_PORTAL_CONFIG.heroSubtitle,
    whatsapp: cleanDigits(document.getElementById("admWhatsapp").value) || DEFAULT_PORTAL_CONFIG.whatsapp,
    vipPriceText: document.getElementById("admVipPriceText").value.trim() || DEFAULT_PORTAL_CONFIG.vipPriceText,
    quoteBoi: document.getElementById("admQuoteBoi").value.trim(),
    quoteLeite: document.getElementById("admQuoteLeite").value.trim(),
    quoteMilho: document.getElementById("admQuoteMilho").value.trim(),
    quoteQueijo: document.getElementById("admQuoteQueijo").value.trim(),
    quoteSilagem: document.getElementById("admQuoteSilagem").value.trim(),
    quoteExtra: document.getElementById("admQuoteExtra").value.trim(),
    districts: rawDistricts.length > 0 ? rawDistricts : DEFAULT_PORTAL_CONFIG.districts,
    updatedAt: Date.now()
  };

  await setDoc(doc(db, "topatudo_config", "geral"), newCfg, { merge: true });
  portalConfig = { ...newCfg };
  setAdminDirty(false);

  const btn = document.getElementById("btnSaveAdminPortal");
  btn.textContent = "✓ Configurações Salvas!";
  btn.classList.add("saved-ok");
  setTimeout(() => {
    btn.textContent = "Salvar Configurações do Portal";
    btn.classList.remove("saved-ok");
  }, 2000);
}

window.addEventListener("beforeunload", (e) => {
  if (temAlteracoesNaoSalvas) {
    e.preventDefault();
    e.returnValue = "";
  }
});

function requestSafeAdminExit(callback) {
  if (!temAlteracoesNaoSalvas) {
    callback();
    return;
  }
  pendingExitAction = callback;
  document.getElementById("unsavedModal").classList.add("open");
}

document.getElementById("btnUnsavedSave").addEventListener("click", async () => {
  await saveAdminConfig();
  document.getElementById("unsavedModal").classList.remove("open");
  if (pendingExitAction) {
    const fn = pendingExitAction;
    pendingExitAction = null;
    fn();
  }
});

document.getElementById("btnUnsavedDiscard").addEventListener("click", () => {
  populateAdminFields(portalConfig);
  document.getElementById("unsavedModal").classList.remove("open");
  if (pendingExitAction) {
    const fn = pendingExitAction;
    pendingExitAction = null;
    fn();
  }
});

document.getElementById("btnUnsavedStay").addEventListener("click", () => {
  pendingExitAction = null;
  document.getElementById("unsavedModal").classList.remove("open");
});

document.querySelectorAll(".adm-field").forEach(el => {
  el.addEventListener("input", () => setAdminDirty(true));
  el.addEventListener("change", () => setAdminDirty(true));
});

document.getElementById("btnSaveAdminPortal").addEventListener("click", saveAdminConfig);

onSnapshot(doc(db, "topatudo_config", "geral"), (snap) => {
  const data = snap.exists() ? { ...DEFAULT_PORTAL_CONFIG, ...snap.data() } : { ...DEFAULT_PORTAL_CONFIG };
  portalConfig = { ...data };
  applyPortalConfig(portalConfig);
  if (!temAlteracoesNaoSalvas) {
    populateAdminFields(portalConfig);
  }
});

// ================= NAVEGAÇÃO ENTRE TELAS =================
function switchView(viewName) {
  const go = () => {
    document.getElementById("viewFeed").style.display = viewName === "feed" ? "block" : "none";
    document.getElementById("viewAccount").style.display = viewName === "account" ? "block" : "none";
    document.getElementById("viewAdmin").style.display = viewName === "admin" ? "block" : "none";
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const leavingAdmin = document.getElementById("viewAdmin").style.display === "block" && viewName !== "admin";
  if (leavingAdmin) {
    requestSafeAdminExit(go);
  } else {
    go();
  }
}

document.getElementById("btnHomeBrand").addEventListener("click", () => switchView("feed"));
document.getElementById("btnBackFromAccount").addEventListener("click", () => switchView("feed"));
document.getElementById("btnBackFromAdmin").addEventListener("click", () => switchView("feed"));
document.getElementById("btnNavMyAccount").addEventListener("click", () => switchView("account"));
document.getElementById("btnNavAdmin").addEventListener("click", () => switchView("admin"));

// ================= AUTENTICAÇÃO E PERFIL =================
function openAuthModal(mode = "login", callbackAfter = null) {
  authMode = mode;
  afterAuthAction = callbackAfter;
  document.getElementById("authErrorBox").style.display = "none";
  document.getElementById("tabAuthLogin").classList.toggle("active", mode === "login");
  document.getElementById("tabAuthRegister").classList.toggle("active", mode === "register");
  document.getElementById("registerExtraFields").style.display = mode === "register" ? "block" : "none";
  document.getElementById("btnSubmitAuth").textContent = mode === "login" ? "Entrar" : "Criar Cadastro";
  document.getElementById("authModal").classList.add("open");
}

document.getElementById("btnOpenAuthLogin").addEventListener("click", () => openAuthModal("login"));
document.getElementById("btnCloseAuthModal").addEventListener("click", () => document.getElementById("authModal").classList.remove("open"));
document.getElementById("tabAuthLogin").addEventListener("click", () => openAuthModal("login", afterAuthAction));
document.getElementById("tabAuthRegister").addEventListener("click", () => openAuthModal("register", afterAuthAction));

document.getElementById("btnSubmitAuth").addEventListener("click", async () => {
  const email = document.getElementById("authEmail").value.trim().toLowerCase();
  const pass = document.getElementById("authPassword").value;
  const errBox = document.getElementById("authErrorBox");
  errBox.style.display = "none";

  if (!email || !pass) {
    errBox.textContent = "Informe seu e-mail e sua senha.";
    errBox.style.display = "block";
    return;
  }

  try {
    if (authMode === "register") {
      const name = document.getElementById("regUserName").value.trim();
      const whatsapp = cleanDigits(document.getElementById("regUserWhatsapp").value);
      if (!name || whatsapp.length < 10) {
        errBox.textContent = "Informe seu nome e um WhatsApp válido com DDD.";
        errBox.style.display = "block";
        return;
      }

      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await setDoc(doc(db, "topatudo_usuarios", cred.user.uid), {
        uid: cred.user.uid,
        email,
        name,
        whatsapp,
        verified: false,
        properties: [],
        createdAt: Date.now()
      });
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
    }

    document.getElementById("authModal").classList.remove("open");
    if (afterAuthAction) {
      const fn = afterAuthAction;
      afterAuthAction = null;
      fn();
    }
  } catch (err) {
    errBox.textContent = err.code === "auth/email-already-in-use"
      ? "Este e-mail já está cadastrado. Clique em 'Já tenho conta'."
      : "Não foi possível entrar. Verifique e-mail e senha.";
    errBox.style.display = "block";
  }
});

document.getElementById("btnSignOut").addEventListener("click", () => {
  requestSafeAdminExit(() => {
    signOut(auth);
    switchView("feed");
  });
});

let unsubProfile = null;
onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (unsubProfile) unsubProfile();

  if (user) {
    isAdmin = (user.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase();
    document.getElementById("guestHeaderActions").style.display = "none";
    document.getElementById("userHeaderActions").style.display = "flex";
    document.getElementById("btnNavAdmin").style.display = isAdmin ? "inline-flex" : "none";

    unsubProfile = onSnapshot(doc(db, "topatudo_usuarios", user.uid), (snap) => {
      userProfile = snap.exists()
        ? snap.data()
        : { uid: user.uid, email: user.email, name: user.email.split("@")[0], whatsapp: "", verified: false, properties: [] };
      renderMyProperties();
      renderMyAds();
    });
  } else {
    isAdmin = false;
    userProfile = null;
    document.getElementById("guestHeaderActions").style.display = "flex";
    document.getElementById("userHeaderActions").style.display = "none";
  }
});

// ================= BASE DE PRODUTORES & AVALIAÇÕES =================
onSnapshot(collection(db, "topatudo_usuarios"), (snap) => {
  const map = {};
  const list = [];
  snap.docs.forEach(d => {
    const u = { id: d.id, ...d.data() };
    map[u.uid || d.id] = u;
    list.push(u);
  });
  allUsersMap = map;
  renderAdminUsers(list);
  renderFeed();
});

onSnapshot(query(collection(db, "topatudo_avaliacoes"), orderBy("createdAt", "desc")), (snap) => {
  allSellerRatings = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderFeed();
});

// ================= CADASTRO DE PROPRIEDADES / FAZENDAS =================
document.getElementById("btnSaveProperty").addEventListener("click", async () => {
  if (!currentUser || !userProfile) return;
  const district = document.getElementById("propDistrict").value;
  const name = document.getElementById("propName").value.trim();
  const familyRef = document.getElementById("propFamilyRef").value.trim();
  const mapsLink = document.getElementById("propMapsLink").value.trim();

  if (!name || !familyRef) {
    showToast("Informe o nome da fazenda/comunidade e a referência familiar.");
    return;
  }

  const newProp = {
    id: "prop_" + Date.now(),
    district,
    name,
    familyRef,
    mapsLink
  };

  const updatedProps = [...(userProfile.properties || []), newProp];
  await setDoc(doc(db, "topatudo_usuarios", currentUser.uid), {
    ...userProfile,
    properties: updatedProps
  }, { merge: true });

  document.getElementById("propName").value = "";
  document.getElementById("propFamilyRef").value = "";
  document.getElementById("propMapsLink").value = "";
  showToast("Propriedade salva no seu perfil!");
});

function renderMyProperties() {
  const listEl = document.getElementById("myPropertiesList");
  const props = userProfile?.properties || [];

  if (props.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Nenhuma propriedade cadastrada ainda. Adicione acima para anunciar.</div>';
    return;
  }

  listEl.innerHTML = props.map(p => `
    <div class="data-row">
      <div>
        <strong style="font-size:0.9rem;">${p.name}</strong>
        <div style="font-size:0.78rem; color:var(--text-secondary);">
          Distrito: <strong>${p.district}</strong> • Ref: ${p.familyRef}
        </div>
      </div>
      <button type="button" class="btn btn-danger-soft btn-sm" data-del-prop="${p.id}">Remover</button>
    </div>
  `).join("");

  listEl.querySelectorAll("[data-del-prop]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const filtered = props.filter(item => item.id !== btn.dataset.delProp);
      await updateDoc(doc(db, "topatudo_usuarios", currentUser.uid), { properties: filtered });
      showToast("Propriedade removida.");
    });
  });
}

// ================= PUBLICAR ANÚNCIO =================
function openPostAdFlow() {
  if (!currentUser) {
    openAuthModal("register", openPostAdFlow);
    return;
  }

  const props = userProfile?.properties || [];
  if (props.length === 0) {
    switchView("account");
    showToast("Cadastre primeiro sua fazenda, sítio ou ponto de referência.");
    return;
  }

  const sel = document.getElementById("adPropertySelect");
  sel.innerHTML = props.map(p => `
    <option value="${p.id}">${p.name} — ${p.district} (${p.familyRef})</option>
  `).join("");

  compressedPhotosBuffer = [];
  document.getElementById("adPhotosInput").value = "";
  document.getElementById("adPhotosPreview").innerHTML = "";
  document.getElementById("postAdModal").classList.add("open");
}

document.getElementById("btnOpenPostGuest").addEventListener("click", openPostAdFlow);
document.getElementById("btnOpenPostUser").addEventListener("click", openPostAdFlow);
document.getElementById("btnHeroPost").addEventListener("click", openPostAdFlow);
document.getElementById("btnNewAdFromAccount").addEventListener("click", openPostAdFlow);
document.getElementById("btnClosePostModal").addEventListener("click", () => document.getElementById("postAdModal").classList.remove("open"));

document.getElementById("btnQuickAddPropFromModal").addEventListener("click", () => {
  document.getElementById("postAdModal").classList.remove("open");
  switchView("account");
});

document.getElementById("adPriceType").addEventListener("change", (e) => {
  document.getElementById("adPriceInputWrap").style.display = e.target.value === "valor" ? "block" : "none";
});

document.getElementById("adPhotosInput").addEventListener("change", async (e) => {
  const files = Array.from(e.target.files || []).slice(0, 3);
  compressedPhotosBuffer = [];
  const preview = document.getElementById("adPhotosPreview");
  preview.innerHTML = "<span style='font-size:0.78rem; color:var(--text-muted);'>Otimizando fotos...</span>";

  for (const f of files) {
    const dataUrl = await compressImageFile(f);
    compressedPhotosBuffer.push(dataUrl);
  }

  preview.innerHTML = compressedPhotosBuffer.map(src => `<img src="${src}" alt="Prévia" />`).join("");
});

document.getElementById("btnPublishAd").addEventListener("click", async () => {
  if (!currentUser || !userProfile) return;

  const propId = document.getElementById("adPropertySelect").value;
  const chosenProp = (userProfile.properties || []).find(p => p.id === propId);
  const category = document.getElementById("adCategory").value;
  const priceType = document.getElementById("adPriceType").value;
  const priceValue = document.getElementById("adPriceValue").value.trim();
  const title = document.getElementById("adTitle").value.trim();
  const description = document.getElementById("adDescription").value.trim();

  if (!chosenProp || !title) {
    showToast("Preencha o título e selecione a propriedade.");
    return;
  }

  const priceDisplay = priceType === "valor"
    ? (priceValue ? `R$ ${priceValue}` : "A combinar")
    : priceType === "troca"
      ? "Aceito Troca"
      : "A combinar";

  const now = Date.now();
  await addDoc(collection(db, "topatudo_anuncios"), {
    ownerUid: currentUser.uid,
    ownerName: userProfile.name || "Produtor",
    ownerWhatsapp: userProfile.whatsapp || "",
    district: chosenProp.district,
    propertyName: chosenProp.name,
    familyRef: chosenProp.familyRef,
    mapsLink: chosenProp.mapsLink || "",
    category,
    title,
    priceDisplay,
    description,
    photos: compressedPhotosBuffer,
    vip: false,
    status: "active",
    createdAt: now,
    expiresAt: now + THIRTY_DAYS_MS
  });

  document.getElementById("adTitle").value = "";
  document.getElementById("adPriceValue").value = "";
  document.getElementById("adDescription").value = "";
  document.getElementById("postAdModal").classList.remove("open");
  showToast("Anúncio publicado com sucesso!");
});

// ================= VITRINE, FILTROS & DETALHES =================
onSnapshot(query(collection(db, "topatudo_anuncios"), orderBy("createdAt", "desc")), (snap) => {
  allAds = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  updatePropertySubfilterOptions();
  renderFeed();
  renderMyAds();
  renderAdminAds();
});

function updatePropertySubfilterOptions() {
  const selectedDistrict = document.getElementById("filterDistrict").value;
  const propSelect = document.getElementById("filterProperty");
  const prevVal = propSelect.value;

  const activeAds = allAds.filter(a => a.status === "active");
  const scopedAds = selectedDistrict
    ? activeAds.filter(a => a.district === selectedDistrict)
    : activeAds;

  const uniqueProps = [...new Set(scopedAds.map(a => a.propertyName).filter(Boolean))].sort();
  propSelect.innerHTML = `<option value="">Todas as propriedades</option>` +
    uniqueProps.map(p => `<option value="${p}">${p}</option>`).join("");

  if (uniqueProps.includes(prevVal)) propSelect.value = prevVal;
}

function buildAdCardHtml(ad) {
  const photos = Array.isArray(ad.photos) ? ad.photos : [];
  const cover = photos.length > 0
    ? `<img src="${photos[0]}" alt="${ad.title}" loading="lazy" />`
    : `<div class="media-placeholder">
         <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
         <span>Sem foto</span>
       </div>`;

  const ownerDoc = allUsersMap[ad.ownerUid];
  const isVerified = Boolean(ownerDoc?.verified);
  const ratingInfo = getSellerRatingSummary(ad.ownerUid);

  const zapDigits = cleanDigits(ad.ownerWhatsapp);
  const waNumber = zapDigits.startsWith("55") ? zapDigits : `55${zapDigits}`;
  const waMsg = `Olá ${ad.ownerName}! Vi seu anúncio *"${ad.title}"* (${ad.propertyName} - ${ad.district}) no ${portalConfig.portalName} e tenho interesse.`;
  const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(waMsg)}`;

  return `
    <article class="listing-card ${ad.vip ? "is-vip" : ""}">
      <div class="listing-media" data-open-ad="${ad.id}">
        ${cover}
        ${ad.vip ? `<span class="badge-vip">★ DESTAQUE</span>` : ""}
        ${photos.length > 1 ? `<span class="badge-photo-count">${photos.length} fotos</span>` : ""}
        <span class="badge-cat">${ad.category}</span>
      </div>
      <div class="listing-body">
        <div>
          <div class="ad-price">${ad.priceDisplay}</div>
          <h3 class="listing-title" data-open-ad="${ad.id}">${ad.title}</h3>
          <div class="property-tag">
            <span class="property-tag-main">${ad.propertyName} • ${ad.district}</span>
            <span class="property-tag-ref">Ref: ${ad.familyRef}</span>
          </div>
        </div>
        <div>
          <div class="seller-strip">
            <span class="seller-name-wrap">
              <strong style="color:var(--text-secondary);">${ad.ownerName}</strong>
              ${isVerified ? `<span class="verified-seal">✓ Verificado</span>` : ""}
              ${ratingInfo ? `<span style="color:var(--amber-800); font-weight:700;">★ ${ratingInfo.avg}</span>` : ""}
            </span>
            <span>${timeAgo(ad.createdAt)}</span>
          </div>
          <div class="card-cta-row">
            <a href="${waUrl}" target="_blank" rel="noopener" style="text-decoration:none;">
              <button type="button" class="btn-zap">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
                <span>WhatsApp</span>
              </button>
            </a>
            <button type="button" class="btn-share-icon" data-share-ad="${ad.id}" title="Compartilhar anúncio" aria-label="Compartilhar">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            </button>
          </div>
        </div>
      </div>
    </article>
  `;
}

function renderFeed() {
  const term = (document.getElementById("filterSearch").value || "").toLowerCase().trim();
  const cat = document.getElementById("filterCategory").value;
  const dist = document.getElementById("filterDistrict").value;
  const prop = document.getElementById("filterProperty").value;
  const now = Date.now();

  document.querySelectorAll(".cat-chip").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.qcat === cat);
  });

  const visibleAds = allAds.filter(ad => {
    if (ad.status !== "active") return false;
    if (ad.expiresAt && now > ad.expiresAt) return false;
    if (cat && ad.category !== cat) return false;
    if (dist && ad.district !== dist) return false;
    if (prop && ad.propertyName !== prop) return false;
    if (term) {
      const hay = `${ad.title} ${ad.description} ${ad.propertyName} ${ad.district} ${ad.familyRef} ${ad.ownerName}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });

  document.getElementById("adsCountLabel").textContent = `${visibleAds.length} anúncio${visibleAds.length === 1 ? "" : "s"} disponível${visibleAds.length === 1 ? "" : "is"}`;

  const vipAds = visibleAds.filter(a => a.vip);
  const regularAds = visibleAds.filter(a => !a.vip);

  const vipSection = document.getElementById("vipSection");
  const vipGrid = document.getElementById("vipAdsGrid");
  vipGrid.classList.toggle("compact-list", isCompactLayout);
  if (vipAds.length > 0) {
    vipSection.style.display = "block";
    vipGrid.innerHTML = vipAds.map(buildAdCardHtml).join("");
  } else {
    vipSection.style.display = "none";
  }

  const regGrid = document.getElementById("regularAdsGrid");
  regGrid.classList.toggle("compact-list", isCompactLayout);
  regGrid.innerHTML = regularAds.length > 0
    ? regularAds.map(buildAdCardHtml).join("")
    : '<div class="empty-state" style="grid-column:1/-1;">Nenhum anúncio encontrado para esses filtros. Publique o primeiro agora mesmo.</div>';

  document.querySelectorAll("[data-open-ad]").forEach(el => {
    el.addEventListener("click", () => openAdDetail(el.dataset.openAd));
  });

  document.querySelectorAll("[data-share-ad]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const ad = allAds.find(a => a.id === btn.dataset.shareAd);
      if (!ad) return;
      const shareText = `*${ad.title}* — *${ad.priceDisplay}*\nLocal: ${ad.propertyName} (${ad.district} • Ref: ${ad.familyRef})\nProdutor: ${ad.ownerName}\nVeja no ${portalConfig.portalName}: ${window.location.origin}`;

      if (navigator.share) {
        try {
          await navigator.share({ title: ad.title, text: shareText, url: window.location.origin });
          return;
        } catch (_) {}
      }
      navigator.clipboard.writeText(shareText).then(() => {
        showToast("Resumo copiado! Cole nos grupos de WhatsApp.");
      });
    });
  });
}

function openAdDetail(adId) {
  const ad = allAds.find(a => a.id === adId);
  if (!ad) return;

  const ownerDoc = allUsersMap[ad.ownerUid];
  const isVerified = Boolean(ownerDoc?.verified);
  const sellerReviews = allSellerRatings.filter(r => r.sellerUid === ad.ownerUid);
  const ratingInfo = getSellerRatingSummary(ad.ownerUid);
  const photos = Array.isArray(ad.photos) ? ad.photos : [];

  document.getElementById("detailCategoryBadge").textContent = ad.category;

  const galleryHtml = photos.length > 0
    ? `<div class="gallery-stage">
         <img id="detailMainPhoto" class="gallery-main-img" src="${photos[0]}" alt="${ad.title}" />
         ${photos.length > 1
           ? `<div class="gallery-thumbs">
                ${photos.map((src, idx) => `
                  <button type="button" class="gallery-thumb-btn ${idx === 0 ? "active" : ""}" data-thumb-src="${src}">
                    <img src="${src}" alt="Miniatura ${idx + 1}" />
                  </button>
                `).join("")}
              </div>`
           : ""}
       </div>`
    : "";

  const zapDigits = cleanDigits(ad.ownerWhatsapp);
  const waNumber = zapDigits.startsWith("55") ? zapDigits : `55${zapDigits}`;
  const waMsg = `Olá ${ad.ownerName}! Vi seu anúncio *"${ad.title}"* (${ad.propertyName} - ${ad.district}) no ${portalConfig.portalName}.`;

  const reviewsHtml = sellerReviews.length === 0
    ? `<div style="font-size:0.8rem; color:var(--text-muted);">Ainda não há avaliações registradas para este produtor.</div>`
    : sellerReviews.slice(0, 4).map(r => `
        <div style="border-top:1px solid var(--border-hairline); padding:7px 0; font-size:0.82rem;">
          <span style="color:var(--amber-500);">${renderStars(r.stars)}</span> <strong>${r.buyerName}</strong>: "${r.comment}"
        </div>
      `).join("");

  document.getElementById("detailContent").innerHTML = `
    ${galleryHtml}
    <div class="ad-price" style="font-size:1.45rem; margin-bottom:4px;">${ad.priceDisplay}</div>
    <h3 style="font-size:1.18rem; margin-bottom:12px;">${ad.title}</h3>

    <div class="property-tag" style="padding:12px 14px; margin-bottom:14px;">
      <span class="property-tag-main" style="font-size:0.86rem;">Propriedade: ${ad.propertyName} — Distrito de ${ad.district}</span>
      <span class="property-tag-ref" style="font-size:0.82rem;">Referência / Família: ${ad.familyRef}</span>
      <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:6px;">
        Produtor: <strong>${ad.ownerName}</strong> ${isVerified ? `<span class="verified-seal">✓ Verificado</span>` : ""} • Publicado ${timeAgo(ad.createdAt)}
      </div>
      ${ad.mapsLink ? `<div style="margin-top:8px;"><a href="${ad.mapsLink}" target="_blank" rel="noopener" style="color:var(--forest-800); font-weight:700; font-size:0.82rem;">Abrir localização no Google Maps →</a></div>` : ""}
    </div>

    <p style="font-size:0.92rem; color:var(--text-secondary); white-space:pre-line; margin-bottom:16px;">${ad.description || "Sem descrição adicional."}</p>

    <a href="https://wa.me/${waNumber}?text=${encodeURIComponent(waMsg)}" target="_blank" rel="noopener" style="text-decoration:none; display:block; margin-bottom:18px;">
      <button type="button" class="btn-zap" style="padding:12px; font-size:0.92rem;">Conversar no WhatsApp com ${ad.ownerName}</button>
    </a>

    <div style="background:var(--bg-canvas); border:1px solid var(--border-hairline); border-radius:14px; padding:14px;">
      <div style="font-weight:700; font-size:0.88rem; margin-bottom:6px;">
        Reputação de ${ad.ownerName} ${ratingInfo ? `(★ ${ratingInfo.avg} • ${ratingInfo.count} avaliações)` : ""}
      </div>
      ${reviewsHtml}
      <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border-hairline);">
        <div style="font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:6px;">Negociou com este produtor? Deixe sua avaliação:</div>
        <div class="grid-2" style="margin-bottom:8px;">
          <select id="sellerRateStars" style="padding:8px; font-size:0.82rem;">
            <option value="5">★★★★★ (5 - Excelente)</option>
            <option value="4">★★★★☆ (4 - Muito bom)</option>
            <option value="3">★★★☆☆ (3 - Regular)</option>
            <option value="2">★★☆☆☆ (2 - Ruim)</option>
            <option value="1">★☆☆☆☆ (1 - Péssimo)</option>
          </select>
          <input type="text" id="sellerRateComment" placeholder="Ex: Gado sadio, combinado cumprido..." style="padding:8px; font-size:0.82rem;" />
        </div>
        <button type="button" class="btn btn-outline btn-block btn-sm" id="btnSendSellerRating">Enviar Avaliação</button>
      </div>
    </div>
  `;

  document.querySelectorAll(".gallery-thumb-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.getElementById("detailMainPhoto").src = btn.dataset.thumbSrc;
      document.querySelectorAll(".gallery-thumb-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });

  document.getElementById("btnSendSellerRating").addEventListener("click", async () => {
    if (!currentUser) {
      document.getElementById("adDetailModal").classList.remove("open");
      openAuthModal("login");
      return;
    }
    const stars = parseInt(document.getElementById("sellerRateStars").value, 10) || 5;
    const comment = document.getElementById("sellerRateComment").value.trim();
    if (!comment) {
      showToast("Escreva um breve comentário sobre o negócio.");
      return;
    }
    await addDoc(collection(db, "topatudo_avaliacoes"), {
      sellerUid: ad.ownerUid,
      buyerUid: currentUser.uid,
      buyerName: userProfile?.name || "Produtor",
      stars,
      comment,
      createdAt: Date.now()
    });
    showToast("Avaliação registrada!");
    openAdDetail(adId);
  });

  document.getElementById("adDetailModal").classList.add("open");
}

document.getElementById("btnCloseDetailModal").addEventListener("click", () => document.getElementById("adDetailModal").classList.remove("open"));

document.querySelectorAll(".cat-chip").forEach(btn => {
  btn.addEventListener("click", () => {
    document.getElementById("filterCategory").value = btn.dataset.qcat;
    renderFeed();
  });
});

document.getElementById("btnToggleLayout").addEventListener("click", (e) => {
  isCompactLayout = !isCompactLayout;
  e.target.textContent = isCompactLayout ? "Grade de Cards" : "Lista Compacta";
  renderFeed();
});

document.getElementById("filterSearch").addEventListener("input", renderFeed);
document.getElementById("filterCategory").addEventListener("change", renderFeed);
document.getElementById("filterDistrict").addEventListener("change", () => {
  updatePropertySubfilterOptions();
  renderFeed();
});
document.getElementById("filterProperty").addEventListener("change", renderFeed);

document.getElementById("btnClearFilters").addEventListener("click", () => {
  document.getElementById("filterSearch").value = "";
  document.getElementById("filterCategory").value = "";
  document.getElementById("filterDistrict").value = "";
  updatePropertySubfilterOptions();
  renderFeed();
});

document.getElementById("btnWantVip").addEventListener("click", () => {
  const zap = cleanDigits(portalConfig.whatsapp) || DEFAULT_PORTAL_CONFIG.whatsapp;
  const msg = `Olá! Quero colocar meu anúncio em Destaque VIP (${portalConfig.vipPriceText}) no ${portalConfig.portalName}.`;
  window.open(`https://wa.me/${zap}?text=${encodeURIComponent(msg)}`, "_blank");
});

// ================= MEUS ANÚNCIOS =================
function renderMyAds() {
  const listEl = document.getElementById("myAdsList");
  if (!currentUser || !listEl) return;

  const mine = allAds.filter(a => a.ownerUid === currentUser.uid);
  if (mine.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Você ainda não publicou nenhum anúncio.</div>';
    return;
  }

  listEl.innerHTML = mine.map(ad => {
    const isSold = ad.status === "sold";
    return `
      <div class="data-row">
        <div style="flex:1; min-width:200px;">
          <strong style="font-size:0.92rem;">${ad.title}</strong>
          <div style="font-size:0.78rem; color:var(--text-secondary);">
            ${ad.priceDisplay} • ${ad.propertyName} (${ad.district}) •
            <strong style="color:${isSold ? "var(--danger)" : "var(--forest-800)"};">${isSold ? "VENDIDO" : "NO AR"}</strong>
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${!isSold
            ? `<button type="button" class="btn btn-outline btn-sm" data-sold-ad="${ad.id}">Marcar Vendido</button>`
            : `<button type="button" class="btn btn-outline btn-sm" data-reopen-ad="${ad.id}">Reativar</button>`}
          <button type="button" class="btn btn-danger-soft btn-sm" data-del-ad="${ad.id}">Excluir</button>
        </div>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll("[data-sold-ad]").forEach(b => {
    b.addEventListener("click", async () => {
      await updateDoc(doc(db, "topatudo_anuncios", b.dataset.soldAd), { status: "sold" });
      showToast("Anúncio marcado como vendido!");
    });
  });

  listEl.querySelectorAll("[data-reopen-ad]").forEach(b => {
    b.addEventListener("click", async () => {
      await updateDoc(doc(db, "topatudo_anuncios", b.dataset.reopenAd), {
        status: "active",
        expiresAt: Date.now() + THIRTY_DAYS_MS
      });
      showToast("Anúncio reativado por mais 30 dias!");
    });
  });

  listEl.querySelectorAll("[data-del-ad]").forEach(b => {
    b.addEventListener("click", async () => {
      if (confirm("Excluir este anúncio permanentemente?")) {
        await deleteDoc(doc(db, "topatudo_anuncios", b.dataset.delAd));
        showToast("Anúncio excluído.");
      }
    });
  });
}

// ================= ADMIN: SELO VERIFICADO & VIP =================
function renderAdminUsers(users) {
  const listEl = document.getElementById("adminUsersList");
  if (!isAdmin || !listEl) return;

  if (users.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Nenhum produtor cadastrado ainda.</div>';
    return;
  }

  listEl.innerHTML = users.map(u => `
    <div class="data-row">
      <div>
        <strong style="font-size:0.9rem;">${u.name || "Produtor"} ${u.verified ? `<span class="verified-seal">✓ Verificado</span>` : ""}</strong>
        <div style="font-size:0.78rem; color:var(--text-secondary);">
          ${u.email} • WhatsApp: ${u.whatsapp || "-"} • ${(u.properties || []).length} propriedade(s)
        </div>
      </div>
      <button type="button" class="btn btn-outline btn-sm" style="background:${u.verified ? "var(--forest-100)" : "#ffffff"};" data-toggle-ver="${u.id}" data-is-ver="${Boolean(u.verified)}">
        ${u.verified ? "Remover Selo" : "✓ Dar Selo Verificado"}
      </button>
    </div>
  `).join("");

  listEl.querySelectorAll("[data-toggle-ver]").forEach(b => {
    b.addEventListener("click", async () => {
      const cur = b.dataset.isVer === "true";
      await updateDoc(doc(db, "topatudo_usuarios", b.dataset.toggleVer), { verified: !cur });
      showToast(!cur ? "Selo de Verificado ativado!" : "Selo removido.");
    });
  });
}

function renderAdminAds() {
  const listEl = document.getElementById("adminAdsList");
  if (!isAdmin || !listEl) return;

  if (allAds.length === 0) {
    listEl.innerHTML = '<div class="empty-state">Nenhum anúncio publicado ainda.</div>';
    return;
  }

  listEl.innerHTML = allAds.map(ad => `
    <div class="data-row">
      <div style="flex:1; min-width:210px;">
        <strong style="font-size:0.9rem;">${ad.title} ${ad.vip ? "★" : ""}</strong>
        <div style="font-size:0.78rem; color:var(--text-secondary);">
          ${ad.ownerName} • ${ad.propertyName} (${ad.district}) • ${ad.priceDisplay}
        </div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn btn-outline btn-sm" style="background:${ad.vip ? "var(--amber-100)" : "#ffffff"};" data-toggle-vip="${ad.id}" data-is-vip="${Boolean(ad.vip)}">
          ${ad.vip ? "Remover VIP" : "★ Destacar VIP"}
        </button>
        <button type="button" class="btn btn-danger-soft btn-sm" data-adm-del="${ad.id}">Remover</button>
      </div>
    </div>
  `).join("");

  listEl.querySelectorAll("[data-toggle-vip]").forEach(b => {
    b.addEventListener("click", async () => {
      const currentlyVip = b.dataset.isVip === "true";
      await updateDoc(doc(db, "topatudo_anuncios", b.dataset.toggleVip), { vip: !currentlyVip });
      showToast(!currentlyVip ? "Anúncio promovido a Destaque VIP!" : "Destaque VIP removido.");
    });
  });

  listEl.querySelectorAll("[data-adm-del]").forEach(b => {
    b.addEventListener("click", async () => {
      if (confirm("Remover este anúncio da vitrine?")) {
        await deleteDoc(doc(db, "topatudo_anuncios", b.dataset.admDel));
        showToast("Anúncio removido pelo administrador.");
      }
    });
  });
}
