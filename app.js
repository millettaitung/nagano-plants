(() => {
  "use strict";

  const state = {
    plants: [],
    plantsById: {},
    mountains: [],
    mountainsById: {},
    geo: null,
    navStack: [],
    currentViewState: null,
    adultSectionUserToggled: null,
  };

  const TERRAIN_LABELS = {
    meadow: "平地草原",
    forest: "森林樹下",
    shrub: "灌木叢",
    wetland: "高山濕地",
    rocky_slope: "岩石坡",
    cliff: "懸崖岩壁",
    peak: "高山山頂",
    coast: "海邊海岸",
  };

  const TERRAIN_GEOMORPH = {
    meadow: "開闊緩坡・陽光草地",
    forest: "遮蔭潮濕・高大針葉林",
    shrub: "森林線以上・低矮偃松",
    wetland: "平坦水盆・鏡面池塘木道",
    rocky_slope: "陡峭碎石坡・岩縫生機",
    cliff: "垂直岩壁・懸崖雲霧",
    peak: "雲海稜線・風衝裸岩",
    coast: "海風岩岸・濱海草叢",
  };

  const ALPINE_BANDS = [
    { key: "forest", label: "森林" },
    { key: "shrub", label: "灌木" },
    { key: "wetland", label: "濕地" },
    { key: "rocky_slope", label: "岩石坡" },
    { key: "peak", label: "山頂" },
  ];

  const CONTINUOUS_ALPINE = new Set(["forest", "shrub", "wetland", "rocky_slope", "peak"]);

  const HEIGHT_EMOJI = {
    finger: "☝️ 手指",
    bottle: "🧴 水壺",
    knee: "🦵 膝蓋",
    kid: "🧒 兒童",
  };

  // Stage 1: 5 anti-crowding regional leader capsules (Japan full view)
  const JAPAN_REGIONS = [
    {
      id: "hokkaido",
      name: "北海道・2 座",
      sub: "利尻山・雌阿寒岳",
      anchor: [142.8, 43.8],
      slot: { x: 470, y: 120, anchor: "end" },
      highlight: false,
      mountainIds: ["rishiri", "meakan"],
    },
    {
      id: "tohoku",
      name: "東北・4 座",
      sub: "八甲田・早池峰・鳥海・栗駒",
      anchor: [140.8, 39.6],
      slot: { x: 730, y: 295, anchor: "start" },
      highlight: false,
      mountainIds: ["hakkoda", "hayachine", "chokai", "kurikoma"],
    },
    {
      id: "kanto_chubu",
      name: "關東中部・3 座",
      sub: "立山・尾瀨平・日光山域",
      anchor: [138.9, 36.85],
      slot: { x: 350, y: 425, anchor: "end" },
      highlight: false,
      mountainIds: ["tateyama", "oze", "nikko"],
    },
    {
      id: "nagano",
      name: "長野縣・5 座名山",
      sub: "點此放大探索信州名峰",
      anchor: [137.95, 36.25],
      slot: { x: 705, y: 495, anchor: "start" },
      highlight: true,
      mountainIds: ["togakushi", "shirouma", "yatsugatake", "kisokoma", "ontake"],
    },
    {
      id: "kyushu",
      name: "九州・1 座",
      sub: "九重／大分山區",
      anchor: [131.24, 33.08],
      slot: { x: 255, y: 655, anchor: "start" },
      highlight: false,
      mountainIds: ["kuju"],
    },
  ];

  // Stage 2: 5 Nagano core peaks (well-spaced, zero overlap)
  const NAGANO_SLOTS = {
    shirouma:    { x: 285, y: 220, anchor: "end" },
    ontake:      { x: 270, y: 485, anchor: "end" },
    togakushi:   { x: 710, y: 235, anchor: "start" },
    yatsugatake: { x: 720, y: 445, anchor: "start" },
    kisokoma:    { x: 700, y: 585, anchor: "start" },
  };

  const SVG_NS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getRegionById(regionId) {
    return JAPAN_REGIONS.find((r) => r.id === regionId) || null;
  }

  function getRegionIdForMountain(mtn) {
    if (!mtn) return null;
    for (const r of JAPAN_REGIONS) {
      if (r.mountainIds.includes(mtn.id)) return r.id;
    }
    return null;
  }

  // Scene Mapping (read-only over data/plants.json)
  function resolvePlantScenes(plant) {
    const terrains = (plant.kids_card && plant.kids_card.terrains) || [];
    if (terrains.length === 1) {
      const k = terrains[0];
      return {
        mode: "single",
        slides: [{ src: `assets/scenes/scene_${k}.webp`, label: TERRAIN_LABELS[k] || k }],
      };
    }
    if (terrains.length >= 2 && terrains.every((t) => CONTINUOUS_ALPINE.has(t))) {
      const chain = terrains.map((t) => TERRAIN_LABELS[t] || t).join(" → ");
      return {
        mode: "multi_alpine",
        slides: [{ src: "assets/scenes/scene_multi_alpine.webp", label: `複合高山・${chain}` }],
      };
    }
    if (terrains.length >= 2) {
      return {
        mode: "carousel",
        slides: terrains.map((t) => ({
          src: `assets/scenes/scene_${t}.webp`,
          label: TERRAIN_LABELS[t] || t,
        })),
      };
    }
    return {
      mode: "single",
      slides: [{ src: "assets/scenes/scene_multi_alpine.webp", label: "高山環境" }],
    };
  }

  // Projection
  function getProjection(mode) {
    const W = 1000, H = 760;
    if (mode === "nagano") {
      const lonMin = 136.8, lonMax = 139.4, latMin = 35.15, latMax = 37.2;
      const cosLat = Math.cos((36.2 * Math.PI) / 180);
      const spanX = (lonMax - lonMin) * cosLat, spanY = latMax - latMin;
      const scale = Math.min((W - 210) / spanX, (H - 90) / spanY);
      const offsetX = (W - spanX * scale) / 2, offsetY = (H - spanY * scale) / 2;
      return ([lon, lat]) => [
        offsetX + (lon - lonMin) * cosLat * scale,
        offsetY + (latMax - lat) * scale,
      ];
    }
    const lonMin = 128.5, lonMax = 146.2, latMin = 30.8, latMax = 45.8;
    const cosLat = Math.cos((37.5 * Math.PI) / 180);
    const spanX = (lonMax - lonMin) * cosLat, spanY = latMax - latMin;
    const scale = Math.min((W - 120) / spanX, (H - 40) / spanY);
    const offsetX = (W - spanX * scale) / 2, offsetY = (H - spanY * scale) / 2;
    return ([lon, lat]) => [
      offsetX + (lon - lonMin) * cosLat * scale,
      offsetY + (latMax - lat) * scale,
    ];
  }

  function geomToPath(geom, project) {
    const ringToD = (ring) =>
      ring
        .map((pt, i) => {
          const [x, y] = project(pt);
          return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join("") + "Z";
    if (geom.type === "Polygon") return geom.coordinates.map(ringToD).join(" ");
    if (geom.type === "MultiPolygon") {
      return geom.coordinates.map((poly) => poly.map(ringToD).join(" ")).join(" ");
    }
    return "";
  }

  function measurePillWidth(text, countText) {
    let w = 28;
    for (const ch of text) {
      w += ch.charCodeAt(0) > 127 ? 18.5 : 10.5;
    }
    if (countText) {
      w += 18;
      for (const ch of countText) {
        w += ch.charCodeAt(0) > 127 ? 15 : 8.5;
      }
    }
    return Math.max(122, Math.ceil(w));
  }

  function renderMap(viewState) {
    const mode = viewState.mapMode || "japan";
    const svg = document.getElementById("japan-map");
    svg.innerHTML = "";
    const project = getProjection(mode);

    const backChip = document.getElementById("map-back-japan");
    const hint = document.getElementById("map-hint");
    backChip.hidden = mode !== "nagano";
    hint.textContent =
      mode === "nagano"
        ? "點擊任一座信州名山，打開山岳植物抽屜"
        : "點「長野縣・5 座名山」放大看信州名峰，或點其他區域";

    svg.setAttribute("viewBox", mode === "japan" && window.innerWidth < 640 ? "135 20 825 690" : "0 0 1000 760");
    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: 1000, height: 760, fill: "#E8F1F4" }));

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
      if (d) {
        const naganoPath = svgEl("path", { d, class: "pref-path nagano" });
        if (mode === "japan") {
          naganoPath.addEventListener("click", () => {
            navigatePush({ view: "map", mapMode: "nagano", drawerMode: null, regionId: null, mountainId: null }, "#/nagano");
          });
        }
        landLayer.appendChild(naganoPath);
      }
    }
    svg.appendChild(landLayer);

    // Subtle header badge inside SVG (hidden on compact mobile viewBox to maximize map area)
    if (!(mode === "japan" && window.innerWidth < 640)) {
      const titleW = mode === "nagano" ? 375 : 350;
      svg.appendChild(
        svgEl("rect", {
          x: 18, y: 14, width: titleW, height: 54, rx: 14,
          fill: "rgba(250, 246, 238, 0.92)",
        })
      );
      const titleLabel = svgEl("text", {
        x: 32, y: 38, "font-size": 20, "font-weight": 700, fill: "#37573C",
      });
      titleLabel.textContent = mode === "nagano" ? "長野縣（信州）5 座名山" : "日本高山植物・區域分布";
      svg.appendChild(titleLabel);
      const subLabel = svgEl("text", { x: 32, y: 58, "font-size": 13, fill: "#5E6B62" });
      subLabel.textContent =
        mode === "nagano" ? "點選山岳圓點或膠囊標籤開啟清單" : "先選區域或點藍色長野縣放大探索";
      svg.appendChild(subLabel);
    }

    const lineLayer = svgEl("g");
    const dotLayer = svgEl("g");
    const labelLayer = svgEl("g");

    if (mode === "japan") {
      for (const region of JAPAN_REGIONS) {
        const [px, py] = project(region.anchor);
        const slot = region.slot;
        const isNagano = region.highlight;
        const isSelected = viewState.drawerMode === "region" && viewState.regionId === region.id;
        const midX = slot.anchor === "start" ? slot.x - 18 : slot.x + 18;

        lineLayer.appendChild(
          svgEl("path", {
            d: `M${px.toFixed(1)},${py.toFixed(1)} L${midX.toFixed(1)},${slot.y.toFixed(1)} L${slot.x.toFixed(1)},${slot.y.toFixed(1)}`,
            class: `leader-line${isNagano ? " nagano" : ""}`,
          })
        );

        const dotG = svgEl("g", { class: "mtn-dot", "data-region": region.id });
        if (isNagano) {
          dotG.appendChild(svgEl("circle", { cx: px.toFixed(1), cy: py.toFixed(1), r: 16, class: "mtn-dot-pulse" }));
        }
        dotG.appendChild(
          svgEl("circle", {
            cx: px.toFixed(1), cy: py.toFixed(1), r: isNagano ? 10 : 7.5,
            class: `mtn-dot-circle${isNagano ? " nagano" : ""}`,
          })
        );

        const pillW = measurePillWidth(region.name, isNagano ? "放大" : "");
        const pillH = isNagano ? 44 : 38;
        const pillX = slot.anchor === "start" ? slot.x : slot.x - pillW;
        const pillY = slot.y - pillH / 2;

        const labelG = svgEl("g", {
          class: `mtn-label-group${isNagano ? " nagano" : ""}${isSelected ? " selected" : ""}`,
          "data-region": region.id,
          role: "button",
          tabindex: "0",
          "aria-label": region.name,
        });
        labelG.appendChild(
          svgEl("rect", {
            x: pillX, y: pillY, width: pillW, height: pillH,
            class: `mtn-label-bg${isNagano ? " nagano" : ""}`,
          })
        );
        const textEl = svgEl("text", {
          x: pillX + 14, y: slot.y + 6, class: "mtn-label-text",
        });
        textEl.textContent = region.name;
        labelG.appendChild(textEl);

        if (isNagano) {
          const arrowEl = svgEl("text", {
            x: pillX + pillW - 14, y: slot.y + 6, "text-anchor": "end", class: "mtn-label-count",
          });
          arrowEl.textContent = "放大";
          labelG.appendChild(arrowEl);
        }

        const onRegionClick = () => {
          if (isNagano) {
            navigatePush({ view: "map", mapMode: "nagano", drawerMode: null, regionId: null, mountainId: null }, "#/nagano");
          } else {
            navigatePush(
              { view: "map", mapMode: "japan", drawerMode: "region", regionId: region.id, mountainId: null },
              `#/?r=${region.id}`
            );
          }
        };
        dotG.addEventListener("click", onRegionClick);
        labelG.addEventListener("click", onRegionClick);
        labelG.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onRegionClick();
          }
        });

        dotLayer.appendChild(dotG);
        labelLayer.appendChild(labelG);
      }
    } else {
      // Stage 2: 5 Nagano core peaks
      const naganoMtns = state.mountains.filter((m) => m.highlight && NAGANO_SLOTS[m.id]);
      for (const mtn of naganoMtns) {
        const slot = NAGANO_SLOTS[mtn.id];
        const [px, py] = project([mtn.lon, mtn.lat]);
        const isSelected = viewState.drawerMode === "mountain" && viewState.mountainId === mtn.id;
        const midX = slot.anchor === "start" ? slot.x - 18 : slot.x + 18;

        lineLayer.appendChild(
          svgEl("path", {
            d: `M${px.toFixed(1)},${py.toFixed(1)} L${midX.toFixed(1)},${slot.y.toFixed(1)} L${slot.x.toFixed(1)},${slot.y.toFixed(1)}`,
            class: "leader-line nagano",
          })
        );

        const dotG = svgEl("g", { class: "mtn-dot", "data-mtn": mtn.id });
        dotG.appendChild(
          svgEl("circle", {
            cx: px.toFixed(1), cy: py.toFixed(1), r: isSelected ? 12 : 9.5,
            class: "mtn-dot-circle nagano",
          })
        );

        const countText = `${mtn.plant_ids.length}種`;
        const shortName = mtn.name.replace("（赤岳）", "");
        const pillW = measurePillWidth(shortName, countText);
        const pillH = 40;
        const pillX = slot.anchor === "start" ? slot.x : slot.x - pillW;
        const pillY = slot.y - pillH / 2;

        const labelG = svgEl("g", {
          class: `mtn-label-group nagano${isSelected ? " selected" : ""}`,
          "data-mtn": mtn.id,
          role: "button",
          tabindex: "0",
          "aria-label": `${mtn.name}，共 ${mtn.plant_ids.length} 種植物`,
        });
        labelG.appendChild(
          svgEl("rect", {
            x: pillX, y: pillY, width: pillW, height: pillH,
            class: "mtn-label-bg nagano",
          })
        );
        const textEl = svgEl("text", { x: pillX + 14, y: slot.y + 6, class: "mtn-label-text" });
        textEl.textContent = shortName;
        const cntEl = svgEl("text", {
          x: pillX + pillW - 14, y: slot.y + 5, "text-anchor": "end", class: "mtn-label-count",
        });
        cntEl.textContent = countText;
        labelG.appendChild(textEl);
        labelG.appendChild(cntEl);

        const onMtnClick = () => {
          navigatePush(
            { view: "map", mapMode: "nagano", drawerMode: "mountain", regionId: "nagano", mountainId: mtn.id },
            `#/nagano?m=${mtn.id}`
          );
        };
        dotG.addEventListener("click", onMtnClick);
        labelG.addEventListener("click", onMtnClick);
        labelG.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onMtnClick();
          }
        });

        dotLayer.appendChild(dotG);
        labelLayer.appendChild(labelG);
      }
    }

    svg.appendChild(lineLayer);
    svg.appendChild(dotLayer);
    svg.appendChild(labelLayer);

    // Sync drawer state
    if (viewState.drawerMode === "region" && viewState.regionId) {
      openRegionDrawer(viewState.regionId);
    } else if (viewState.drawerMode === "mountain" && viewState.mountainId) {
      openMountainDrawer(viewState.mountainId, mode === "japan" ? getRegionIdForMountain(state.mountainsById[viewState.mountainId]) : null);
    } else {
      hideDrawerDom();
    }
  }

  function hideDrawerDom() {
    document.getElementById("map-stage").classList.remove("drawer-open");
    const drawer = document.getElementById("mountain-drawer");
    drawer.classList.remove("open");
    drawer.style.transform = "";
    drawer.setAttribute("aria-hidden", "true");
    document.querySelectorAll(".mtn-label-group.selected").forEach((el) => el.classList.remove("selected"));
  }

  function openRegionDrawer(regionId) {
    const region = getRegionById(regionId);
    if (!region) return;

    document.getElementById("map-stage").classList.add("drawer-open");
    const drawer = document.getElementById("mountain-drawer");
    drawer.classList.add("open");
    drawer.style.transform = "";
    drawer.setAttribute("aria-hidden", "false");

    const backRegionBtn = document.getElementById("drawer-back-region");
    backRegionBtn.hidden = true;

    const badge = document.getElementById("drawer-badge");
    badge.textContent = "區域山岳清單";
    badge.className = "pill-badge badge-neutral";

    document.getElementById("drawer-title").textContent = region.name;
    document.getElementById("drawer-meta").textContent = region.sub;
    document.getElementById("drawer-summary").textContent = "選擇一座山岳，查看棲息在這裡的高山小花：";

    const listEl = document.getElementById("drawer-list");
    listEl.innerHTML = "";
    for (const mid of region.mountainIds) {
      const m = state.mountainsById[mid];
      if (!m) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "drawer-region-card";
      btn.innerHTML = `
        <div>
          <strong>${escapeHtml(m.name)}（${escapeHtml(m.jp_name)}）</strong>
          <span>${escapeHtml(m.prefecture)} ・ 海拔 ${m.elevation_m.toLocaleString()}m ・ 收錄 ${m.plant_ids.length} 種</span>
        </div>
        <span class="drawer-region-arrow">›</span>
      `;
      btn.addEventListener("click", () => {
        navigatePush(
          { view: "map", mapMode: "japan", drawerMode: "mountain", regionId: region.id, mountainId: m.id },
          `#/?m=${m.id}`
        );
      });
      listEl.appendChild(btn);
    }
  }

  function openMountainDrawer(mtnId, parentRegionId) {
    const mtn = state.mountainsById[mtnId];
    if (!mtn) return;

    document.querySelectorAll(".mtn-label-group").forEach((el) => {
      el.classList.toggle(
        "selected",
        el.getAttribute("data-mtn") === mtnId || el.getAttribute("data-region") === parentRegionId
      );
    });

    document.getElementById("map-stage").classList.add("drawer-open");
    const drawer = document.getElementById("mountain-drawer");
    drawer.classList.add("open");
    drawer.style.transform = "";
    drawer.setAttribute("aria-hidden", "false");

    const backRegionBtn = document.getElementById("drawer-back-region");
    if (parentRegionId && state.currentViewState.mapMode === "japan") {
      const region = getRegionById(parentRegionId);
      backRegionBtn.hidden = !region;
      if (region) {
        backRegionBtn.textContent = `← 回到${region.name}`;
        backRegionBtn.onclick = () => {
          navigatePush(
            { view: "map", mapMode: "japan", drawerMode: "region", regionId: region.id, mountainId: null },
            `#/?r=${region.id}`
          );
        };
      }
    } else {
      backRegionBtn.hidden = true;
    }

    const badge = document.getElementById("drawer-badge");
    badge.textContent = mtn.highlight ? "★ 長野核心名山" : "日本代表山岳";
    badge.className = `pill-badge ${mtn.highlight ? "badge-nagano" : "badge-neutral"}`;

    document.getElementById("drawer-title").textContent = `${mtn.name}（${mtn.jp_name}）`;
    document.getElementById("drawer-meta").textContent = `${mtn.prefecture} ・ 海拔 ${mtn.elevation_m.toLocaleString()}m ・ 收錄 ${mtn.plant_ids.length} 種`;
    document.getElementById("drawer-summary").textContent = mtn.book_summary;

    const listEl = document.getElementById("drawer-list");
    listEl.innerHTML = "";
    mtn.plant_ids.forEach((pid) => {
      const p = state.plantsById[pid];
      if (!p) return;
      const item = document.createElement("button");
      item.type = "button";
      item.className = "drawer-item";
      item.innerHTML = `
        <img class="drawer-thumb" src="${p.image_path}" alt="${escapeHtml(p.book_name)}" loading="lazy" />
        <div>
          <p class="drawer-item-title">${p.id}. ${escapeHtml(p.book_name)}</p>
          <p class="drawer-item-sub">${escapeHtml(p.jp_name)} ・ ${escapeHtml(p.bloom_label)}</p>
          <div class="badge-row">
            <span class="badge ${edibilityClass(p.edibility_level)}">${escapeHtml(p.edibility_level)}</span>
            <span class="badge ${conservationClass(p.conservation_level)}">${escapeHtml(p.conservation_level)}</span>
          </div>
        </div>
      `;
      item.addEventListener("click", () => {
        const cleanMtnName = mtn.name.replace("（赤岳）", "");
        // Snapshot current map+drawer state in history entry before pushing detail
        replaceCurrentState({ ...state.currentViewState });
        navigatePush(
          {
            view: "detail",
            plantId: p.id,
            context: {
              type: "mountain",
              label: cleanMtnName,
              backLabel: `← 回到${cleanMtnName}`,
              plantIds: [...mtn.plant_ids],
              hasHistoryParent: true,
            },
          },
          `#/plant/${p.id}`
        );
      });
      listEl.appendChild(item);
    });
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

  function readGalleryFilters() {
    return {
      q: document.getElementById("search-input").value.trim(),
      onlyNagano: document.getElementById("only-nagano").checked,
      month: document.getElementById("filter-month").value,
      edib: document.getElementById("filter-edibility").value,
      cons: document.getElementById("filter-conservation").value,
    };
  }

  function applyGalleryFilters(filters) {
    const f = filters || {};
    document.getElementById("search-input").value = f.q || "";
    document.getElementById("only-nagano").checked = Boolean(f.onlyNagano);
    document.getElementById("filter-month").value = f.month || "";
    document.getElementById("filter-edibility").value = f.edib || "";
    document.getElementById("filter-conservation").value = f.cons || "";
  }

  function getFilteredPlants(filters) {
    const q = (filters.q || "").toLowerCase();
    return state.plants.filter((p) => {
      if (filters.onlyNagano && !p.in_nagano) return false;
      if (filters.month && !p.bloom_months.includes(Number(filters.month))) return false;
      if (filters.edib && p.edibility_level !== filters.edib) return false;
      if (filters.cons && !p.conservation_level.includes(filters.cons)) return false;
      if (q) {
        const hay = `${p.book_name} ${p.jp_name} ${p.scientific_name} ${p.family_zh} ${p.family_jp} ${p.book_locations}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function isGalleryFiltered(f) {
    return Boolean(f.q || f.onlyNagano || f.month || f.edib || f.cons);
  }

  function renderGallery() {
    const filters = readGalleryFilters();
    const filtered = getFilteredPlants(filters);
    const filteredIds = filtered.map((p) => p.id);

    document.getElementById("gallery-count").textContent = `顯示 ${filtered.length} / ${state.plants.length} 種高山植物`;
    const grid = document.getElementById("gallery-grid");
    grid.innerHTML = "";

    for (const p of filtered) {
      const card = document.createElement("article");
      card.className = "plant-card";
      card.innerHTML = `
        <div class="card-media">
          <img src="${p.image_path}" alt="${escapeHtml(p.book_name)}（${escapeHtml(p.jp_name)}）" loading="lazy" />
          ${p.in_nagano ? '<span class="nagano-flag">長野</span>' : ""}
          <span class="card-edible-dot ${edibilityClass(p.edibility_level)}">${escapeHtml(p.edibility_level)}</span>
        </div>
        <div class="card-body">
          <h3 class="card-title">${p.id}. ${escapeHtml(p.book_name)}</h3>
          <p class="card-jp">${escapeHtml(p.jp_name)} ・ ${escapeHtml(p.bloom_label)}</p>
          <span class="card-link-btn"><span>翻開繪本</span><span>›</span></span>
        </div>
      `;
      card.addEventListener("click", () => {
        // Save exact filters and scrollY onto current gallery history state!
        replaceCurrentState({
          view: "gallery",
          galleryFilters: readGalleryFilters(),
          scrollY: Math.round(window.scrollY),
        });
        navigatePush(
          {
            view: "detail",
            plantId: p.id,
            context: {
              type: "gallery",
              label: isGalleryFiltered(filters) ? "篩選圖鑑" : "全部圖鑑",
              backLabel: "← 回到圖鑑牆",
              plantIds: filteredIds,
              hasHistoryParent: true,
            },
          },
          `#/plant/${p.id}`
        );
      });
      grid.appendChild(card);
    }
  }

  function renderDetail(viewState) {
    const pid = viewState.plantId;
    const p = state.plantsById[pid];
    const container = document.getElementById("detail-content");
    if (!p) {
      container.innerHTML = '<div style="padding:24px;">找不到該植物資料，請返回圖鑑牆。</div>';
      return;
    }

    const ctx = viewState.context || {
      type: "direct",
      label: "全部圖鑑",
      backLabel: "← 回到圖鑑牆",
      plantIds: state.plants.map((x) => x.id),
      hasHistoryParent: false,
    };

    // Update topbar
    const backBtn = document.getElementById("detail-back");
    backBtn.textContent = ctx.backLabel || "← 返回";
    document.getElementById("detail-top-name").textContent = p.book_name;
    document.getElementById("detail-top-jp").textContent = p.jp_name;

    const kc = p.kids_card || {};
    const an = p.adult_notes || {};
    const badge = kc.edible_badge || { level: "inedible", label: "❌ 不能吃喔" };
    const hRange = kc.height_cm_range || [10, 20];
    const maxHeightPct = Math.min(100, Math.max(10, (hRange[1] / 120) * 100));
    const bloomSet = new Set(kc.bloom_months || p.bloom_months || []);
    const credit = p.image_credit || {};
    const creditHtml = credit.source_url
      ? `攝影：${escapeHtml(credit.author || "Wikimedia / iNaturalist")} ｜ 授權：${escapeHtml(credit.license || "CC")} ｜ <a href="${escapeHtml(credit.source_url)}" target="_blank" rel="noopener">圖源連結 ↗</a>`
      : "開放授權植物照片";

    // Resolve 16:9 watercolor scenes
    const sceneInfo = resolvePlantScenes(p);
    const slidesHtml = sceneInfo.slides
      .map(
        (s) => `
      <div class="scene-slide">
        <img src="${s.src}" alt="${escapeHtml(s.label)}繪本場景" />
      </div>`
      )
      .join("");

    const isCarousel = sceneInfo.slides.length > 1;
    const isMultiAlpine = sceneInfo.mode === "multi_alpine";
    const activeTerrainSet = new Set((kc.terrains || []));
    const initialPill = isCarousel
      ? `1/${sceneInfo.slides.length} ${sceneInfo.slides[0].label}`
      : isMultiAlpine
        ? "垂直海拔地形圖"
        : sceneInfo.slides[0].label;

    const elevationStripHtml = isMultiAlpine
      ? `<div class="elevation-strip" aria-label="垂直海拔地形帶對照">
          <span class="elev-arrow">低</span>
          ${ALPINE_BANDS.map((b) => `<span class="elev-band${activeTerrainSet.has(b.key) ? " active" : ""}">${b.label}</span>`).join('<span class="elev-sep">›</span>')}
          <span class="elev-arrow">高</span>
        </div>`
      : "";

    const switcherHtml = isCarousel
      ? `<div class="scene-switcher">
          <div class="scene-dots">
            ${sceneInfo.slides.map((s, i) => `<button type="button" class="scene-dot${i === 0 ? " active" : ""}" data-slide-idx="${i}" aria-label="${escapeHtml(s.label)}"></button>`).join("")}
          </div>
          <div class="scene-tab-row">
            ${sceneInfo.slides.map((s, i) => `<button type="button" class="scene-tab-btn${i === 0 ? " active" : ""}" data-slide-idx="${i}">${escapeHtml(s.label)}</button>`).join("")}
          </div>
        </div>`
      : "";

    const firstTerrainKey = (kc.terrains && kc.terrains[0]) || "rocky_slope";
    const geoHintText = isMultiAlpine
      ? (kc.terrains || []).map((t) => TERRAIN_LABELS[t] || t).join(" → ")
      : TERRAIN_GEOMORPH[firstTerrainKey] || "";
    const geoCaptionHtml = `
      <div class="scene-geo-caption">
        <span class="geo-elev">📍 ${escapeHtml(p.elevation_zone || "高山帶")}</span>
        <span class="geo-tag" id="scene-geo-tag">${escapeHtml(geoHintText)}</span>
      </div>`;

    const bloomHtml = [6, 7, 8, 9]
      .map((m) => `<div class="bloom-cell${bloomSet.has(m) ? " on" : ""}">${m}月${bloomSet.has(m) ? "🌸" : ""}</div>`)
      .join("");

    const mtnChips = (p.mountain_ids || [])
      .map((mid) => {
        const m = state.mountainsById[mid];
        if (!m) return "";
        return `<button type="button" class="mtn-chip${m.highlight ? " nagano" : ""}" data-jump-mtn="${m.id}">📍 ${escapeHtml(m.name)}（${m.elevation_m.toLocaleString()}m）</button>`;
      })
      .join("");

    const extLinksHtml = (an.external_links || [])
      .map((lk) => `<div><a href="${escapeHtml(lk.url)}" target="_blank" rel="noopener">${escapeHtml(lk.title)} ↗</a></div>`)
      .join("");

    // Pager status
    const listIds = Array.isArray(ctx.plantIds) && ctx.plantIds.length ? ctx.plantIds : state.plants.map((x) => x.id);
    const idx = Math.max(0, listIds.indexOf(p.id));
    const prevId = idx > 0 ? listIds[idx - 1] : null;
    const nextId = idx < listIds.length - 1 ? listIds[idx + 1] : null;

    // Default open state for adult botany section: expanded on desktop, collapsed on mobile
    const isDesktop = window.innerWidth >= 960;
    const adultOpen = state.adultSectionUserToggled !== null ? state.adultSectionUserToggled : isDesktop;

    container.innerHTML = `
      <div class="detail-left">
        <div class="hero-photo-wrap">
          <img class="hero-photo" src="${p.image_path}" alt="${escapeHtml(p.book_name)}" />
          <span class="photo-no-pill">No. ${p.id}${p.in_nagano ? " ・ 長野" : ""}</span>
          <span class="edible-overlay-badge ${escapeHtml(badge.level)}">${escapeHtml(badge.label)}</span>
        </div>

        <div class="scene-showcase">
          <span class="scene-pill" id="scene-pill-label">${escapeHtml(initialPill)}</span>
          <div class="scene-track" id="scene-track">${slidesHtml}</div>
          ${elevationStripHtml}
          ${switcherHtml}
          ${geoCaptionHtml}
        </div>

        <nav class="detail-pager" id="detail-pager" aria-label="上下一朵切換">
          <button id="pager-prev" class="pager-btn" type="button"${prevId ? "" : " disabled"}>‹ 上一朵</button>
          <span id="pager-status" class="pager-status">${escapeHtml(ctx.label)} ${idx + 1}/${listIds.length}</span>
          <button id="pager-next" class="pager-btn" type="button"${nextId ? "" : " disabled"}>下一朵 ›</button>
        </nav>
      </div>

      <div class="detail-right">
        <div class="plant-heading-card">
          <div class="badge-row">
            ${p.in_nagano ? '<span class="pill-badge badge-nagano">★ 長野縣有住這裡</span>' : '<span class="pill-badge badge-neutral">日本其他高山</span>'}
            <span class="pill-badge badge-neutral">No. ${p.id}</span>
          </div>
          <h2 class="plant-heading-title">${escapeHtml(p.book_name)}</h2>
          <p class="plant-heading-jp">日文唸法：${escapeHtml(p.jp_name)}</p>
        </div>

        <div class="kids-2x2" aria-label="小朋友情報格">
          <div class="soft-cell">
            <p class="soft-label">👀 外型聯想</p>
            <p class="soft-text">${escapeHtml(kc.looks_like || "")}</p>
          </div>
          <div class="soft-cell">
            <p class="soft-label">📏 身高 ${hRange[0]}–${hRange[1]}cm</p>
            <p class="soft-text">${escapeHtml(kc.height_compare || "")}</p>
            <div class="ruler-track"><div class="ruler-fill" style="width:${maxHeightPct.toFixed(0)}%;"></div></div>
            <div class="ruler-meta"><span>${HEIGHT_EMOJI.finger}</span><span>${HEIGHT_EMOJI.bottle}</span><span>${HEIGHT_EMOJI.kid}</span></div>
          </div>
          <div class="soft-cell warm">
            <p class="soft-label">⚡ 祕密超能力</p>
            <p class="soft-text">${escapeHtml(kc.superpower || "")}</p>
          </div>
          <div class="soft-cell">
            <p class="soft-label">📅 暑假開花小條</p>
            <div class="bloom-bar">${bloomHtml}</div>
          </div>
        </div>

        <div class="taiwan-note">
          <p class="soft-label">🌏 台灣小橋樑</p>
          <p>${escapeHtml(kc.taiwan_link || "")}</p>
        </div>

        <section class="adult-section${adultOpen ? " is-open" : ""}" id="adult-section" aria-label="給大人看的詳細植物誌">
          <button type="button" class="adult-toggle" id="adult-toggle" aria-expanded="${adultOpen ? "true" : "false"}">
            <span id="adult-toggle-label">${adultOpen ? "📖 給大人看的詳細植物誌（點此收合）" : "📖 給大人看的詳細植物誌（點此展開）"}</span>
            <span class="adult-chevron">▾</span>
          </button>
          <div class="adult-panel">
            <div class="adult-meta-grid">
              <div class="fact-box">
                <div class="fact-label">完整學名</div>
                <div class="fact-value" style="font-style:italic;">${escapeHtml(an.scientific_name || p.scientific_name)}</div>
              </div>
              <div class="fact-box">
                <div class="fact-label">科別</div>
                <div class="fact-value">${escapeHtml(an.family || p.family_zh)}</div>
              </div>
              <div class="fact-box">
                <div class="fact-label">花期 / 垂直海拔帶</div>
                <div class="fact-value">${escapeHtml(p.bloom_label)} ・ ${escapeHtml(p.elevation_zone)}</div>
              </div>
              <div class="fact-box">
                <div class="fact-label">《牧野富太郎と、山》點名地點</div>
                <div class="fact-value">${escapeHtml(p.book_locations)}</div>
              </div>
            </div>

            <div class="warning-box">
              <h3>⚠️ 易混淆有毒植物與食用風險對照</h3>
              <p>${escapeHtml(an.lookalike_toxicity_warning || p.edibility_detail)}</p>
            </div>

            <div class="safety-grid">
              <div class="safety-card">
                <h3>🛡️ 環境省紅皮書與禁採法規</h3>
                <span class="badge ${conservationClass(p.conservation_level)}">${escapeHtml(p.conservation_level)}</span>
                <p>${escapeHtml(an.red_list_status || p.conservation_detail)}</p>
              </div>
              <div class="safety-card">
                <h3>🌿 藥用、民俗與園藝觀賞紀錄</h3>
                <span class="badge badge-neutral">${escapeHtml(p.usage_level)}</span>
                <p>${escapeHtml(an.medicinal_or_horticulture || p.usage_detail)}</p>
              </div>
            </div>

            <div class="info-block">
              <h3>牧野富太郎《牧野富太郎と、山》原書摘要</h3>
              <p>${escapeHtml(an.book_summary || p.book_summary)}</p>
            </div>

            <div class="info-block">
              <h3>日本詳細生態分布與辨識要點</h3>
              <p>${escapeHtml(an.ecology_detail || p.ecology_notes)}</p>
            </div>

            <div class="info-block">
              <h3>分布山岳（點選跳回地圖聚焦該山）</h3>
              <div class="mtn-chips">${mtnChips}</div>
            </div>

            <div class="info-block">
              <h3>權威外部參考與照片授權</h3>
              ${extLinksHtml}
              <p class="credit-line" style="margin-top:6px;">${creditHtml}</p>
            </div>
          </div>
        </section>
      </div>
    `;

    // Wire carousel switcher & scroll sync
    if (isCarousel) {
      const track = document.getElementById("scene-track");
      const pill = document.getElementById("scene-pill-label");
      const dots = container.querySelectorAll(".scene-dot");
      const tabs = container.querySelectorAll(".scene-tab-btn");

      const updateSceneIndicator = (activeIdx) => {
        const clamped = Math.max(0, Math.min(sceneInfo.slides.length - 1, activeIdx));
        pill.textContent = `${clamped + 1}/${sceneInfo.slides.length} ${sceneInfo.slides[clamped].label}`;
        dots.forEach((d, i) => d.classList.toggle("active", i === clamped));
        tabs.forEach((t, i) => t.classList.toggle("active", i === clamped));
        const geoTag = document.getElementById("scene-geo-tag");
        if (geoTag && kc.terrains && kc.terrains[clamped]) {
          geoTag.textContent = TERRAIN_GEOMORPH[kc.terrains[clamped]] || "";
        }
      };

      const goToSlide = (i) => {
        track.scrollTo({ left: i * track.clientWidth, behavior: "smooth" });
        updateSceneIndicator(i);
      };

      dots.forEach((d) => d.addEventListener("click", () => goToSlide(Number(d.dataset.slideIdx))));
      tabs.forEach((t) => t.addEventListener("click", () => goToSlide(Number(t.dataset.slideIdx))));

      let scrollTimer;
      track.addEventListener("scroll", () => {
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          if (track.clientWidth > 0) {
            updateSceneIndicator(Math.round(track.scrollLeft / track.clientWidth));
          }
        }, 60);
      });
    }

    // Wire adult toggle
    const adultSection = document.getElementById("adult-section");
    const adultToggle = document.getElementById("adult-toggle");
    const adultToggleLabel = document.getElementById("adult-toggle-label");
    adultToggle.addEventListener("click", () => {
      const open = adultSection.classList.toggle("is-open");
      state.adultSectionUserToggled = open;
      adultToggle.setAttribute("aria-expanded", open ? "true" : "false");
      adultToggleLabel.textContent = open
        ? "📖 給大人看的詳細植物誌（點此收合）"
        : "📖 給大人看的詳細植物誌（點此展開）";
    });

    // Wire contextual pager (uses history.replaceState!)
    const prevBtn = document.getElementById("pager-prev");
    const nextBtn = document.getElementById("pager-next");
    if (prevId) {
      prevBtn.addEventListener("click", () => {
        const nextState = { view: "detail", plantId: prevId, context: ctx };
        replaceCurrentState(nextState, `#/plant/${prevId}`);
        applyViewState(nextState, false);
        window.scrollTo({ top: 0, behavior: "instant" });
      });
    }
    if (nextId) {
      nextBtn.addEventListener("click", () => {
        const nextState = { view: "detail", plantId: nextId, context: ctx };
        replaceCurrentState(nextState, `#/plant/${nextId}`);
        applyViewState(nextState, false);
        window.scrollTo({ top: 0, behavior: "instant" });
      });
    }

    // Wire mountain chips ("去地圖看這座山" -> pushes new history entry so back returns to this plant)
    container.querySelectorAll("[data-jump-mtn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mid = btn.getAttribute("data-jump-mtn");
        const m = state.mountainsById[mid];
        if (!m) return;
        const mapMode = m.highlight ? "nagano" : "japan";
        const regionId = getRegionIdForMountain(m);
        const url = m.highlight ? `#/nagano?m=${m.id}` : `#/?m=${m.id}`;
        navigatePush(
          { view: "map", mapMode, drawerMode: "mountain", regionId, mountainId: m.id },
          url
        );
      });
    });
  }

  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  function setActiveNav(key) {
    document.querySelectorAll(".mode-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-route") === key);
    });
  }

  function parseHashToState(hash) {
    const raw = (hash || "#/").trim();
    if (raw.startsWith("#/plant/")) {
      const pid = raw.replace("#/plant/", "").split("?")[0].trim().padStart(2, "0");
      return {
        view: "detail",
        plantId: pid,
        context: {
          type: "direct",
          label: "全部圖鑑",
          backLabel: "← 回到圖鑑牆",
          plantIds: state.plants.map((x) => x.id),
          hasHistoryParent: false,
        },
      };
    }
    if (raw.startsWith("#/gallery")) {
      return { view: "gallery", galleryFilters: readGalleryFilters(), scrollY: 0 };
    }
    const [path, qs] = raw.split("?");
    const params = new URLSearchParams(qs || "");
    const m = params.get("m");
    const r = params.get("r");
    if (path === "#/nagano") {
      return {
        view: "map",
        mapMode: "nagano",
        drawerMode: m && state.mountainsById[m] ? "mountain" : null,
        regionId: "nagano",
        mountainId: m && state.mountainsById[m] ? m : null,
      };
    }
    if (m && state.mountainsById[m]) {
      const mtn = state.mountainsById[m];
      return {
        view: "map",
        mapMode: "japan",
        drawerMode: "mountain",
        regionId: getRegionIdForMountain(mtn),
        mountainId: m,
      };
    }
    if (r && getRegionById(r)) {
      return {
        view: "map",
        mapMode: "japan",
        drawerMode: "region",
        regionId: r,
        mountainId: null,
      };
    }
    return { view: "map", mapMode: "japan", drawerMode: null, regionId: null, mountainId: null };
  }

  function replaceCurrentState(viewState, url) {
    state.currentViewState = viewState;
    if (url !== undefined) {
      history.replaceState(viewState, "", url);
    } else {
      history.replaceState(viewState, "");
    }
  }

  function navigatePush(viewState, url) {
    state.navStack.push(state.currentViewState);
    state.currentViewState = viewState;
    history.pushState(viewState, "", url);
    applyViewState(viewState, false);
  }

  function applyViewState(viewState, fromPop) {
    state.currentViewState = viewState;
    const mapView = document.getElementById("map-view");
    const galleryView = document.getElementById("gallery-view");
    const detailView = document.getElementById("detail-view");

    mapView.classList.remove("active");
    galleryView.classList.remove("active");
    detailView.classList.remove("active");
    document.body.classList.toggle("in-detail", viewState.view === "detail");

    if (viewState.view === "detail") {
      setActiveNav("");
      detailView.classList.add("active");
      renderDetail(viewState);
      if (!fromPop) window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }

    hideDrawerDom();
    if (viewState.view === "gallery") {
      setActiveNav("#/gallery");
      if (viewState.galleryFilters) applyGalleryFilters(viewState.galleryFilters);
      galleryView.classList.add("active");
      renderGallery();
      const targetY = viewState.scrollY || 0;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: "instant" });
        });
      });
      return;
    }

    // Map view
    const mode = viewState.mapMode === "nagano" ? "nagano" : "japan";
    setActiveNav(mode === "nagano" ? "#/nagano" : "#/");
    mapView.classList.add("active");
    renderMap(viewState);
    if (!fromPop) window.scrollTo({ top: 0, behavior: "instant" });
  }

  function wireMobileDrawerSwipe() {
    const drawer = document.getElementById("mountain-drawer");
    let startY = 0;
    let dragging = false;
    let deltaY = 0;

    drawer.addEventListener(
      "touchstart",
      (e) => {
        if (window.innerWidth >= 960) return;
        if (drawer.scrollTop > 0) return;
        startY = e.touches[0].clientY;
        deltaY = 0;
        dragging = true;
        drawer.style.transition = "none";
      },
      { passive: true }
    );

    drawer.addEventListener(
      "touchmove",
      (e) => {
        if (!dragging) return;
        const y = e.touches[0].clientY;
        deltaY = y - startY;
        if (deltaY > 0) {
          drawer.style.transform = `translateY(${deltaY}px)`;
        }
      },
      { passive: true }
    );

    drawer.addEventListener("touchend", () => {
      if (!dragging) return;
      dragging = false;
      drawer.style.transition = "";
      if (deltaY > 70) {
        closeDrawerAndSync();
      } else {
        drawer.style.transform = "";
      }
      deltaY = 0;
    });
  }

  function closeDrawerAndSync() {
    hideDrawerDom();
    const cur = state.currentViewState;
    if (cur && cur.view === "map" && cur.drawerMode) {
      const next = { view: "map", mapMode: cur.mapMode, drawerMode: null, regionId: null, mountainId: null };
      replaceCurrentState(next, cur.mapMode === "nagano" ? "#/nagano" : "#/");
    }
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

    // Top nav pills
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-route");
        if (target === "#/gallery") {
          navigatePush({ view: "gallery", galleryFilters: readGalleryFilters(), scrollY: 0 }, "#/gallery");
        } else if (target === "#/nagano") {
          navigatePush({ view: "map", mapMode: "nagano", drawerMode: null, regionId: null, mountainId: null }, "#/nagano");
        } else {
          navigatePush({ view: "map", mapMode: "japan", drawerMode: null, regionId: null, mountainId: null }, "#/");
        }
      });
    });

    document.getElementById("brand-home").addEventListener("click", (e) => {
      e.preventDefault();
      navigatePush({ view: "map", mapMode: "japan", drawerMode: null, regionId: null, mountainId: null }, "#/");
    });

    document.getElementById("map-back-japan").addEventListener("click", () => {
      navigatePush({ view: "map", mapMode: "japan", drawerMode: null, regionId: null, mountainId: null }, "#/");
    });

    document.getElementById("drawer-close").addEventListener("click", closeDrawerAndSync);

    document.getElementById("detail-back").addEventListener("click", () => {
      const ctx = state.currentViewState && state.currentViewState.context;
      if (ctx && ctx.hasHistoryParent && history.length > 1) {
        history.back();
      } else {
        navigatePush({ view: "gallery", galleryFilters: readGalleryFilters(), scrollY: 0 }, "#/gallery");
      }
    });

    document.getElementById("detail-home").addEventListener("click", () => {
      navigatePush({ view: "map", mapMode: "japan", drawerMode: null, regionId: null, mountainId: null }, "#/");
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
      const el = document.getElementById(id);
      const handler = () => {
        renderGallery();
        if (state.currentViewState && state.currentViewState.view === "gallery") {
          replaceCurrentState({ view: "gallery", galleryFilters: readGalleryFilters(), scrollY: 0 });
        }
      };
      el.addEventListener("input", handler);
      el.addEventListener("change", handler);
    });

    document.getElementById("filter-reset").addEventListener("click", () => {
      applyGalleryFilters({});
      renderGallery();
      if (state.currentViewState && state.currentViewState.view === "gallery") {
        replaceCurrentState({ view: "gallery", galleryFilters: {}, scrollY: 0 });
      }
    });

    wireMobileDrawerSwipe();

    window.addEventListener("popstate", (e) => {
      const restored = e.state || parseHashToState(location.hash);
      applyViewState(restored, true);
    });

    // Initial boot
    const initialState = history.state && history.state.view ? history.state : parseHashToState(location.hash);
    replaceCurrentState(initialState, location.hash || "#/");
    applyViewState(initialState, false);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
