window.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('viewer-container');
  const btnNext = document.getElementById('btn-next');
  const btnPrev = document.getElementById('btn-prev');
  const pageNumDisplay = document.getElementById('page-num');
  const backBtn = document.getElementById('back-btn');
  const fadeOverlay = document.getElementById('fade-overlay');

  // --- URLパラメータ解析（?book=work-01 & 任意の ?back=URL） ---
  const urlParams = new URLSearchParams(window.location.search);
  const requestedBookId = urlParams.get('book');
  const requestedBackUrl = urlParams.get('back');

  // --- books.json から作品設定を読み込む ---
  let bookId = requestedBookId || 'work-01';
  let totalImages = 12;
  let imageFolderPath = `books/${bookId}/`;
  let pageExt = 'jpg';
  let startNum = 0;
  let digits = 2;
  let hasBackCover = true;
  let backUrl = '';
  let backLabel = '← 戻る';

  const VIEWER_BOOK_SIZES = {
    bunko:   { w: 105, h: 148 },
    shinsho: { w: 103, h: 182 },
    b6:      { w: 128, h: 182 },
    a5:      { w: 148, h: 210 },
    b5:      { w: 182, h: 257 }
  };
  let bookAspect = 2.35 / 3.3;

  try {
    const res = await fetch(`books.json?t=${Date.now()}`);
    if (res.ok) {
      const catalog = await res.json();
      const works = catalog.works || {};
      const workKeys = Object.keys(works);

      if (!requestedBookId) {
        if (catalog.default_book && works[catalog.default_book]) {
          bookId = catalog.default_book;
        } else if (workKeys.length > 0) {
          bookId = workKeys[0];
        }
        imageFolderPath = `books/${bookId}/`;
      }

      let viewerName = ('viewer_name' in catalog)
        ? String(catalog.viewer_name || '').trim()
        : '';
      if (viewerName) document.title = viewerName;

      if (catalog.back_url) backUrl = String(catalog.back_url).trim();
      if (catalog.back_label) backLabel = String(catalog.back_label).trim();

      const work = works[bookId];
      if (work) {
        if (work.page_dir) {
          imageFolderPath = work.page_dir.endsWith('/') ? work.page_dir : `${work.page_dir}/`;
        }
        if (work.page_count) totalImages = Number(work.page_count);
        if (work.page_ext) pageExt = String(work.page_ext).replace(/^\./, '');
        if (work.start_num !== undefined && work.start_num !== null && !isNaN(Number(work.start_num))) {
          startNum = Number(work.start_num);
        }
        if (work.digits !== undefined && work.digits !== null && !isNaN(Number(work.digits))) {
          digits = Math.max(1, Number(work.digits));
        }
        if ('back_cover' in work && (work.back_cover === false || work.back_cover === null) && !work.is_placeholder) {
          hasBackCover = false;
        }
        if ('viewer_name' in work) {
          viewerName = String(work.viewer_name || '').trim();
        }
        if (work.title) {
          document.title = viewerName ? `${work.title} - ${viewerName}` : work.title;
        }
        if (work.back_url !== undefined) {
          backUrl = String(work.back_url || '').trim();
        }
        if (work.back_label) {
          backLabel = String(work.back_label).trim();
        }

        if (work.width && work.height && work.height > 0) {
          bookAspect = work.width / work.height;
        } else if (work.size && VIEWER_BOOK_SIZES[work.size]) {
          const dim = VIEWER_BOOK_SIZES[work.size];
          bookAspect = dim.w / dim.h;
        }
      }
    }
  } catch (err) {
    console.warn('books.json読み込みフォールバック:', err);
  }

  if (requestedBackUrl !== null) {
    backUrl = requestedBackUrl.trim();
  }

  // --- 任意の戻りリンクボタン設定 ---
  if (backBtn && backUrl) {
    backBtn.textContent = backLabel;
    backBtn.style.display = 'inline-block';
    backBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (fadeOverlay) fadeOverlay.classList.add('active');
      setTimeout(() => {
        window.location.href = backUrl;
      }, 450);
    });
  }

  // --- 連番画像パスの生成 ---
  const images = [];
  for (let i = 0; i < totalImages; i++) {
    const rawNum = startNum + i;
    const pageNum = digits > 1 ? String(rawNum).padStart(digits, '0') : String(rawNum);
    images.push(`${imageFolderPath}${pageNum}.${pageExt}`);
  }

  // --- 見開きデータ構造の構築（右開き） ---
  const spreads = [];
  if (images.length > 0) {
    spreads.push({ type: 'single', img: images[0] });
  }

  const blankCanvas = document.createElement('canvas');
  blankCanvas.width = 16;
  blankCanvas.height = 16;
  const bCtx = blankCanvas.getContext('2d');
  bCtx.fillStyle = '#faf8f5';
  bCtx.fillRect(0, 0, 16, 16);
  const blankPageDataUrl = blankCanvas.toDataURL('image/png');
  const lastBodyIndex = hasBackCover ? totalImages - 1 : totalImages;

  for (let i = 1; i < lastBodyIndex; i += 2) {
    const rightImg = images[i];
    const leftImg = (i + 1 < lastBodyIndex) ? images[i + 1] : blankPageDataUrl;
    spreads.push({ type: 'spread', right: rightImg, left: leftImg });
  }

  if (hasBackCover && totalImages > 1) {
    spreads.push({ type: 'single', img: images[totalImages - 1] });
  }

  let currentSpreadIndex = 0;
  let currentSubStep = 0;
  let isAnimating = false;

  // --- ズーム / パン移動用変数 ---
  let zoomScale = 1.0;
  let panOffsetX = 0;
  let panOffsetY = 0;
  let targetPanX = 0;
  let targetPanY = 0;
  const minZoom = 1.0;
  const maxZoom = 3.5;

  function getPanBounds() {
    if (zoomScale <= 1.05) return { maxPanX: 0, maxPanY: 0 };
    const factor = 1.0 - (1.0 / zoomScale);
    const overflowX = (pageWidth * 1.3) * factor;
    const overflowY = (pageHeight * 0.68) * factor;
    return {
      maxPanX: Math.max(0, overflowX),
      maxPanY: Math.max(0, overflowY)
    };
  }

  function getContainerSize() {
    const rect = container.getBoundingClientRect();
    return {
      w: rect.width || window.innerWidth,
      h: rect.height || window.innerHeight
    };
  }

  let { w: width, h: height } = getContainerSize();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 1000);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;

  container.appendChild(renderer.domElement);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.85);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 0.25);
  dirLight.position.set(0, 2, 5);
  scene.add(dirLight);

  const textureLoader = new THREE.TextureLoader();
  const textureCache = {};

  function loadTexture(url) {
    if (!url) return null;
    if (!textureCache[url]) {
      const tex = textureLoader.load(url);
      tex.encoding = THREE.sRGBEncoding;
      textureCache[url] = tex;
    }
    return textureCache[url];
  }

  function loadBackTexture(url) {
    if (!url) return null;
    const cacheKey = url + '_back';
    if (!textureCache[cacheKey]) {
      const tex = textureLoader.load(url);
      tex.encoding = THREE.sRGBEncoding;
      tex.wrapS = THREE.RepeatWrapping;
      tex.repeat.x = -1;
      tex.offset.x = 1;
      textureCache[cacheKey] = tex;
    }
    return textureCache[cacheKey];
  }

  function preloadAround(centerIndex) {
    for (let offset = -2; offset <= 2; offset++) {
      const targetIdx = centerIndex + offset;
      if (targetIdx >= 0 && targetIdx < spreads.length) {
        const item = spreads[targetIdx];
        if (item.type === 'single') {
          loadTexture(item.img);
        } else {
          if (item.right) {
            loadTexture(item.right);
            loadBackTexture(item.right);
          }
          if (item.left) {
            loadTexture(item.left);
            loadBackTexture(item.left);
          }
        }
      }
    }
  }

  const bookGroup = new THREE.Group();
  bookGroup.rotation.x = THREE.MathUtils.degToRad(-5);
  scene.add(bookGroup);

  const baseGroup = new THREE.Group();
  bookGroup.add(baseGroup);

  const pageHeight = 3.3;
  const pageWidth = Number((pageHeight * bookAspect).toFixed(4));
  const segments = 48;
  const zNodd = 0.07;

  const flatGeometry = new THREE.PlaneGeometry(pageWidth, pageHeight);

  function createCurvedPageGeometry(isLeft) {
    const geometry = new THREE.PlaneGeometry(pageWidth, pageHeight, segments, segments);
    const pos = geometry.attributes.position;
    const colors = [];

    const peakPos = 0.25;
    const zPeak = 0.18;

    for (let i = 0; i < pos.count; i++) {
      let xRaw = pos.getX(i);
      let xShifted = isLeft ? (xRaw - pageWidth / 2) : (xRaw + pageWidth / 2);
      pos.setX(i, xShifted);

      let u = Math.max(0, Math.min(1, isLeft ? (-xShifted / pageWidth) : (xShifted / pageWidth)));

      let zWorld = 0;
      if (u <= peakPos) {
        zWorld = zNodd + (zPeak - zNodd) * Math.sin((u / peakPos) * (Math.PI / 2));
      } else {
        let t = (u - peakPos) / (1.0 - peakPos);
        zWorld = zPeak * Math.cos(t * (Math.PI / 2));
      }

      pos.setZ(i, zWorld - zNodd);

      let shadow = Math.min(1.0, 0.35 + Math.pow(u, 0.5) * 0.65);
      colors.push(shadow, shadow, shadow);
    }

    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }

  function updateFlipCurveGeometry(geometry, flipProgress, coverMorphFactor, isSingle = false) {
    const pos = geometry.attributes.position;
    const rad = flipProgress * Math.PI;
    const curveScale = Math.cos(rad);

    const peakPos = 0.25;
    const zPeak = 0.18;

    const archAmount = isSingle ? 0.35 : 0.28;
    const liftAmount = isSingle ? 0.25 : 0.20;

    for (let i = 0; i < pos.count; i++) {
      let xShifted = pos.getX(i);
      let isLeft = xShifted < 0;
      let u = Math.max(0, Math.min(1, isLeft ? (-xShifted / pageWidth) : (xShifted / pageWidth)));

      let zWorld = 0;
      if (u <= peakPos) {
        zWorld = zNodd + (zPeak - zNodd) * Math.sin((u / peakPos) * (Math.PI / 2));
      } else {
        let t = (u - peakPos) / (1.0 - peakPos);
        zWorld = zPeak * Math.cos(t * (Math.PI / 2));
      }

      let zLocalBase = (zWorld - zNodd) * coverMorphFactor;

      const flexArch = archAmount * Math.sin(rad) * Math.sin(u * Math.PI);
      const liftZ = liftAmount * Math.sin(rad) * Math.sin((u * Math.PI) / 2);

      pos.setZ(i, zLocalBase * curveScale + flexArch + liftZ);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  function updateBaseCurveGeometry(geometry, morphFactor, isLeft) {
    if (!geometry) return;
    const pos = geometry.attributes.position;
    const peakPos = 0.25;
    const zPeak = 0.18;

    for (let i = 0; i < pos.count; i++) {
      let xShifted = pos.getX(i);
      let u = Math.max(0, Math.min(1, isLeft ? (-xShifted / pageWidth) : (xShifted / pageWidth)));

      let zWorld = 0;
      if (u <= peakPos) {
        zWorld = zNodd + (zPeak - zNodd) * Math.sin((u / peakPos) * (Math.PI / 2));
      } else {
        let t = (u - peakPos) / (1.0 - peakPos);
        zWorld = zPeak * Math.cos(t * (Math.PI / 2));
      }

      let zLocalBase = (zWorld - zNodd) * morphFactor;
      pos.setZ(i, zLocalBase);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  const leftGeometry = createCurvedPageGeometry(true);
  const rightGeometry = createCurvedPageGeometry(false);

  let baseLeftGeo = null;
  let baseRightGeo = null;

  function getTargetBookX(spreadIdx, subStep) {
    const { w, h } = getContainerSize();
    const isPortrait = (w / h) < 1.0;
    const current = spreads[spreadIdx];
    if (!current) return 0;

    if (current.type === 'single') {
      return (spreadIdx === 0) ? (pageWidth / 2) : (-pageWidth / 2);
    }

    if (!isPortrait) {
      return 0;
    }

    return (subStep === 0) ? (-pageWidth / 2) : (pageWidth / 2);
  }

  function applyZoomAndPan() {
    camera.zoom = zoomScale;
    camera.updateProjectionMatrix();

    const baseX = getTargetBookX(currentSpreadIndex, currentSubStep);
    bookGroup.position.x = baseX + panOffsetX;
    bookGroup.position.y = panOffsetY;
  }

  function resetZoom() {
    zoomScale = 1.0;
    panOffsetX = 0;
    panOffsetY = 0;
    targetPanX = 0;
    targetPanY = 0;
    applyZoomAndPan();
  }

  function updateLayout() {
    const { w, h } = getContainerSize();
    const aspect = w / h;
    const isPortrait = aspect < 1.0;
    const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);

    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const tanFOV = Math.tan(fovRad / 2);

    if (isFullscreen) {
      const reqZ_Width = (isPortrait ? (pageWidth / 2) : pageWidth) / (tanFOV * aspect);
      const reqZ_Height = (pageHeight / 2) / tanFOV;
      const targetZ = Math.max(reqZ_Width, reqZ_Height) * (isPortrait ? 1.15 : 1.08);
      camera.position.set(0, 0, targetZ);
    } else if (isPortrait) {
      const reqZ_Width = (pageWidth / 2) / (tanFOV * aspect);
      const reqZ_Height = (pageHeight / 2) / tanFOV;
      const targetZ = Math.max(reqZ_Width, reqZ_Height) * 1.15;
      camera.position.set(0, -0.05, targetZ);
    } else {
      const reqZ_Width = pageWidth / (tanFOV * aspect);
      const reqZ_Height = (pageHeight / 2) / tanFOV;
      const targetZ = Math.max(reqZ_Width, reqZ_Height) * 1.18;
      camera.position.set(0, -0.1, targetZ);
    }

    applyZoomAndPan();
  }

  function animateSubStepSlide(targetX, onComplete) {
    isAnimating = true;
    const startXVal = bookGroup.position.x - panOffsetX;
    const startTime = performance.now();
    const duration = 200;

    function step(now) {
      const elapsed = now - startTime;
      const p = Math.min(elapsed / duration, 1.0);
      const easeP = 1 - Math.pow(1 - p, 3);

      const currentBaseX = startXVal + (targetX - startXVal) * easeP;
      bookGroup.position.x = currentBaseX + panOffsetX;

      if (p < 1.0) {
        requestAnimationFrame(step);
      } else {
        isAnimating = false;
        if (onComplete) onComplete();
      }
    }
    requestAnimationFrame(step);
  }

  function renderBaseSpread(index, overrideConfig = null) {
    while (baseGroup.children.length > 0) {
      const child = baseGroup.children[0];
      baseGroup.remove(child);
      if (child.material) child.material.dispose();
    }
    baseLeftGeo = null;
    baseRightGeo = null;

    const current = overrideConfig ? overrideConfig : spreads[index];
    if (!current) return;

    if (current.type === 'single') {
      const isFirst = (index === 0);
      const offsetX = isFirst ? (pageWidth / 2) : (-pageWidth / 2);

      const texture = loadTexture(current.img);
      const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
      const plane = new THREE.Mesh(flatGeometry, material);
      plane.position.set(-offsetX, 0, 0);
      baseGroup.add(plane);
    } else {
      if (current.left) {
        const texLeft = loadTexture(current.left);
        const matLeft = new THREE.MeshBasicMaterial({ map: texLeft, side: THREE.DoubleSide, vertexColors: true });
        baseLeftGeo = leftGeometry.clone();
        const meshLeft = new THREE.Mesh(baseLeftGeo, matLeft);
        meshLeft.position.set(0, 0, zNodd);
        baseGroup.add(meshLeft);
      }
      if (current.right) {
        const texRight = loadTexture(current.right);
        const matRight = new THREE.MeshBasicMaterial({ map: texRight, side: THREE.DoubleSide, vertexColors: true });
        baseRightGeo = rightGeometry.clone();
        const meshRight = new THREE.Mesh(baseRightGeo, matRight);
        meshRight.position.set(0, 0, zNodd);
        baseGroup.add(meshRight);
      }
    }

    applyZoomAndPan();

    const { w, h } = getContainerSize();
    const isPortrait = (w / h) < 1.0;
    if (isPortrait) {
      let pageNum = 1;
      if (current.type === 'single') {
        pageNum = (index === 0) ? 1 : totalImages;
      } else {
        pageNum = (index - 1) * 2 + 2 + currentSubStep;
      }
      pageNumDisplay.textContent = `P.${pageNum} / ${totalImages}`;
    } else {
      pageNumDisplay.textContent = `${index + 1} / ${spreads.length}`;
    }

    btnNext.disabled = (index === spreads.length - 1 && (current.type === 'single' || currentSubStep === 1));
    btnPrev.disabled = (index === 0 && currentSubStep === 0);

    setTimeout(() => {
      preloadAround(index);
    }, 200);
  }

  function handleNext() {
    if (isAnimating) return;
    resetZoom();

    const { w, h } = getContainerSize();
    const isPortrait = (w / h) < 1.0;
    const current = spreads[currentSpreadIndex];
    if (!current) return;

    if (isPortrait && current.type === 'spread' && currentSubStep === 0) {
      currentSubStep = 1;
      const targetX = getTargetBookX(currentSpreadIndex, currentSubStep);
      animateSubStepSlide(targetX, () => {
        renderBaseSpread(currentSpreadIndex);
      });
      return;
    }

    if (prepareFlipCard('next')) {
      dragProgress = 0;
      finishAnimation(true, 'next');
    }
  }

  function handlePrev() {
    if (isAnimating) return;
    resetZoom();

    const { w, h } = getContainerSize();
    const isPortrait = (w / h) < 1.0;
    const current = spreads[currentSpreadIndex];
    if (!current) return;

    if (isPortrait && current.type === 'spread' && currentSubStep === 1) {
      currentSubStep = 0;
      const targetX = getTargetBookX(currentSpreadIndex, currentSubStep);
      animateSubStepSlide(targetX, () => {
        renderBaseSpread(currentSpreadIndex);
      });
      return;
    }

    if (prepareFlipCard('prev')) {
      dragProgress = 0;
      finishAnimation(true, 'prev');
    }
  }

  // --- ドラッグ / スワイプ ＆ ピンチズーム処理 ---
  let pivotGroup = null;
  let activeFlipGeo = null;
  let turnType = 'normal';
  let dragDirection = null;
  let dragMode = null;
  let dragProgress = 0;
  let isPointerDown = false;
  let startXForFlip = 0;
  let targetXForFlip = 0;

  let activePointers = new Map();
  let initialPinchDist = 0;
  let initialZoom = 1.0;
  let pinchMidX = 0;
  let pinchMidY = 0;
  let startPointerX = 0;
  let startPointerY = 0;
  let startPanX = 0;
  let startPanY = 0;
  let lastTapTime = 0;
  let tapTimeout = null;

  function getTargetDragDistance() {
    const { w, h } = getContainerSize();
    const isPortrait = (w / h) < 1.0;

    if (isPortrait) {
      return w / 1.85;
    } else {
      const bookWidthOnScreen = h * 0.85;
      return Math.max(160, Math.min(bookWidthOnScreen, w * 0.4));
    }
  }

  function prepareFlipCard(dir) {
    if (pivotGroup) {
      bookGroup.remove(pivotGroup);
      pivotGroup = null;
    }

    dragDirection = dir;
    const isNext = (dir === 'next');
    const targetIdx = isNext ? currentSpreadIndex + 1 : currentSpreadIndex - 1;

    if (targetIdx < 0 || targetIdx >= spreads.length) return false;

    const currentSpread = spreads[currentSpreadIndex];
    const targetSpread = spreads[targetIdx];

    const { w, h } = getContainerSize();
    const isPortrait = (w / h) < 1.0;
    let targetSubStep = 0;
    if (isPortrait && targetSpread.type === 'spread') {
      targetSubStep = isNext ? 0 : 1;
    }
    startXForFlip = getTargetBookX(currentSpreadIndex, currentSubStep);
    targetXForFlip = getTargetBookX(targetIdx, targetSubStep);

    const isCoverTurn = (currentSpreadIndex === 0 && isNext) || (targetIdx === 0 && !isNext);
    const lastSpreadIsSingle = (spreads[spreads.length - 1]?.type === 'single');
    const isBackCoverTurn = lastSpreadIsSingle && (
      (targetIdx === spreads.length - 1 && isNext) ||
      (currentSpreadIndex === spreads.length - 1 && !isNext)
    );

    if (isCoverTurn) turnType = 'cover';
    else if (isBackCoverTurn) turnType = 'backCover';
    else turnType = 'normal';

    pivotGroup = new THREE.Group();
    pivotGroup.position.set(0, 0, zNodd);
    pivotGroup.renderOrder = 100;

    let baseOverride = {};
    let frontImgUrl, backImgUrl;
    let startIsLeft = false;

    if (turnType === 'cover') {
      if (isNext) {
        baseOverride = { type: 'spread', left: targetSpread.left, right: null };
        frontImgUrl = currentSpread.img;
        backImgUrl = targetSpread.right;
        startIsLeft = true;
      } else {
        baseOverride = { type: 'spread', left: currentSpread.left, right: null };
        frontImgUrl = targetSpread.img;
        backImgUrl = currentSpread.right;
        startIsLeft = true;
      }
    } else if (turnType === 'backCover') {
      if (isNext) {
        baseOverride = { type: 'spread', left: null, right: currentSpread.right };
        frontImgUrl = currentSpread.left;
        backImgUrl = targetSpread.img;
        startIsLeft = true;
      } else {
        baseOverride = { type: 'spread', left: null, right: targetSpread.right };
        frontImgUrl = targetSpread.left;
        backImgUrl = currentSpread.img;
        startIsLeft = true;
      }
    } else {
      if (isNext) {
        baseOverride = { type: 'spread', left: targetSpread.left, right: currentSpread.right };
        frontImgUrl = currentSpread.left;
        backImgUrl = targetSpread.right;
        startIsLeft = true;
      } else {
        baseOverride = { type: 'spread', left: currentSpread.left, right: targetSpread.right };
        frontImgUrl = currentSpread.right;
        backImgUrl = targetSpread.left;
        startIsLeft = false;
      }
    }

    renderBaseSpread(currentSpreadIndex, baseOverride);

    activeFlipGeo = createCurvedPageGeometry(startIsLeft);

    const frontTex = loadTexture(frontImgUrl);
    const frontMat = new THREE.MeshBasicMaterial({
      map: frontTex,
      side: THREE.FrontSide,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const frontMesh = new THREE.Mesh(activeFlipGeo, frontMat);
    frontMesh.position.set(0, 0, 0.001);
    frontMesh.renderOrder = 100;
    pivotGroup.add(frontMesh);

    if (backImgUrl) {
      const backTex = loadBackTexture(backImgUrl);
      const backMat = new THREE.MeshBasicMaterial({
        map: backTex,
        side: THREE.BackSide,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      });
      const backMesh = new THREE.Mesh(activeFlipGeo, backMat);
      backMesh.position.set(0, 0, -0.001);
      backMesh.renderOrder = 100;
      pivotGroup.add(backMesh);
    }

    bookGroup.add(pivotGroup);
    return true;
  }

  function updatePivotRotation(progress) {
    if (!pivotGroup) return;

    const currentBaseX = startXForFlip + (targetXForFlip - startXForFlip) * progress;
    bookGroup.position.x = currentBaseX + panOffsetX;

    if (turnType === 'cover') {
      const pFactor = (dragDirection === 'next') ? progress : (1 - progress);
      const morphFactor = Math.sin(pFactor * Math.PI * 0.5);

      pivotGroup.rotation.y = Math.PI * pFactor;

      if (baseLeftGeo) updateBaseCurveGeometry(baseLeftGeo, morphFactor, true);
      if (activeFlipGeo) updateFlipCurveGeometry(activeFlipGeo, progress, morphFactor, true);
    } else if (turnType === 'backCover') {
      const pFactor = (dragDirection === 'next') ? progress : (1 - progress);
      const morphFactor = Math.sin((1 - pFactor) * Math.PI * 0.5);

      pivotGroup.rotation.y = Math.PI * pFactor;

      if (baseRightGeo) updateBaseCurveGeometry(baseRightGeo, morphFactor, false);
      if (activeFlipGeo) updateFlipCurveGeometry(activeFlipGeo, progress, morphFactor, true);
    } else {
      const maxAngle = (dragDirection === 'next') ? Math.PI : -Math.PI;
      pivotGroup.rotation.y = maxAngle * progress;

      if (activeFlipGeo) updateFlipCurveGeometry(activeFlipGeo, progress, 1.0, false);
    }
  }

  function finishAnimation(shouldComplete, dir = 'next') {
    isAnimating = true;
    const startProgress = dragProgress;
    const endProgress = shouldComplete ? 1.0 : 0.0;

    const distance = Math.abs(endProgress - startProgress);
    const duration = Math.max(120, Math.min(250, 250 * distance));
    const startTime = performance.now();

    function step(now) {
      const elapsed = now - startTime;
      const p = Math.min(elapsed / duration, 1.0);
      const easeP = 1 - Math.pow(1 - p, 3);

      const currentP = startProgress + (endProgress - startProgress) * easeP;
      updatePivotRotation(currentP);

      if (p < 1.0) {
        requestAnimationFrame(step);
      } else {
        if (shouldComplete) {
          currentSpreadIndex = (dir === 'next') ? currentSpreadIndex + 1 : currentSpreadIndex - 1;
          const { w, h } = getContainerSize();
          const isPortrait = (w / h) < 1.0;
          const targetSpread = spreads[currentSpreadIndex];

          if (isPortrait && targetSpread.type === 'spread') {
            currentSubStep = (dir === 'next') ? 0 : 1;
          } else {
            currentSubStep = 0;
          }
        }
        if (pivotGroup) {
          bookGroup.remove(pivotGroup);
          pivotGroup = null;
          activeFlipGeo = null;
        }
        renderBaseSpread(currentSpreadIndex);
        isAnimating = false;
        dragDirection = null;
        dragMode = null;
        dragProgress = 0;
      }
    }
    requestAnimationFrame(step);
  }

  function getPointersDistance(p1, p2) {
    const dx = p1.clientX - p2.clientX;
    const dy = p1.clientY - p2.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  container.addEventListener('wheel', (e) => {
    e.preventDefault();

    const oldZoom = zoomScale;
    const zoomSpeed = 0.0015;
    let newZoom = zoomScale - e.deltaY * zoomSpeed;
    newZoom = Math.max(minZoom, Math.min(maxZoom, newZoom));

    if (newZoom <= 1.05) {
      resetZoom();
    } else {
      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left - rect.width / 2;
      const mouseY = e.clientY - rect.top - rect.height / 2;

      const zoomFactorDelta = (1 / oldZoom) - (1 / newZoom);
      panOffsetX -= (mouseX * 0.005) * zoomFactorDelta;
      panOffsetY += (mouseY * 0.005) * zoomFactorDelta;

      const { maxPanX, maxPanY } = getPanBounds();
      panOffsetX = Math.max(-maxPanX, Math.min(maxPanX, panOffsetX));
      panOffsetY = Math.max(-maxPanY, Math.min(maxPanY, panOffsetY));
      targetPanX = panOffsetX;
      targetPanY = panOffsetY;

      zoomScale = newZoom;
      applyZoomAndPan();
    }
  }, { passive: false });

  container.addEventListener('pointerdown', (e) => {
    if (isAnimating) return;

    const existingPointers = Array.from(activePointers.values());
    if (existingPointers.length > 0 && existingPointers[0].pointerType !== e.pointerType) {
      activePointers.clear();
      isPointerDown = false;
      dragMode = null;
    }

    activePointers.set(e.pointerId, e);

    if (e.pointerId && container.setPointerCapture) {
      try { container.setPointerCapture(e.pointerId); } catch (_) {}
    }

    if (activePointers.size === 2) {
      dragMode = 'pinch';
      const pts = Array.from(activePointers.values());
      initialPinchDist = getPointersDistance(pts[0], pts[1]);
      initialZoom = zoomScale;

      const rect = container.getBoundingClientRect();
      pinchMidX = (pts[0].clientX + pts[1].clientX) / 2 - rect.left - rect.width / 2;
      pinchMidY = (pts[0].clientY + pts[1].clientY) / 2 - rect.top - rect.height / 2;
      startPanX = panOffsetX;
      startPanY = panOffsetY;
      return;
    }

    if (activePointers.size === 1) {
      isPointerDown = true;
      startPointerX = e.clientX;
      startPointerY = e.clientY;
      startPanX = panOffsetX;
      startPanY = panOffsetY;
      dragProgress = 0;
      dragDirection = null;
      dragMode = null;
    }
  });

  container.addEventListener('pointermove', (e) => {
    activePointers.set(e.pointerId, e);

    if (dragMode === 'pinch' && activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const currentDist = getPointersDistance(pts[0], pts[1]);
      if (initialPinchDist > 0) {
        const factor = currentDist / initialPinchDist;
        zoomScale = Math.max(minZoom, Math.min(maxZoom, initialZoom * factor));

        if (zoomScale <= 1.05) {
          resetZoom();
        } else {
          const zoomFactorDelta = (1 / initialZoom) - (1 / zoomScale);
          panOffsetX = startPanX - (pinchMidX * 0.005) * zoomFactorDelta;
          panOffsetY = startPanY + (pinchMidY * 0.005) * zoomFactorDelta;

          const { maxPanX, maxPanY } = getPanBounds();
          panOffsetX = Math.max(-maxPanX, Math.min(maxPanX, panOffsetX));
          panOffsetY = Math.max(-maxPanY, Math.min(maxPanY, panOffsetY));
          targetPanX = panOffsetX;
          targetPanY = panOffsetY;

          applyZoomAndPan();
        }
      }
      return;
    }

    if (!isPointerDown || isAnimating || activePointers.size !== 1) return;

    const deltaX = e.clientX - startPointerX;
    const deltaY = e.clientY - startPointerY;
    const threshold = 10;
    const { w, h } = getContainerSize();
    const isPortrait = (w / h) < 1.0;
    const current = spreads[currentSpreadIndex];
    if (!current) return;

    if (!dragMode && (Math.abs(deltaX) > threshold || Math.abs(deltaY) > threshold)) {
      if (zoomScale > 1.05) {
        dragMode = 'pan';
      } else {
        if (deltaX > 0) {
          if (isPortrait && current.type === 'spread' && currentSubStep === 0) {
            dragMode = 'slide';
            dragDirection = 'next';
          } else {
            if (prepareFlipCard('next')) {
              dragMode = 'flip';
            } else {
              isPointerDown = false;
              return;
            }
          }
        } else {
          if (isPortrait && current.type === 'spread' && currentSubStep === 1) {
            dragMode = 'slide';
            dragDirection = 'prev';
          } else {
            if (prepareFlipCard('prev')) {
              dragMode = 'flip';
            } else {
              isPointerDown = false;
              return;
            }
          }
        }
      }
    }

    if (dragMode === 'pan') {
      const moveScale = 0.005 / zoomScale;
      panOffsetX = startPanX + deltaX * moveScale;
      panOffsetY = startPanY - deltaY * moveScale;

      const { maxPanX, maxPanY } = getPanBounds();
      panOffsetX = Math.max(-maxPanX, Math.min(maxPanX, panOffsetX));
      panOffsetY = Math.max(-maxPanY, Math.min(maxPanY, panOffsetY));
      targetPanX = panOffsetX;
      targetPanY = panOffsetY;

      applyZoomAndPan();
    } else if (dragMode === 'slide') {
      const targetDist = getTargetDragDistance();
      const baseX = getTargetBookX(currentSpreadIndex, currentSubStep);
      if (dragDirection === 'next') {
        dragProgress = Math.max(0, Math.min(1, deltaX / targetDist));
        bookGroup.position.x = baseX + (pageWidth * dragProgress) + panOffsetX;
      } else {
        dragProgress = Math.max(0, Math.min(1, -deltaX / targetDist));
        bookGroup.position.x = baseX - (pageWidth * dragProgress) + panOffsetX;
      }
    } else if (dragMode === 'flip' && dragDirection) {
      const targetDist = getTargetDragDistance();
      if (dragDirection === 'next') {
        dragProgress = Math.max(0, Math.min(1, deltaX / targetDist));
      } else {
        dragProgress = Math.max(0, Math.min(1, -deltaX / targetDist));
      }
      updatePivotRotation(dragProgress);
    }
  });

  function handlePointerUp(e) {
    activePointers.delete(e.pointerId);

    if (e.pointerId && container.releasePointerCapture) {
      try { container.releasePointerCapture(e.pointerId); } catch (_) {}
    }

    if (activePointers.size < 2 && dragMode === 'pinch') {
      dragMode = null;
      isPointerDown = false;
      return;
    }

    if (!isPointerDown) return;
    isPointerDown = false;

    if (dragMode === 'pan') {
      dragMode = null;
      dragDirection = null;
      dragProgress = 0;
      return;
    }

    if (dragMode === 'slide') {
      const shouldComplete = (dragProgress > 0.25);
      if (shouldComplete) {
        currentSubStep = (dragDirection === 'next') ? 1 : 0;
        const targetX = getTargetBookX(currentSpreadIndex, currentSubStep);
        animateSubStepSlide(targetX, () => {
          renderBaseSpread(currentSpreadIndex);
        });
      } else {
        const targetX = getTargetBookX(currentSpreadIndex, currentSubStep);
        animateSubStepSlide(targetX);
      }
      dragMode = null;
      dragDirection = null;
      dragProgress = 0;
    } else if (dragMode === 'flip' && pivotGroup) {
      const shouldComplete = (dragProgress > 0.25);
      finishAnimation(shouldComplete, dragDirection);
    } else {
      const isMouse = (e.pointerType === 'mouse');

      if (isMouse) {
        if (zoomScale <= 1.05) {
          const rect = container.getBoundingClientRect();
          const clickX = e.clientX - rect.left;
          const screenCenterX = rect.width / 2;

          if (clickX < screenCenterX) {
            handleNext();
          } else {
            handlePrev();
          }
        }
      } else {
        const now = performance.now();
        const doubleTapThreshold = 220;

        if (now - lastTapTime < doubleTapThreshold) {
          if (tapTimeout) {
            clearTimeout(tapTimeout);
            tapTimeout = null;
          }

          if (zoomScale > 1.05) {
            resetZoom();
          } else {
            const rect = container.getBoundingClientRect();
            const clickX = e.clientX - rect.left;
            const clickY = e.clientY - rect.top;

            const offsetX = clickX - rect.width / 2;
            const offsetY = clickY - rect.height / 2;

            zoomScale = 2.2;

            const moveScale = 0.005 / zoomScale;
            panOffsetX = -offsetX * moveScale;
            panOffsetY = offsetY * moveScale;
            targetPanX = panOffsetX;
            targetPanY = panOffsetY;

            applyZoomAndPan();
          }
          lastTapTime = 0;
        } else {
          lastTapTime = now;
          if (tapTimeout) clearTimeout(tapTimeout);

          const clickX = e.clientX;

          tapTimeout = setTimeout(() => {
            if (zoomScale <= 1.05) {
              const rect = container.getBoundingClientRect();
              const relativeX = clickX - rect.left;
              const screenCenterX = rect.width / 2;

              if (relativeX < screenCenterX) {
                handleNext();
              } else {
                handlePrev();
              }
            }
            tapTimeout = null;
          }, doubleTapThreshold);
        }
      }
    }
  }

  container.addEventListener('pointerup', handlePointerUp);
  container.addEventListener('pointercancel', handlePointerUp);
  container.addEventListener('pointerleave', handlePointerUp);
  if (window.PointerEvent) {
    container.addEventListener('lostpointercapture', handlePointerUp);
  }

  btnNext.addEventListener('click', handleNext);
  btnPrev.addEventListener('click', handlePrev);

  function toggleFullscreen() {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else if (document.documentElement.webkitRequestFullscreen) {
        document.documentElement.webkitRequestFullscreen();
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F' || e.key === 'F11') {
      e.preventDefault();
      toggleFullscreen();
      return;
    }

    if (e.key === 'Enter' || e.code === 'Enter') {
      e.preventDefault();
      if (zoomScale > 1.05) {
        resetZoom();
      } else {
        zoomScale = 2.2;
        panOffsetX = 0;
        panOffsetY = 0;
        targetPanX = 0;
        targetPanY = 0;
        applyZoomAndPan();
      }
      return;
    }

    const isZoomInKey = (
      e.key === '+' || e.key === '=' || e.code === 'NumpadAdd' ||
      e.key === 'i' || e.key === 'I' ||
      ((e.ctrlKey || e.metaKey) && (e.key === 'ArrowUp' || e.key === '+' || e.key === '='))
    );
    if (isZoomInKey) {
      e.preventDefault();
      zoomScale = Math.min(maxZoom, zoomScale + 0.3);
      applyZoomAndPan();
      return;
    }

    const isZoomOutKey = (
      e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract' ||
      e.key === 'o' || e.key === 'O' ||
      ((e.ctrlKey || e.metaKey) && (e.key === 'ArrowDown' || e.key === '-'))
    );
    if (isZoomOutKey) {
      e.preventDefault();
      zoomScale = Math.max(minZoom, zoomScale - 0.3);
      if (zoomScale <= 1.05) resetZoom();
      else applyZoomAndPan();
      return;
    }

    const isResetKey = (
      e.key === '0' || e.key === 'Escape' || e.code === 'Numpad0' ||
      ((e.ctrlKey || e.metaKey) && e.key === '0')
    );
    if (isResetKey) {
      e.preventDefault();
      resetZoom();
      return;
    }

    if (zoomScale > 1.05) {
      const panStep = 0.35 / zoomScale;
      const { maxPanX, maxPanY } = getPanBounds();

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        targetPanX = Math.min(maxPanX, targetPanX + panStep);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        targetPanX = Math.max(-maxPanX, targetPanX - panStep);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        targetPanY = Math.max(-maxPanY, targetPanY - panStep);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        targetPanY = Math.min(maxPanY, targetPanY + panStep);
      }
    } else {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handlePrev();
      }
    }

    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      if (e.shiftKey) handlePrev();
      else handleNext();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handlePrev();
    }
  });

  function animate() {
    requestAnimationFrame(animate);

    if (zoomScale > 1.05) {
      const lerpFactor = 0.18;
      if (Math.abs(targetPanX - panOffsetX) > 0.0001 || Math.abs(targetPanY - panOffsetY) > 0.0001) {
        panOffsetX += (targetPanX - panOffsetX) * lerpFactor;
        panOffsetY += (targetPanY - panOffsetY) * lerpFactor;
        applyZoomAndPan();
      }
    }

    renderer.render(scene, camera);
  }

  updateLayout();
  animate();
  renderBaseSpread(currentSpreadIndex);

  setTimeout(() => {
    preloadAround(0);
  }, 300);

  function executeResize() {
    const { w, h } = getContainerSize();
    if (w === 0 || h === 0) return;

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);

    updateLayout();
    renderBaseSpread(currentSpreadIndex);
  }

  function handleMultiStageResize() {
    executeResize();
    setTimeout(executeResize, 100);
    setTimeout(executeResize, 300);
  }

  window.addEventListener('resize', handleMultiStageResize);
  document.addEventListener('fullscreenchange', handleMultiStageResize);
  document.addEventListener('webkitfullscreenchange', handleMultiStageResize);

  const orientationQuery = window.matchMedia('(orientation: landscape)');
  if (orientationQuery.addEventListener) {
    orientationQuery.addEventListener('change', handleMultiStageResize);
  } else if (orientationQuery.addListener) {
    orientationQuery.addListener(handleMultiStageResize);
  }
});