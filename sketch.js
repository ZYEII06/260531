// ============================================================
// 台北市即時雨量地圖視覺化 - sketch.js
// 使用 p5.js + Leaflet.js + CORS Proxy
// API 欄位：count / stationNo / stationName / recTime / rain
// ============================================================

// --- 台北市主要測站經緯度座標對照表 ---
const stationCoords = {
  "湖田國小": { lat: 25.1528, lon: 121.5323 },
  "大屯國小": { lat: 25.1741, lon: 121.4925 },
  "桃源國中": { lat: 25.1397, lon: 121.4914 },
  "北投國小": { lat: 25.1321, lon: 121.5005 },
  "陽明高中": { lat: 25.0945, lon: 121.5148 },
  "太平國小": { lat: 25.0610, lon: 121.5111 },
  "民生國中": { lat: 25.0602, lon: 121.5606 },
  "中正國中": { lat: 25.0336, lon: 121.5201 },
  "三興國小": { lat: 25.0303, lon: 121.5583 },
  "格致國中": { lat: 25.1362, lon: 121.5387 },
  "平等國小": { lat: 25.1278, lon: 121.5714 },
  "至善國中": { lat: 25.1014, lon: 121.5489 },
  "碧湖國小": { lat: 25.0811, lon: 121.5878 },
  "東湖國小": { lat: 25.0689, lon: 121.6169 },
  "瑠公國中": { lat: 25.0372, lon: 121.5847 },
  "舊莊國小": { lat: 25.0402, lon: 121.6186 },
  "博嘉國小": { lat: 25.0000, lon: 121.5886 },
  "北政國中": { lat: 24.9861, lon: 121.5786 },
  "長安國小": { lat: 25.0489, lon: 121.5283 },
  "萬華國中": { lat: 25.0278, lon: 121.4986 },
  "台灣大學(新)": { lat: 25.0175, lon: 121.5397 },
  "雙園": { lat: 25.0232, lon: 121.4925 },
  "中洲": { lat: 25.1235, lon: 121.4608 }
};

// ============================================================
// 六級降雨分類（依講義定義）
// 0:無雨 1:微雨(<1) 2:小雨(1-4) 3:中雨(4-10) 4:大雨(10-20) 5:豪雨(≥20)
// ============================================================
function getRainInfo(mm) {
  if (mm <= 0)    return { r:135, g:206, b:250, label:"無雨 (0mm)",      level:0 };
  if (mm < 1)     return { r:100, g:220, b:120, label:"微雨 (<1mm)",     level:1 };
  if (mm < 4)     return { r:255, g:230, b: 80, label:"小雨 (1–4mm)",   level:2 };
  if (mm < 10)    return { r:255, g:160, b:  0, label:"中雨 (4–10mm)",  level:3 };
  if (mm < 20)    return { r:255, g: 80, b: 40, label:"大雨 (10–20mm)", level:4 };
  return            { r:200, g:  0, b:220, label:"豪雨 (≥20mm)",  level:5 };
}

// ============================================================
// 全域狀態
// ============================================================
let stationData    = [];   // 解析後的測站資料
let dataRecTime    = "";   // API 的 recTime（資料時間）
let dataFetchTime  = "";   // 本機擷取時間
let totalCount     = 0;    // API 回傳的 count
let hoveredStation = null;
let myMap          = null;
let leafletMarkers = [];
let rainParticles  = [];   // 背景雨滴粒子

const CORS_PROXY     = "https://corsproxy.io/?";
const RAIN_API       = "https://wic.gov.taipei/OpenData/API/Rain/Get?stationNo=&loginId=open_rain&dataKey=85452C1D";
const FETCH_INTERVAL = 60000; // 每60秒重新抓取

// ============================================================
// p5.js setup
// ============================================================
function setup() {
  let cnv = createCanvas(windowWidth, windowHeight);
  cnv.id("p5canvas");
  cnv.style("position", "fixed");
  cnv.style("top", "0");
  cnv.style("left", "0");
  cnv.style("z-index", "2");           // 疊在地圖上
  cnv.style("pointer-events", "none"); // 讓地圖事件穿透

  textFont("'Noto Sans TC', sans-serif");
  initRainParticles();
  initMap();
  fetchRainData();
  setInterval(fetchRainData, FETCH_INTERVAL);
}

// ============================================================
// p5.js draw  (每幀執行)
// ============================================================
function draw() {
  clear();
  updateRainParticles();
  drawWeatherIcon();
  drawLeftPanel();
  drawLegend();
  drawDataTime();
  drawDataStats();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

// ============================================================
// 背景雨滴粒子系統
// ============================================================
function initRainParticles() {
  rainParticles = [];
  for (let i = 0; i < 80; i++) {
    rainParticles.push({
      x:     random(width),
      y:     random(-height, height),
      len:   random(8, 22),
      spd:   random(5, 12),
      alpha: random(15, 50)
    });
  }
}

function updateRainParticles() {
  let isRaining = stationData.some(s => s.rain > 0);
  if (!isRaining) return;

  stroke(120, 180, 255, 35);
  strokeWeight(1);
  rainParticles.forEach(d => {
    line(d.x, d.y, d.x + 2, d.y + d.len);
    d.y += d.spd;
    if (d.y > height + d.len) { d.y = -d.len; d.x = random(width); }
  });
  noStroke();
}

// ============================================================
// Leaflet 地圖初始化
// ============================================================
function initMap() {
  let mapDiv = document.createElement("div");
  mapDiv.id = "leaflet-map";
  mapDiv.style.cssText =
    "position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:1;";
  document.body.insertBefore(mapDiv, document.body.firstChild);

  myMap = L.map("leaflet-map").setView([25.06, 121.54], 12);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap contributors",
    maxZoom: 18
  }).addTo(myMap);
}

// ============================================================
// 抓取雨量資料（正確欄位：stationName / recTime / rain）
// ============================================================
async function fetchRainData() {
  try {
    const url = CORS_PROXY + encodeURIComponent(RAIN_API);
    const res  = await Promise.race([
      fetch(url, { headers: { "Accept": "application/json" } }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000))
    ]);

    if (!res.ok) throw new Error("HTTP " + res.status);
    const rawData = await res.json();

    // rawData 為陣列，每筆含：count / stationNo / stationName / recTime / rain
    let arr = Array.isArray(rawData) ? rawData : [];

    // 驗證筆數
    totalCount = (arr[0] && arr[0].count) ? parseInt(arr[0].count) : arr.length;

    let parsed = [];
    let firstRecTime = "";

    arr.forEach(item => {
      const name  = String(item.stationName || "").trim();
      const rain  = Math.max(0, parseFloat(item.rain) || 0);
      const rtime = String(item.recTime    || "").trim();

      if (!firstRecTime && rtime) firstRecTime = rtime;

      // 只放入有座標對應的站
      if (name && stationCoords[name]) {
        parsed.push({
          stationNo:   String(item.stationNo || "").trim(),
          name:        name,
          rain:        rain,
          recTime:     rtime,
          lat:         stationCoords[name].lat,
          lon:         stationCoords[name].lon
        });
      }
    });

    // 若沒匹配到任何站（站名對不上），用座標表填入 0
    if (parsed.length === 0) {
      Object.keys(stationCoords).forEach(k => {
        parsed.push({ stationNo:"", name:k, rain:0, recTime:"",
                      lat:stationCoords[k].lat, lon:stationCoords[k].lon });
      });
    }

    stationData   = parsed;
    dataRecTime   = firstRecTime;
    dataFetchTime = new Date().toLocaleString("zh-TW", { timeZone:"Asia/Taipei" });
    updateLeafletMarkers();

  } catch(e) {
    console.warn("雨量資料取得失敗:", e.message);
    // Fallback：全站雨量 0
    stationData = Object.keys(stationCoords).map(k => ({
      stationNo:"", name:k, rain:0, recTime:"",
      lat:stationCoords[k].lat, lon:stationCoords[k].lon
    }));
    dataRecTime   = "（資料取得失敗）";
    dataFetchTime = new Date().toLocaleString("zh-TW", { timeZone:"Asia/Taipei" });
    updateLeafletMarkers();
  }
}

// ============================================================
// 更新 Leaflet 圓形標記
// ============================================================
function updateLeafletMarkers() {
  leafletMarkers.forEach(m => myMap.removeLayer(m));
  leafletMarkers = [];

  stationData.forEach((s, idx) => {
    const c   = getRainInfo(s.rain);
    const col = `rgb(${c.r},${c.g},${c.b})`;

    let circle = L.circleMarker([s.lat, s.lon], {
      radius:      11,
      fillColor:   col,
      color:       "rgba(255,255,255,0.8)",
      weight:      2,
      opacity:     1,
      fillOpacity: 0.88
    }).addTo(myMap);

    // Tooltip 內容（含站碼）
    const noStr = s.stationNo ? `<span style="color:#7ab">${s.stationNo}</span> · ` : "";
    const rtStr = s.recTime   ? `<br><span style="color:#9bc;font-size:11px">觀測時間：${s.recTime}</span>` : "";
    circle.bindTooltip(
      `<div style="font-family:'Noto Sans TC',sans-serif;font-size:13px;line-height:1.7;padding:4px 8px">
        ${noStr}<b style="font-size:14px">${s.name}</b><br>
        雨量：<b style="color:${col}">${s.rain.toFixed(1)} mm</b>
        <span style="color:#acd;font-size:11px"> (${c.label})</span>
        ${rtStr}
      </div>`,
      { permanent:false, direction:"top", className:"rain-tooltip" }
    );

    circle.on("mouseover", () => {
      hoveredStation = s.name;
      circle.setRadius(18);
    });
    circle.on("mouseout", () => {
      hoveredStation = null;
      circle.setRadius(11);
    });

    leafletMarkers.push(circle);
  });
}

// ============================================================
// 右上角天氣圖示
// ============================================================
function drawWeatherIcon() {
  let isRaining = stationData.some(s => s.rain > 0);
  let x = width - 90, y = 85;

  if (isRaining) {
    // --- 雲朵 ---
    noStroke();
    fill(160, 185, 215, 210);
    ellipse(x,     y,      62, 40);
    ellipse(x-20,  y+8,    42, 30);
    ellipse(x+20,  y+8,    42, 30);
    ellipse(x,     y+14,   72, 30);
    // --- 動態雨滴 ---
    stroke(100, 160, 230, 190);
    strokeWeight(2.5);
    for (let i = -2; i <= 2; i++) {
      let rx = x + i * 13;
      let ry = y + 28 + (frameCount * 4 + i * 17) % 32;
      line(rx, ry, rx - 3, ry + 11);
    }
    noStroke();
    // 雨量最大站名
    let maxS = stationData.reduce((a,b)=> b.rain>a.rain ? b : a, stationData[0]||{rain:0,name:""});
    if (maxS && maxS.rain > 0) {
      fill(150, 200, 255);
      textSize(10);
      textAlign(CENTER, TOP);
      text("最大：" + maxS.name, x, y + 55);
      let c = getRainInfo(maxS.rain);
      fill(c.r, c.g, c.b);
      textSize(12);
      text(maxS.rain.toFixed(1) + " mm", x, y + 67);
    }
  } else {
    // --- 太陽 ---
    stroke(255, 200, 50, 160);
    strokeWeight(2.5);
    for (let i = 0; i < 10; i++) {
      let a = TWO_PI / 10 * i + frameCount * 0.012;
      line(x + cos(a)*27, y + sin(a)*27, x + cos(a)*40, y + sin(a)*40);
    }
    noStroke();
    fill(255, 205, 55, 240);
    ellipse(x, y, 46, 46);
    fill(255, 235, 120, 190);
    ellipse(x, y, 32, 32);
    fill(200, 240, 255);
    textSize(10);
    textAlign(CENTER, TOP);
    text("全市無雨", x, y + 30);
  }
  textAlign(LEFT, TOP);
}

// ============================================================
// 左側站名列表面板
// ============================================================
function drawLeftPanel() {
  if (stationData.length === 0) return;

  // 依雨量排序（由大到小）
  let sorted = [...stationData].sort((a, b) => b.rain - a.rain);

  let px = 10, py = 10;
  let pw = 210, rowH = 28;
  let ph = sorted.length * rowH + 52;

  // 背景
  fill(8, 18, 38, 210);
  noStroke();
  rect(px, py, pw, ph, 12);

  // 標題
  fill(160, 215, 255);
  textSize(13);
  textStyle(BOLD);
  text("台北市雨量測站", px + 12, py + 10);
  fill(100, 150, 200);
  textSize(10);
  textStyle(NORMAL);
  text("（依雨量排序）", px + 12, py + 26);

  // 各站列
  sorted.forEach((s, i) => {
    let ry   = py + 46 + i * rowH;
    let isHov = (hoveredStation === s.name);
    let c     = getRainInfo(s.rain);

    // hover 背景
    if (isHov) {
      fill(255, 255, 255, 25);
      noStroke();
      rect(px + 4, ry, pw - 8, rowH - 1, 5);
    }

    // 色點（大小依 hover 變化）
    fill(c.r, c.g, c.b, 220);
    noStroke();
    let dotR = isHov ? 15 : 9;
    ellipse(px + 18, ry + 13, dotR, dotR);

    // 站名
    fill(isHov ? 255 : 205, isHov ? 250 : 225, 255);
    textSize(isHov ? 13 : 11.5);
    textAlign(LEFT, TOP);
    text(s.name, px + 31, ry + 5);

    // 雨量
    fill(c.r, c.g, c.b);
    textSize(11);
    textAlign(RIGHT, TOP);
    text(s.rain.toFixed(1) + " mm", px + pw - 8, ry + 7);
    textAlign(LEFT, TOP);
  });

  // 偵測面板 hover → 放大地圖圓點
  if (mouseX >= px && mouseX <= px + pw && mouseY >= py && mouseY <= py + ph) {
    let foundIdx = -1;
    sorted.forEach((s, i) => {
      let ry = py + 46 + i * rowH;
      if (mouseY >= ry && mouseY < ry + rowH) foundIdx = i;
    });
    if (foundIdx >= 0) {
      let tgt = sorted[foundIdx].name;
      hoveredStation = tgt;
      leafletMarkers.forEach((m, mi) => {
        m.setRadius(stationData[mi] && stationData[mi].name === tgt ? 18 : 11);
      });
    } else {
      if (hoveredStation) {
        leafletMarkers.forEach(m => m.setRadius(11));
        hoveredStation = null;
      }
    }
  } else {
    if (hoveredStation) {
      leafletMarkers.forEach(m => m.setRadius(11));
      hoveredStation = null;
    }
  }
}

// ============================================================
// 右下角降雨量顏色圖例
// ============================================================
function drawLegend() {
  const levels = [
    { r:135, g:206, b:250, label:"無雨",  sub:"0mm" },
    { r:100, g:220, b:120, label:"微雨",  sub:"<1mm" },
    { r:255, g:230, b: 80, label:"小雨",  sub:"1–4mm" },
    { r:255, g:160, b:  0, label:"中雨",  sub:"4–10mm" },
    { r:255, g: 80, b: 40, label:"大雨",  sub:"10–20mm" },
    { r:200, g:  0, b:220, label:"豪雨",  sub:"≥20mm" }
  ];

  let lw = 342, lh = 80;
  let lx = width - lw - 10, ly = height - lh - 10;

  fill(8, 18, 38, 210);
  noStroke();
  rect(lx, ly, lw, lh, 10);

  fill(160, 215, 255);
  textSize(12);
  textStyle(BOLD);
  textAlign(LEFT, TOP);
  text("降雨量分級", lx + 10, ly + 8);
  textStyle(NORMAL);

  let colW = lw / levels.length;
  levels.forEach((lv, i) => {
    let cx = lx + i * colW + colW / 2;
    let cy = ly + 42;

    fill(lv.r, lv.g, lv.b, 220);
    noStroke();
    ellipse(cx, cy, 16, 16);

    fill(lv.r, lv.g, lv.b);
    textSize(10.5);
    textAlign(CENTER, TOP);
    text(lv.label, cx, cy + 11);
    fill(160, 190, 220);
    textSize(9);
    text(lv.sub, cx, cy + 23);
  });
  textAlign(LEFT, TOP);
}

// ============================================================
// 頂部中央：資料時間 + 擷取時間
// ============================================================
function drawDataTime() {
  let bw = 380, bh = 36;
  let bx = width / 2 - bw / 2, by = 8;

  fill(8, 18, 38, 210);
  noStroke();
  rect(bx, by, bw, bh, 8);

  textAlign(CENTER, CENTER);

  if (dataRecTime && dataRecTime !== "（資料取得失敗）") {
    fill(100, 180, 255);
    textSize(11);
    text("觀測時間（recTime）：" + dataRecTime, width / 2, by + 14);
    fill(80, 130, 180);
    textSize(10);
    text("本機擷取：" + dataFetchTime, width / 2, by + 27);
  } else {
    fill(255, 120, 100);
    textSize(12);
    text("資料取得失敗 · 上次：" + dataFetchTime, width / 2, by + 18);
  }
  textAlign(LEFT, TOP);
}

// ============================================================
// 頂部右側：統計摘要（有雨站數、最大雨量）
// ============================================================
function drawDataStats() {
  if (stationData.length === 0) return;

  let rainingN = stationData.filter(s => s.rain > 0).length;
  let alertN   = stationData.filter(s => s.rain >= 10).length;
  let maxS     = stationData.reduce((a,b)=> b.rain>a.rain ? b : a, stationData[0]);
  let totalN   = stationData.length;

  let sw = 178, sh = 78;
  let sx = width - sw - 10, sy = 10;

  fill(8, 18, 38, 210);
  noStroke();
  rect(sx, sy, sw, sh, 8);

  fill(160, 215, 255);
  textSize(11);
  textAlign(LEFT, TOP);
  text(`測站總數：${totalN} 站`, sx + 10, sy + 8);

  let c1 = getRainInfo(rainingN > 0 ? 0.5 : 0);
  fill(rainingN > 0 ? 120 : 80, rainingN > 0 ? 220 : 160, 255);
  text(`有雨站數：${rainingN} 站`, sx + 10, sy + 24);

  fill(255, 120, 80);
  text(`警戒（≥10mm）：${alertN} 站`, sx + 10, sy + 40);

  if (maxS) {
    let mc = getRainInfo(maxS.rain);
    fill(mc.r, mc.g, mc.b);
    text(`最大：${maxS.name} ${maxS.rain.toFixed(1)}mm`, sx + 10, sy + 56);
  }
  textAlign(LEFT, TOP);
}