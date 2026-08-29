(() => {
  'use strict';

  const PAPER_PRESETS = {
    A4: { w: 210, h: 297 },
    A5: { w: 148, h: 210 },
    B5: { w: 176, h: 250 },
    L: { w: 89, h: 127 },
    '2L': { w: 127, h: 178 },
  };
  const PAPER_NAMES = { A4: 'A4', A5: 'A5', B5: 'B5', L: 'L判', '2L': '2L判', custom: 'カスタム' };

  const OUTPUT_PPI = 300;
  const PX_PER_MM = OUTPUT_PPI / 25.4;

  // 極端な縦横比（例：13mm×56mm）でもトリミング枠が画面からはみ出さないよう、
  // 幅・高さ両方の上限から実ピクセルサイズを計算する
  const CROP_BOX_MAX_W = 260;
  const CROP_BOX_MAX_H = 340;
  function computeCropBoxSize(w, h) {
    let boxW = CROP_BOX_MAX_W;
    let boxH = boxW * (h / w);
    if (boxH > CROP_BOX_MAX_H) {
      boxH = CROP_BOX_MAX_H;
      boxW = boxH * (w / h);
    }
    return { boxW: Math.round(boxW), boxH: Math.round(boxH) };
  }

  const state = {
    paperPreset: 'A4',
    paper: { w: 210, h: 297 },
    photoSize: { w: 13, h: 56 },
    gap: 2,
    margin: 10,
    photos: [], // {id, dataUrl, naturalW, naturalH, tx, ty, baseScale, zoom, count, _els}
  };
  let photoIdSeed = 0;

  const el = (id) => document.getElementById(id);
  const paperPresetGroup = el('paperPresetGroup');
  const customPaperInputs = el('customPaperInputs');
  const paperWidthInput = el('paperWidthInput');
  const paperHeightInput = el('paperHeightInput');
  const paperSizeDisplay = el('paperSizeDisplay');
  const photoWidthInput = el('photoWidthInput');
  const photoHeightInput = el('photoHeightInput');
  const photoSizeDisplay = el('photoSizeDisplay');
  const gapInput = el('gapInput');
  const marginInput = el('marginInput');
  const photoInput = el('photoInput');
  const addPhotoBtn = el('addPhotoBtn');
  const photoList = el('photoList');
  const layoutInfo = el('layoutInfo');
  const paperWrapper = el('paperWrapper');
  const printBtn = el('printBtn');
  const dynamicPageStyle = el('dynamicPageStyle');

  /* ---------------- 用紙サイズ ---------------- */
  paperPresetGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    [...paperPresetGroup.children].forEach((c) => c.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.paperPreset = btn.dataset.preset;
    if (state.paperPreset === 'custom') {
      customPaperInputs.hidden = false;
      state.paper = { w: Number(paperWidthInput.value) || 100, h: Number(paperHeightInput.value) || 100 };
    } else {
      customPaperInputs.hidden = true;
      state.paper = { ...PAPER_PRESETS[state.paperPreset] };
    }
    updatePaperDisplay();
    scheduleRender();
  });

  [paperWidthInput, paperHeightInput].forEach((inp) => {
    inp.addEventListener('input', () => {
      state.paper = {
        w: Number(paperWidthInput.value) || 1,
        h: Number(paperHeightInput.value) || 1,
      };
      updatePaperDisplay();
      scheduleRender();
    });
  });

  function updatePaperDisplay() {
    paperSizeDisplay.textContent =
      `現在：${PAPER_NAMES[state.paperPreset]}（${state.paper.w} × ${state.paper.h} mm）`;
  }

  /* ---------------- 写真（キーホルダー）サイズ ---------------- */
  function updatePhotoSizeState() {
    const w = Math.max(1, Number(photoWidthInput.value) || 1);
    const h = Math.max(1, Number(photoHeightInput.value) || 1);
    state.photoSize = { w, h };
    photoSizeDisplay.textContent = `現在：${w} × ${h} mm`;

    const { boxW, boxH } = computeCropBoxSize(w, h);
    document.querySelectorAll('.crop-box').forEach((box) => {
      box.style.width = boxW + 'px';
      box.style.height = boxH + 'px';
    });
    document.querySelectorAll('.photo-size-tag').forEach((tag) => {
      tag.textContent = `${w} × ${h} mm で切り抜き`;
    });

    requestAnimationFrame(() => {
      state.photos.forEach((p) => initCropTransform(p));
      scheduleRender();
    });
  }
  photoWidthInput.addEventListener('input', updatePhotoSizeState);
  photoHeightInput.addEventListener('input', updatePhotoSizeState);

  gapInput.addEventListener('input', () => {
    state.gap = Number(gapInput.value) || 0;
    scheduleRender();
  });
  marginInput.addEventListener('input', () => {
    state.margin = Number(marginInput.value) || 0;
    scheduleRender();
  });

  /* ---------------- 写真の追加 ---------------- */
  addPhotoBtn.addEventListener('click', () => photoInput.click());

  photoInput.addEventListener('change', async (e) => {
    const files = [...e.target.files];
    photoInput.value = '';
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const normalized = await loadImageNormalized(file);
        addPhoto(normalized);
      } catch (err) {
        console.error('画像の読み込みに失敗しました:', err);
      }
    }
  });

  // EXIFの回転情報を反映した状態で、通常のcanvas/dataURLに焼き込む
  async function loadImageNormalized(file) {
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (err) {
      bitmap = null;
    }
    if (bitmap) {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      return {
        dataUrl: canvas.toDataURL('image/jpeg', 0.92),
        width: bitmap.width,
        height: bitmap.height,
      };
    }
    // フォールバック（古いブラウザ向け。回転補正されない場合があります）
    const url = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  }

  function addPhoto(normalized) {
    const photo = {
      id: ++photoIdSeed,
      dataUrl: normalized.dataUrl,
      naturalW: normalized.width,
      naturalH: normalized.height,
      tx: 0,
      ty: 0,
      baseScale: 1,
      zoom: 1,
      count: 1,
    };
    state.photos.push(photo);
    renderPhotoCard(photo);
    requestAnimationFrame(() => {
      initCropTransform(photo);
      scheduleRender();
    });
  }

  function renderPhotoCard(photo) {
    const { boxW, boxH } = computeCropBoxSize(state.photoSize.w, state.photoSize.h);
    const card = document.createElement('div');
    card.className = 'photo-card';
    card.dataset.id = String(photo.id);
    card.innerHTML = `
      <div class="crop-box" style="width:${boxW}px;height:${boxH}px">
        <img class="crop-img" src="${photo.dataUrl}" alt="" draggable="false">
      </div>
      <div class="crop-controls">
        <span style="font-size:12px;color:var(--ink-soft)">拡大</span>
        <input type="range" class="zoom-slider" min="1" max="3" step="0.01" value="1">
      </div>
      <div class="crop-actions">
        <button type="button" class="btn-small reset-crop">位置をリセット</button>
        <button type="button" class="btn-small danger remove-photo">削除</button>
      </div>
      <div class="qty-row">
        <span>印刷枚数</span>
        <input type="number" class="qty-input" min="1" max="99" value="1">
      </div>
      <span class="photo-size-tag">${state.photoSize.w} × ${state.photoSize.h} mm で切り抜き</span>
    `;
    photoList.appendChild(card);

    const cropBox = card.querySelector('.crop-box');
    const img = card.querySelector('.crop-img');
    const zoomSlider = card.querySelector('.zoom-slider');
    const qtyInput = card.querySelector('.qty-input');
    photo._els = { cropBox, img };

    // 指1本でドラッグ移動、指2本でピンチ拡大縮小（同時操作対応）
    const activePointers = new Map(); // pointerId -> {x, y}（crop-box基準の座標）
    let dragAnchor = null;   // 指1本操作用 {x, y}
    let pinchAnchor = null;  // 指2本操作用 {dist, midX, midY}

    function localPoint(e) {
      const rect = cropBox.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function pinchInfoFromPointers() {
      const pts = [...activePointers.values()];
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      return {
        dist: Math.hypot(dx, dy) || 1,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
    }

    img.addEventListener('pointerdown', (e) => {
      img.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, localPoint(e));
      if (activePointers.size === 1) {
        dragAnchor = localPoint(e);
        pinchAnchor = null;
        img.style.cursor = 'grabbing';
      } else if (activePointers.size === 2) {
        dragAnchor = null;
        pinchAnchor = pinchInfoFromPointers();
      }
    });

    img.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, localPoint(e));

      if (activePointers.size === 1 && dragAnchor) {
        const p = [...activePointers.values()][0];
        const dx = p.x - dragAnchor.x;
        const dy = p.y - dragAnchor.y;
        dragAnchor = p;
        photo.tx += dx;
        photo.ty += dy;
        clampTransform(photo, cropBox);
        applyTransform(photo, img);
      } else if (activePointers.size === 2 && pinchAnchor) {
        const now = pinchInfoFromPointers();
        const ratio = now.dist / pinchAnchor.dist;
        const newZoom = Math.min(3, Math.max(1, photo.zoom * ratio));
        applyZoomStep(photo, cropBox, pinchAnchor.midX, pinchAnchor.midY, now.midX, now.midY, newZoom);
        applyTransform(photo, img);
        zoomSlider.value = String(photo.zoom);
        pinchAnchor = now;
      }
    });

    function endPointer(e) {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 1) {
        dragAnchor = [...activePointers.values()][0];
        pinchAnchor = null;
      } else if (activePointers.size === 0) {
        dragAnchor = null;
        pinchAnchor = null;
        img.style.cursor = 'grab';
        scheduleRender();
      } else {
        dragAnchor = null;
        pinchAnchor = null;
      }
    }
    img.addEventListener('pointerup', endPointer);
    img.addEventListener('pointercancel', endPointer);

    // 拡大縮小スライダー（枠の中心を基準にズーム）
    zoomSlider.addEventListener('input', () => {
      const newZoom = Number(zoomSlider.value);
      applyZoomStep(photo, cropBox, cropBox.clientWidth / 2, cropBox.clientHeight / 2,
        cropBox.clientWidth / 2, cropBox.clientHeight / 2, newZoom);
      applyTransform(photo, img);
      scheduleRender();
    });

    card.querySelector('.reset-crop').addEventListener('click', () => {
      zoomSlider.value = '1';
      initCropTransform(photo);
      scheduleRender();
    });

    card.querySelector('.remove-photo').addEventListener('click', () => {
      state.photos = state.photos.filter((p) => p.id !== photo.id);
      card.remove();
      scheduleRender();
    });

    qtyInput.addEventListener('input', () => {
      photo.count = Math.max(1, Math.min(99, Number(qtyInput.value) || 1));
      scheduleRender();
    });
  }

  function initCropTransform(photo) {
    const els = photo._els;
    if (!els) return;
    const boxW = els.cropBox.clientWidth;
    const boxH = els.cropBox.clientHeight;
    if (!boxW || !boxH) return;
    const baseScale = Math.max(boxW / photo.naturalW, boxH / photo.naturalH);
    photo.baseScale = baseScale;
    photo.zoom = 1;
    photo.tx = (boxW - photo.naturalW * baseScale) / 2;
    photo.ty = (boxH - photo.naturalH * baseScale) / 2;
    els.img.style.width = photo.naturalW + 'px';
    els.img.style.height = photo.naturalH + 'px';
    applyTransform(photo, els.img);
  }

  function clampTransform(photo, box) {
    const boxW = box.clientWidth;
    const boxH = box.clientHeight;
    const scale = photo.baseScale * photo.zoom;
    const minTx = boxW - photo.naturalW * scale;
    const minTy = boxH - photo.naturalH * scale;
    photo.tx = Math.min(0, Math.max(minTx, photo.tx));
    photo.ty = Math.min(0, Math.max(minTy, photo.ty));
  }

  // anchorX/Y（変更前に基準にしていた枠内座標）にあった画像上の点を、
  // targetX/Y（変更後の基準点）に維持したままズームを newZoom に変更する。
  // スライダー操作は anchor=target=枠中心、ピンチ操作は anchor=前フレームの中点／target=今の中点。
  function applyZoomStep(photo, box, anchorX, anchorY, targetX, targetY, newZoom) {
    const oldScale = photo.baseScale * photo.zoom;
    const imgX = (anchorX - photo.tx) / oldScale;
    const imgY = (anchorY - photo.ty) / oldScale;
    photo.zoom = newZoom;
    const newScale = photo.baseScale * newZoom;
    photo.tx = targetX - imgX * newScale;
    photo.ty = targetY - imgY * newScale;
    clampTransform(photo, box);
  }

  function applyTransform(photo, img) {
    const scale = photo.baseScale * photo.zoom;
    img.style.transform = `translate(${photo.tx}px, ${photo.ty}px) scale(${scale})`;
  }

  /* ---------------- 実寸トリミング画像の生成 ---------------- */
  function generateCroppedDataUrl(photo) {
    const outW = Math.max(1, Math.round(state.photoSize.w * PX_PER_MM));
    const outH = Math.max(1, Math.round(state.photoSize.h * PX_PER_MM));
    const box = photo._els.cropBox;
    const boxW = box.clientWidth || 1;
    const ratio = outW / boxW;
    const scale = photo.baseScale * photo.zoom;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(
      photo._els.img,
      0, 0, photo.naturalW, photo.naturalH,
      photo.tx * ratio, photo.ty * ratio,
      photo.naturalW * scale * ratio, photo.naturalH * scale * ratio
    );
    return canvas.toDataURL('image/jpeg', 0.92);
  }

  /* ---------------- 用紙プレビュー／印刷レイアウト ---------------- */
  let renderScheduled = false;
  function scheduleRender() {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(() => {
      renderScheduled = false;
      render();
    });
  }

  function render() {
    const { w: PW, h: PH } = state.paper;
    const { w: pw, h: ph } = state.photoSize;
    const gap = state.gap;
    const margin = state.margin;

    dynamicPageStyle.textContent = `@page { size: ${PW}mm ${PH}mm; margin: 0; }`;

    const usableW = PW - margin * 2;
    const usableH = PH - margin * 2;
    const cols = Math.max(0, Math.floor((usableW + gap) / (pw + gap)));
    const rows = Math.max(0, Math.floor((usableH + gap) / (ph + gap)));
    const perPage = cols * rows;

    const totalNeeded = state.photos.reduce((sum, p) => sum + p.count, 0);

    paperWrapper.innerHTML = '';

    if (perPage <= 0) {
      layoutInfo.textContent = '写真サイズが用紙・余白に対して大きすぎます。サイズを見直してください。';
      return;
    }

    const pages = totalNeeded > 0 ? Math.ceil(totalNeeded / perPage) : 1;
    layoutInfo.textContent = totalNeeded > 0
      ? `1ページに横${cols}枚 × 縦${rows}枚 ＝ 最大${perPage}枚配置可能／合計${totalNeeded}枚を${pages}ページに配置`
      : `1ページに横${cols}枚 × 縦${rows}枚 ＝ 最大${perPage}枚配置可能`;

    const slotImages = [];
    state.photos.forEach((p) => {
      if (!p._els) return;
      const cropped = generateCroppedDataUrl(p);
      for (let i = 0; i < p.count; i++) slotImages.push(cropped);
    });

    for (let pageIdx = 0; pageIdx < pages; pageIdx++) {
      const pageBox = document.createElement('div');
      pageBox.className = 'page-box';

      const paper = document.createElement('div');
      paper.className = 'paper';
      paper.style.width = PW + 'mm';
      paper.style.height = PH + 'mm';
      paper.style.padding = margin + 'mm';
      paper.style.gap = gap + 'mm';
      paper.style.gridTemplateColumns = `repeat(${cols}, ${pw}mm)`;
      paper.style.gridAutoRows = `${ph}mm`;
      paper.style.alignContent = 'start';

      const startIdx = pageIdx * perPage;
      for (let i = 0; i < perPage; i++) {
        const imgSrc = slotImages[startIdx + i];
        const slot = document.createElement('div');
        slot.className = 'slot';
        if (imgSrc) {
          const im = document.createElement('img');
          im.src = imgSrc;
          im.alt = '';
          slot.appendChild(im);
        } else {
          slot.style.background = 'transparent';
        }
        paper.appendChild(slot);
      }

      pageBox.appendChild(paper);
      paperWrapper.appendChild(pageBox);
      fitPaperToScreen(pageBox, paper);
    }
  }

  function fitPaperToScreen(pageBox, paper) {
    paper.style.transform = 'none';
    const rect = paper.getBoundingClientRect();
    const available = paperWrapper.clientWidth - 16;
    const scale = Math.min(1, available / rect.width);
    paper.style.transform = `scale(${scale})`;
    pageBox.style.width = rect.width * scale + 'px';
    pageBox.style.height = rect.height * scale + 'px';
  }

  printBtn.addEventListener('click', () => window.print());
  window.addEventListener('resize', () => scheduleRender());
  window.addEventListener('beforeprint', () => scheduleRender());

  /* ---------------- 初期化 ---------------- */
  updatePaperDisplay();
  updatePhotoSizeState();
  scheduleRender();
})();
