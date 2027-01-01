(() => {
  "use strict";

  const state = {
    plants: [],
    plantsById: {},
    mountains: [],
    mountainsById: {},
    geo: null,
    selectedMountainId: null,
    lastGalleryRoute: "#/gallery",
    mapMode: "japan", // "japan" | "nagano"
  };

  // Dedicated leader-line label anchor coordinates (in 1000x760 SVG space)
  // Guarantees ZERO overlapping labels in both Japan Full and Nagano Zoom views.
  const JAPAN_LABEL_SLOTS = {
    rishiri:    { x: 468, y: 80,  anchor: "end" },
    meakan:     { x: 775, y: 185, anchor: "start" },
    hakkoda:    { x: 488, y: 245, anchor: "end" },
    hayachine:  { x: 750, y: 295, anchor: "start" },
    chokai:     { x: 448, y: 318, anchor: "end" },
    kurikoma:   { x: 742, y: 356, anchor: "start" },
    oze:        { x: 730, y: 422, anchor: "start" },
    nikko:      { x: 738, y: 472, anchor: "start" },
    togakushi:  { x: 716, y: 522, anchor: "start" },
    yatsugatake:{ x: 702, y: 572, anchor: "start" },
    kisokoma:   { x: 678, y: 622, anchor: "start" },
    tateyama:   { x: 355, y: 448, anchor: "end" },
    shirouma:   { x: 342, y: 498, anchor: "end" },
    ontake:     { x: 332, y: 552, anchor: "end" },
    kuju:       { x: 256, y: 668, anchor: "start" },
  };

  const NAGANO_LABEL_SLOTS = {
    tateyama:    { x: 270, y: 175, anchor: "end" },
    shirouma:    { x: 272, y: 265, anchor: "end" },
    ontake:      { x: 258, y: 485, anchor: "end" },
    kisokoma:    { x: 280, y: 575, anchor: "end" },
    oze:         { x: 738, y: 185, anchor: "start" },
    nikko:       { x: 760, y: 268, anchor: "start" },
    togakushi:   { x: 710, y: 358, anchor: "start" },
    yatsugatake: { x: 720, y: 500, anchor: "start" },
  };

  const SVG_NS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };

  function getProjection(mode) {
    const W = 1000, H = 760;
    if (mode === "nagano") {
      // Focus tightly on Nagano + neighboring prefectures (lat 35.1..37.4, lon 136.8..139.9)
      const lonMin = 136.6, lonMax = 140.1;
      const latMin = 35.0, latMax = 37.55;
      const cosLat = Math.cos((36.3 * Math.PI) / 180);
      const spanX = (lonMax - lonMin) * cosLat;
      const spanY = latMax - latMin;
      const scale = Math.min((W - 220) / spanX, (H - 80) / spanY);
      const offsetX = (W - spanX * scale) / 2;
      const offsetY = (H - spanY * scale) / 2;
      return ([lon, lat]) => [
        offsetX + (lon - lonMin) * cosLat * scale,
        offsetY + (latMax - lat) * scale,
      ];
    }
    // Full Japan view (Hokkaido to Kyushu: lat 30.8..45.8, lon 128.5..146.2)
    const lonMin = 128.5, lonMax = 146.2;
    const latMin = 30.8, latMax = 45.8;
    const cosLat = Math.cos((37.5 * Math.PI) / 180);
    const spanX = (lonMax - lonMin) * cosLat;
    const spanY = latMax - latMin;
    const scale = Math.min((W - 120) / spanX, (H - 40) / spanY);
    const offsetX = (W - spanX * scale) / 2;
    const offsetY = (H - spanY * scale) / 2;
    return ([lon, lat]) => [
      offsetX + (lon - lonMin) * cosLat * scale,
      offsetY + (latMax - lat) * scale,
    ];
  }

  function geomToPath(geom, project) {
    const ringToD = (ring) =>
      ring.map((pt, i) => {
        const [x, y] = project(pt);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join("") + "Z";

    if (geom.type === "Polygon") return geom.coordinates.map(ringToD).join(" ");
    if (geom.type === "MultiPolygon") {
      return geom.coordinates.map((poly) => poly.map(ringToD).join(" ")).join(" ");
    }
    return "";
  }

  function renderMap(mode) {
    state.mapMode = mode;
    const svg = document.getElementById("japan-map");
    svg.innerHTML = "";
    const project = getProjection(mode);

    // Subtle ocean background
    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: 1000, height: 760, fill: "#E7F0F3" }));

    // Draw prefectures (non-Nagano first, Nagano on top so its border pops)
    const landLayer = svgEl("g");
    const naganoFeatures = [];
    for (const feat of state.geo.features) {
      if (feat.properties.is_nagano) {
        naganoFeatures.push(feat);
        continue;
      }
      const d = geomToPath(feat.geometry, project);
      if (d) landLayer.appendChild(svgEl("path", { d, class: "pref-path" }));
    }
    for (const feat of naganoFeatures) {
      const d = geomToPath(feat.geometry, project);
      if (d) landLayer.appendChild(svgEl("path", { d, class: "pref-path nagano" }));
    }
    svg.appendChild(landLayer);

    // Draw view title badge ON TOP of land layer so Noto peninsula never occludes it
    const titleBg = svgEl("rect", {
      x: 16, y: 12, width: mode === "nagano" ? 360 : 340, height: 56, rx: 10,
      fill: "rgba(255, 253, 248, 0.9)", stroke: "#D9D2C5", "stroke-width": 1,
    });
    svg.appendChild(titleBg);
    const titleLabel = svgEl("text", {
      x: 28, y: 36, "font-size": 19, "font-weight": 700, fill: "#214332",
      "font-family": "Noto Sans TC, Microsoft JhengHei, sans-serif",
    });
    titleLabel.textContent = mode === "nagano" ? "長野縣（信州）與周邊高山分布" : "日本列島 Alpine 植物分布引線圖";
    svg.appendChild(titleLabel);

    const subLabel = svgEl("text", {
      x: 28, y: 56, "font-size": 12.5, fill: "#526158",
      "font-family": "Noto Sans TC, Microsoft JhengHei, sans-serif",
    });
    subLabel.textContent = mode === "nagano" ? "藍框高亮：長野縣 5 座核心名山＋鄰近 3 座指標山岳" : "藍色高亮為長野縣；點擊任意山岳查看植物清單";
    svg.appendChild(subLabel);

    // Mountains & leader lines
    const slots = mode === "nagano" ? NAGANO_LABEL_SLOTS : JAPAN_LABEL_SLOTS;
    const lineLayer = svgEl("g");
    const dotLayer = svgEl("g");
    const labelLayer = svgEl("g");

    for (const mtn of state.mountains) {
      const slot = slots[mtn.id];
      if (!slot) continue;
      const [px, py] = project([mtn.lon, mtn.lat]);
      const isNagano = mtn.highlight;
      const isSelected = state.selectedMountainId === mtn.id;

      // Subtle elbow leader line
      const midX = slot.anchor === "start" ? slot.x - 16 : slot.x + 16;
      lineLayer.appendChild(svgEl("path", {
        d: `M${px.toFixed(1)},${py.toFixed(1)} L${midX.toFixed(1)},${slot.y.toFixed(1)} L${slot.x.toFixed(1)},${slot.y.toFixed(1)}`,
        class: `leader-line${isNagano ? " nagano" : ""}`,
      }));

      // Dot
      const dotG = svgEl("g", { class: "mtn-dot", "data-mtn": mtn.id });
      dotG.appendChild(svgEl("circle", {
        cx: px.toFixed(1),
        cy: py.toFixed(1),
        r: isNagano ? 8 : 6,
        class: `mtn-dot-circle${isNagano ? " nagano" : ""}`,
      }));
      dotG.addEventListener("click", () => openMountainDrawer(mtn.id));
      dotLayer.appendChild(dotG);

      // Pill label
      const countText = `${mtn.plant_ids.length}種`;
      const estWidth = Math.max(92, mtn.name.length * 14.5 + countText.length * 8 + 26);
      const pillH = 29;
      const pillX = slot.anchor === "start" ? slot.x : slot.x - estWidth;
      const pillY = slot.y - pillH / 2;

      const labelG = svgEl("g", {
        class: `mtn-label-group${isNagano ? " nagano" : ""}${isSelected ? " selected" : ""}`,
        "data-mtn": mtn.id,
        role: "button",
        tabindex: "0",
        "aria-label": `${mtn.name}，共 ${mtn.plant_ids.length} 種植物`,
      });
      labelG.appendChild(svgEl("rect", {
        x: pillX, y: pillY, width: estWidth, height: pillH,
        class: `mtn-label-bg${isNagano ? " nagano" : ""}`,
      }));
      const textEl = svgEl("text", {
        x: pillX + 10, y: slot.y + 4.5, class: "mtn-label-text",
      });
      textEl.textContent = mtn.name;
      const cntEl = svgEl("text", {
        x: pillX + estWidth - 10, y: slot.y + 4, "text-anchor": "end", class: "mtn-label-count",
      });
      cntEl.textContent = countText;
      labelG.appendChild(textEl);
      labelG.appendChild(cntEl);
      labelG.addEventListener("click", () => openMountainDrawer(mtn.id));
      labelG.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openMountainDrawer(mtn.id); }
      });
      labelLayer.appendChild(labelG);
    }

    svg.appendChild(lineLayer);
    svg.appendChild(dotLayer);
    svg.appendChild(labelLayer);
  }

  function openMountainDrawer(mtnId) {
    const mtn = state.mountainsById[mtnId];
    if (!mtn) return;
    state.selectedMountainId = mtnId;

    document.querySelectorAll(".mtn-label-group").forEach((el) => {
      el.classList.toggle("selected", el.getAttribute("data-mtn") === mtnId);
    });

    const stage = document.querySelector(".map-stage");
    const drawer = document.getElementById("mountain-drawer");
    stage.classList.add("drawer-open");
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");

    const badge = document.getElementById("drawer-badge");
    badge.textContent = mtn.highlight ? "★ 長野核心名山" : "日本代表山岳";
    badge.className = `pill-badge ${mtn.highlight ? "badge-nagano" : "badge-neutral"}`;

    document.getElementById("drawer-title").textContent = `${mtn.name}（${mtn.jp_name}）`;
    document.getElementById("drawer-meta").textContent = `${mtn.prefecture} ・ 海拔 ${mtn.elevation_m.toLocaleString()}m ・ 收錄 ${mtn.plant_ids.length} 種`;
    document.getElementById("drawer-summary").textContent = mtn.book_summary;

    const listEl = document.getElementById("drawer-list");
    listEl.innerHTML = "";
    for (const pid of mtn.plant_ids) {
      const p = state.plantsById[pid];
      if (!p) continue;
      const a = document.createElement("a");
      a.className = "drawer-item";
      a.href = `#/plant/${p.id}`;
      a.innerHTML = `
        <img class="drawer-thumb" src="${p.image_path}" alt="${escapeHtml(p.book_name)}" loading="lazy" />
        <div>
          <p class="drawer-item-title">${p.id}. ${escapeHtml(p.book_name)}</p>
          <p class="drawer-item-sub">${escapeHtml(p.jp_name)} ・ ${escapeHtml(p.bloom_label)}</p>
          <div class="badge-row">
            <span class="badge ${edibilityClass(p.edibility_level)}">🍽️ ${escapeHtml(p.edibility_level)}</span>
            <span class="badge ${conservationClass(p.conservation_level)}">🛡️ ${escapeHtml(p.conservation_level)}</span>
          </div>
        </div>
      `;
      listEl.appendChild(a);
    }
  }

  function closeDrawer() {
    state.selectedMountainId = null;
    document.querySelector(".map-stage").classList.remove("drawer-open");
    const drawer = document.getElementById("mountain-drawer");
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    document.querySelectorAll(".mtn-label-group.selected").forEach((el) => el.classList.remove("selected"));
  }

  function edibilityClass(level) {
    if (level.includes("可食")) return "badge-safe";
    if (level.includes("有毒")) return "badge-danger";
    if (level.includes("微毒") || level.includes("不明")) return "badge-warn";
    return "badge-neutral";
  }

  function conservationClass(level) {
    if (level.includes("EN")) return "badge-danger";
    if (level.includes("VU")) return "badge-warn";
    if (level.includes("禁採")) return "badge-info";
    return "badge-neutral";
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderGallery() {
    const q = document.getElementById("search-input").value.trim().toLowerCase();
    const onlyNagano = document.getElementById("only-nagano").checked;
    const month = document.getElementById("filter-month").value;
    const edib = document.getElementById("filter-edibility").value;
    const cons = document.getElementById("filter-conservation").value;

    const filtered = state.plants.filter((p) => {
      if (onlyNagano && !p.in_nagano) return false;
      if (month && !p.bloom_months.includes(Number(month))) return false;
      if (edib && p.edibility_level !== edib) return false;
      if (cons && !p.conservation_level.includes(cons)) return false;
      if (q) {
        const hay = `${p.book_name} ${p.jp_name} ${p.scientific_name} ${p.family_zh} ${p.family_jp} ${p.book_locations}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById("gallery-count").textContent = `顯示 ${filtered.length} / ${state.plants.length} 種高山植物`;
    const grid = document.getElementById("gallery-grid");
    grid.innerHTML = "";
    for (const p of filtered) {
      const card = document.createElement("article");
      card.className = "plant-card";
      card.innerHTML = `
        <div class="card-media">
          <img src="${p.image_path}" alt="${escapeHtml(p.book_name)}（${escapeHtml(p.jp_name)}）" loading="lazy" />
          ${p.in_nagano ? '<span class="nagano-flag">長野有分布</span>' : ""}
        </div>
        <div class="card-body">
          <h3 class="card-title">${p.id}. ${escapeHtml(p.book_name)}</h3>
          <p class="card-jp">${escapeHtml(p.jp_name)} ・ ${escapeHtml(p.bloom_label)}</p>
          <div class="badge-row">
            <span class="badge ${edibilityClass(p.edibility_level)}">🍽️ ${escapeHtml(p.edibility_level)}</span>
            <span class="badge badge-neutral">🌿 ${escapeHtml(p.usage_level)}</span>
            <span class="badge ${conservationClass(p.conservation_level)}">🛡️ ${escapeHtml(p.conservation_level)}</span>
          </div>
          <a class="card-link-btn" href="#/plant/${p.id}">查看生態與特色 ↗</a>
        </div>
      `;
      grid.appendChild(card);
    }
  }

  function renderDetail(plantId) {
    const p = state.plantsById[plantId];
    const container = document.getElementById("detail-content");
    if (!p) {
      container.innerHTML = '<div style="padding:24px;">找不到該植物資料，請返回圖鑑牆。</div>';
      return;
    }

    const credit = p.image_credit || {};
    const creditHtml = credit.source_url
      ? `攝影：${escapeHtml(credit.author || "Wikimedia / iNaturalist")} ｜ 授權：${escapeHtml(credit.license || "CC")} ｜ <a href="${escapeHtml(credit.source_url)}" target="_blank" rel="noopener">圖源連結 ↗</a>`
      : "開放授權植物照片";

    const mtnChips = (p.mountain_ids || []).map((mid) => {
      const m = state.mountainsById[mid];
      if (!m) return "";
      return `<button type="button" class="mtn-chip${m.highlight ? " nagano" : ""}" data-jump-mtn="${m.id}">📍 ${escapeHtml(m.name)}（${m.elevation_m.toLocaleString()}m）</button>`;
    }).join("");

    container.innerHTML = `
      <div class="detail-hero">
        <div class="detail-photo-wrap">
          <img class="detail-photo" src="${p.image_path}" alt="${escapeHtml(p.book_name)}" />
          <p class="detail-credit">${creditHtml}</p>
        </div>
        <div class="detail-meta-col">
          <div>
            ${p.in_nagano ? '<span class="pill-badge badge-nagano">★ 長野縣有分布</span>' : '<span class="pill-badge badge-neutral">非長野代表種</span>'}
          </div>
          <h2 class="detail-title">${p.id}. ${escapeHtml(p.book_name)}</h2>
          <p class="detail-jp">${escapeHtml(p.jp_name)} ｜ ${escapeHtml(p.family_zh)}（${escapeHtml(p.family_jp)}）</p>
          <p class="detail-sci">${escapeHtml(p.scientific_name)}</p>
          <div class="detail-facts">
            <div class="fact-box">
              <div class="fact-label">花期</div>
              <div class="fact-value">${escapeHtml(p.bloom_label)}</div>
            </div>
            <div class="fact-box">
              <div class="fact-label">棲地／海拔帶</div>
              <div class="fact-value">${escapeHtml(p.elevation_zone)}</div>
            </div>
            <div class="fact-box" style="grid-column: span 2;">
              <div class="fact-label">《牧野富太郎と、山》點名地點</div>
              <div class="fact-value">${escapeHtml(p.book_locations)}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="detail-sections">
        <div class="safety-grid">
          <div class="safety-card">
            <h3>🍽️ 可食性／毒性</h3>
            <span class="badge ${edibilityClass(p.edibility_level)}">${escapeHtml(p.edibility_level)}</span>
            <p>${escapeHtml(p.edibility_detail)}</p>
          </div>
          <div class="safety-card">
            <h3>🌿 藥用／園藝用途</h3>
            <span class="badge badge-neutral">${escapeHtml(p.usage_level)}</span>
            <p>${escapeHtml(p.usage_detail)}</p>
          </div>
          <div class="safety-card">
            <h3>🛡️ 日本保育／禁採狀態</h3>
            <span class="badge ${conservationClass(p.conservation_level)}">${escapeHtml(p.conservation_level)}</span>
            <p>${escapeHtml(p.conservation_detail)}</p>
          </div>
        </div>

        <div class="info-block">
          <h3>書本原載摘要</h3>
          <p>${escapeHtml(p.book_summary)}</p>
        </div>

        <div class="info-block">
          <h3>生態分布補充</h3>
          <p>${escapeHtml(p.ecology_notes)}</p>
        </div>

        <div class="info-block">
          <h3>辨識特色與近緣種區別</h3>
          <p>${escapeHtml(p.identification_tips)}</p>
        </div>

        <div class="info-block">
          <h3>分布山岳（點選跳回互動地圖）</h3>
          <div class="mtn-chips">${mtnChips}</div>
        </div>

        <div class="info-block">
          <h3>外部參考資料</h3>
          <p><a href="${escapeHtml(p.wiki_url)}" target="_blank" rel="noopener">Wikipedia（日文）條目：${escapeHtml(p.jp_name)} ↗</a></p>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-jump-mtn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mid = btn.getAttribute("data-jump-mtn");
        const m = state.mountainsById[mid];
        if (!m) return;
        const targetRoute = m.highlight ? "#/nagano" : "#/";
        location.hash = targetRoute;
        setTimeout(() => openMountainDrawer(mid), 60);
      });
    });
  }

  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("show"), 2400);
  }

  function setActiveNav(route) {
    document.querySelectorAll(".mode-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-route") === route);
    });
  }

  function routeHandler() {
    const hash = location.hash || "#/";
    const mapView = document.getElementById("map-view");
    const galleryView = document.getElementById("gallery-view");
    const detailView = document.getElementById("detail-view");

    closeDrawer();
    mapView.classList.remove("active");
    galleryView.classList.remove("active");
    detailView.classList.remove("active");

    if (hash.startsWith("#/plant/")) {
      const pid = hash.replace("#/plant/", "").trim().padStart(2, "0");
      setActiveNav("");
      detailView.classList.add("active");
      renderDetail(pid);
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }

    if (hash === "#/gallery") {
      state.lastGalleryRoute = "#/gallery";
      setActiveNav("#/gallery");
      galleryView.classList.add("active");
      renderGallery();
      return;
    }

    if (hash === "#/nagano") {
      state.lastGalleryRoute = "#/nagano";
      setActiveNav("#/nagano");
      mapView.classList.add("active");
      renderMap("nagano");
      return;
    }

    state.lastGalleryRoute = "#/";
    setActiveNav("#/");
    mapView.classList.add("active");
    renderMap("japan");
  }

  async function init() {
    const [plants, mountains, geo] = await Promise.all([
      fetch("data/plants.json").then((r) => r.json()),
      fetch("data/mountains.json").then((r) => r.json()),
      fetch("data/japan_geo.json").then((r) => r.json()),
    ]);

    state.plants = plants;
    state.mountains = mountains;
    state.geo = geo;
    plants.forEach((p) => { state.plantsById[p.id] = p; });
    mountains.forEach((m) => { state.mountainsById[m.id] = m; });

    // Nav buttons
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-route");
        if (target === "#/" || target === "#/nagano") closeDrawer();
        location.hash = target;
      });
    });

    document.getElementById("drawer-close").addEventListener("click", closeDrawer);
    document.getElementById("detail-back").addEventListener("click", () => {
      location.hash = state.lastGalleryRoute || "#/gallery";
    });
    document.getElementById("detail-share").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        showToast("已複製連結，可直接貼到 LINE 分享給家人");
      } catch {
        showToast("請複製瀏覽器網址列分享");
      }
    });

    ["search-input", "only-nagano", "filter-month", "filter-edibility", "filter-conservation"].forEach((id) => {
      document.getElementById(id).addEventListener("input", renderGallery);
      document.getElementById(id).addEventListener("change", renderGallery);
    });
    document.getElementById("filter-reset").addEventListener("click", () => {
      document.getElementById("search-input").value = "";
      document.getElementById("only-nagano").checked = false;
      document.getElementById("filter-month").value = "";
      document.getElementById("filter-edibility").value = "";
      document.getElementById("filter-conservation").value = "";
      renderGallery();
    });

    window.addEventListener("hashchange", routeHandler);
    routeHandler();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
